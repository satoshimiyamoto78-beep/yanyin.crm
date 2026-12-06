/*
 * Fixes from the one-month run through the real database (ADR-040).
 *
 * A. Every order knows its waiter: the phone's owner, or the person picked on a
 *    shared phone. Guest QR orders get the waiter who serves, voids or takes
 *    the payment. Per-waiter reports, tips, solo quests and awards follow.
 * B. One stop-list for the venue: stations, waiters and hq write it in the
 *    database, every screen reads it, and a waiter cannot order a stopped dish.
 * C. The database counts the bill (dishes, venue discount, service, VAT,
 *    rounding) and records that amount, whatever the phone sends. A different
 *    amount from the phone is written to the journal as a mismatch.
 * D. Stock never goes negative silently: a dish whose ingredient ran out goes
 *    on the stop-list by itself, low and empty stock leave an event; the next
 *    delivery first covers the shortfall, and dishes the stock stopped come back.
 * E. A dish with required choices (pizza halves, sizes of a set) is refused
 *    without them; options that are not the dish's own are dropped.
 * F. A cancelled dish says who cancelled it: the person, or the station.
 * G. A paused venue says "paused" (devices keep their pairing), not "not paired".
 * Also: the waiter's own cancellations reach the database (floor_void), and a
 * stock item used in a tech card can be removed with the venue.
 */

-- ---------------------------------------------------------------- G: devices
create or replace function private.device_by_token(p_token text)
returns private.venue_devices language plpgsql stable security definer set search_path = '' as $$
declare
  d private.venue_devices;
  l public.locations;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{32,64}$' then return null; end if;
  select * into d from private.venue_devices where token = p_token and revoked_at is null;
  if not found then return null; end if;
  if d.user_id is not null and not exists (select 1 from public.memberships m
      where m.user_id = d.user_id and m.organization_id = d.organization_id and m.status = 'active') then
    return null;
  end if;
  select * into l from public.locations where id = d.location_id;
  if l.archived_at is not null then return null; end if;
  -- Paused is not unpaired: the device keeps its link and works again when the venue is back.
  if l.suspended_at is not null then raise exception 'this venue is paused'; end if;
  return d;
end $$;

-- ---------------------------------------------------------------- A: waiter
/* The person behind a device action: the phone's owner, else the one picked on a shared phone. */
create or replace function private.device_person(d private.venue_devices, p_waiter uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(d.user_id, (select m.user_id from public.memberships m
    where m.user_id = p_waiter and m.organization_id = d.organization_id and m.status = 'active' limit 1))
$$;

alter table public.order_items add column if not exists voided_device uuid;
-- 'stock' when the stock stopped the dish by itself; such stops end with the next delivery.
alter table public.stop_list add column if not exists reason text;

-- ---------------------------------------------------------------- E: choices
/* The dish's own options from a line, after checking the required groups. */
create or replace function private.line_options(it public.menu_items, picked jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  g record;
  ok jsonb;
  n integer;
  need integer;
begin
  select coalesce(jsonb_agg(op.id), '[]'::jsonb) into ok
  from public.modifier_options op
  where op.id::text in (select jsonb_array_elements_text(coalesce(picked, '[]'::jsonb)))
    and op.group_id in (select group_id from public.item_modifier_groups where item_id = it.id);
  for g in select mg.* from public.item_modifier_groups img join public.modifier_groups mg on mg.id = img.group_id
           where img.item_id = it.id loop
    select count(*) into n from public.modifier_options op
    where op.group_id = g.id and op.id::text in (select jsonb_array_elements_text(ok));
    need := greatest(coalesce(g.min_pick, 0), case when g.required then 1 else 0 end);
    if n < need then
      raise exception '% needs a choice: %', it.name ->> 'en', coalesce(g.name ->> 'en', 'options');
    end if;
    if coalesce(g.max_pick, 0) > 0 and n > g.max_pick then
      raise exception '% takes at most % in %', it.name ->> 'en', g.max_pick, coalesce(g.name ->> 'en', 'options');
    end if;
  end loop;
  return ok;
end $$;

-- ---------------------------------------------------------------- the waiter's order
drop function if exists public.floor_order(text, integer, jsonb);
create function public.floor_order(device_token text, table_no integer, lines jsonb, waiter uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  who uuid;
  t public.dining_tables;
  o public.orders;
  line jsonb;
  it public.menu_items;
  v public.menu_variants;
  opts jsonb;
  extra bigint;
  ids jsonb := '[]'::jsonb;
  new_id uuid;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  who := private.device_person(d, waiter);
  select * into t from public.dining_tables where location_id = d.location_id and number = table_no and archived_at is null;
  if not found then raise exception 'no such table'; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) not between 1 and 50 then
    raise exception 'an order has 1 to 50 lines';
  end if;
  select * into o from public.orders where table_id = t.id and status in ('open', 'bill');
  if not found then
    insert into public.orders (organization_id, location_id, table_id, guests, waiter_id)
    values (t.organization_id, t.location_id, t.id, greatest(1, least(99, coalesce((lines -> 0 ->> 'guests')::integer, 2))), who)
    returning * into o;
  elsif o.waiter_id is null and who is not null then
    update public.orders set waiter_id = who where id = o.id;
  end if;
  for line in select * from jsonb_array_elements(lines) loop
    select * into it from public.menu_items
    where id = (line ->> 'itemId')::uuid and location_id = t.location_id and archived_at is null;
    if not found then raise exception 'a dish is not on the menu'; end if;
    if exists (select 1 from public.stop_list s where s.location_id = t.location_id and s.item_id = it.id) then
      raise exception '% ran out', it.name ->> 'en';
    end if;
    v := null;
    if line ->> 'variantId' is not null then
      select * into v from public.menu_variants where id = (line ->> 'variantId')::uuid and item_id = it.id;
      if not found then raise exception 'unknown size'; end if;
    end if;
    opts := private.line_options(it, line -> 'optionIds');
    select coalesce(sum(op.price), 0) into extra from public.modifier_options op
    where op.id::text in (select jsonb_array_elements_text(opts));
    insert into public.order_items (organization_id, location_id, order_id, item_id, variant_id, name, unit_price, qty, options, station, note, course, held, source, added_by)
    values (t.organization_id, t.location_id, o.id, it.id, v.id, it.name,
            coalesce(v.price, it.price) + extra,
            greatest(1, least(99, coalesce((line ->> 'qty')::integer, 1))),
            opts,
            coalesce(it.station, (select c.station from public.menu_categories c where c.id = it.category_id), 'hot'),
            left(line ->> 'note', 200),
            greatest(1, least(3, coalesce((line ->> 'course')::integer, 1))),
            coalesce((line ->> 'held')::boolean, false), 'waiter', who)
    returning id into new_id;
    ids := ids || jsonb_build_object('key', line ->> 'key', 'id', new_id);
  end loop;
  return jsonb_build_object('order', o.id, 'lines', ids);
end $$;

-- ---------------------------------------------------------------- the guest's order
create or replace function public.guest_place_order(table_token text, lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  t public.dining_tables;
  o public.orders;
  line jsonb;
  it public.menu_items;
  v public.menu_variants;
  opts jsonb;
  extra bigint;
begin
  select * into t from public.dining_tables where qr_token = table_token and archived_at is null;
  if not found then raise exception 'this QR does not take orders'; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) not between 1 and 30 then
    raise exception 'an order has 1 to 30 lines';
  end if;
  select * into o from public.orders where table_id = t.id and status in ('open', 'bill');
  if not found then
    insert into public.orders (organization_id, location_id, table_id, guests)
    values (t.organization_id, t.location_id, t.id, 2) returning * into o;
  end if;
  for line in select * from jsonb_array_elements(lines) loop
    select * into it from public.menu_items
    where id = (line ->> 'itemId')::uuid and location_id = t.location_id
      and status = 'published' and archived_at is null and 'qr' = any (channels);
    if not found then raise exception 'a dish is not on the menu'; end if;
    if exists (select 1 from public.stop_list s where s.location_id = t.location_id and s.item_id = it.id) then
      raise exception '% ran out', it.name ->> 'en';
    end if;
    v := null;
    if line ? 'variantId' and line ->> 'variantId' is not null then
      select * into v from public.menu_variants where id = (line ->> 'variantId')::uuid and item_id = it.id;
      if not found then raise exception 'unknown size'; end if;
    end if;
    opts := private.line_options(it, line -> 'optionIds');
    select coalesce(sum(op.price), 0) into extra from public.modifier_options op
    where op.id::text in (select jsonb_array_elements_text(opts));
    insert into public.order_items (organization_id, location_id, order_id, item_id, variant_id, name, unit_price, qty, options, station, note, source)
    values (t.organization_id, t.location_id, o.id, it.id, v.id, it.name,
            coalesce(v.price, it.price) + extra,
            greatest(1, least(20, coalesce((line ->> 'qty')::integer, 1))),
            opts,
            coalesce(it.station, (select c.station from public.menu_categories c where c.id = it.category_id), 'hot'),
            left(line ->> 'note', 200), 'guest');
  end loop;
  return o.id;
end $$;

-- ---------------------------------------------------------------- serve, void
drop function if exists public.floor_serve(text, uuid);
create function public.floor_serve(device_token text, item uuid, waiter uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  who uuid;
  oid uuid;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  who := private.device_person(d, waiter);
  update public.order_items set state = 'served'
  where id = item and location_id = d.location_id and voided_at is null and state <> 'served'
  returning order_id into oid;
  if oid is null then return false; end if;
  -- A guest's order belongs to the waiter who brings the first dish.
  if who is not null then update public.orders set waiter_id = who where id = oid and waiter_id is null; end if;
  return true;
end $$;

/* The waiter cancels a dish on the phone: the kitchen stops, the bill drops it, the journal keeps the reason. */
create or replace function public.floor_void(device_token text, item uuid, reason text, waiter uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  who uuid;
  i public.order_items;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'a cancelled dish needs a reason'; end if;
  who := private.device_person(d, waiter);
  update public.order_items set voided_reason = left(reason, 200), voided_at = now(), voided_by = who, voided_device = d.id
  where id = item and location_id = d.location_id and voided_at is null
  returning * into i;
  if i.id is null then return false; end if;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (i.organization_id, i.location_id, who, 'orders', format('%s cancelled %s ×%s · %s', d.name, i.name ->> 'en', i.qty, reason));
  return true;
end $$;

create or replace function public.station_mark(device_token text, item uuid, new_state text, reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  ok boolean;
begin
  d := private.device_by_token(device_token);
  if d.id is null then raise exception 'this tablet is not paired'; end if;
  if new_state = 'void' then
    if coalesce(trim(reason), '') = '' then raise exception 'a cancelled dish needs a reason'; end if;
    update public.order_items set voided_reason = left(reason, 200), voided_at = now(), voided_by = d.user_id, voided_device = d.id
    where id = item and location_id = d.location_id and voided_at is null;
    ok := found;
    if ok then
      insert into public.audit_log (organization_id, location_id, actor_id, area, text)
      select organization_id, location_id, d.user_id, 'orders', format('Station %s cancelled %s ×%s · %s', d.name, name ->> 'en', qty, reason)
      from public.order_items where id = item;
    end if;
  elsif new_state in ('new', 'cooking', 'ready') then
    update public.order_items set state = new_state
    where id = item and location_id = d.location_id and voided_at is null and state <> 'served';
    ok := found;
  else
    raise exception 'unknown state';
  end if;
  return ok;
end $$;

-- ---------------------------------------------------------------- C: the bill
/* A venue setting document with defaults (money rules, discounts). */
create or replace function private.venue_doc(p_location uuid, p_key text, p_default jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select data from public.venue_docs where location_id = p_location and key = p_key), p_default)
$$;

/*
 * What the table owes, the same way the apps count it (lib/demo-settings.ts
 * billOf): dishes not cancelled, minus the discount, plus service, plus VAT
 * when it is not in the prices, rounded to the venue's step.
 */
create or replace function private.order_due(p_order uuid, p_discount jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  r jsonb;
  sub numeric;
  off numeric := 0;
  after_ numeric;
  service numeric;
  vat numeric;
  raw numeric;
  step numeric;
  total bigint;
begin
  select * into o from public.orders where id = p_order;
  r := private.venue_doc(o.location_id, 'money-rules',
    '{"vat":8,"vatIncluded":true,"service":5,"rounding":"1000"}'::jsonb);
  select coalesce(sum(unit_price * qty), 0) into sub from public.order_items where order_id = o.id and voided_at is null;
  if p_discount is not null then
    off := case p_discount ->> 'kind'
      when 'percent' then round(sub * least(100, greatest(0, (p_discount ->> 'value')::numeric)) / 100)
      else least(greatest(0, coalesce((p_discount ->> 'value')::numeric, 0)), sub) end;
  end if;
  after_ := sub - off;
  service := round(after_ * coalesce((r ->> 'service')::numeric, 0) / 100);
  vat := case when coalesce((r ->> 'vatIncluded')::boolean, true)
    then round(after_ - after_ / (1 + coalesce((r ->> 'vat')::numeric, 0) / 100))
    else round(after_ * coalesce((r ->> 'vat')::numeric, 0) / 100) end;
  raw := after_ + service + case when coalesce((r ->> 'vatIncluded')::boolean, true) then 0 else vat end;
  step := case when coalesce(r ->> 'rounding', 'none') = 'none' then 1 else (r ->> 'rounding')::numeric end;
  total := (round(raw / step) * step)::bigint;
  return jsonb_build_object('subtotal', sub::bigint, 'discount', off::bigint, 'service', service::bigint,
                            'vat', vat::bigint, 'total', total);
end $$;

drop function if exists public.floor_paid(text, uuid, text, bigint, bigint);
create function public.floor_paid(device_token text, order_ref uuid, method text, amount bigint, tip bigint default 0,
                                  discount text default null, waiter uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  who uuid;
  o public.orders;
  disc jsonb;
  due jsonb;
  total bigint;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  who := private.device_person(d, waiter);
  select * into o from public.orders where id = order_ref and location_id = d.location_id and status in ('open', 'bill') for update;
  if not found then return false; end if;
  if amount < 0 or tip < 0 then raise exception 'a payment is not negative'; end if;
  -- Only a discount from the venue's own list, with the venue's own value.
  if floor_paid.discount is not null then
    select x.value into disc from jsonb_array_elements(private.venue_doc(o.location_id, 'discounts', '[]'::jsonb)) as x(value)
    where x.value ->> 'name' = floor_paid.discount and coalesce((x.value ->> 'on')::boolean, true) limit 1;
    if disc is null then
      -- Not on the venue's list: the bill is taken without it (never refused at the table) and the journal says so.
      insert into public.audit_log (organization_id, location_id, actor_id, area, text)
      values (o.organization_id, o.location_id, who, 'money', format('Bill #%s: discount «%s» is not on the venue list, not applied', o.no, floor_paid.discount));
      disc := o.discount;
    else
      disc := jsonb_build_object('name', disc ->> 'name', 'kind', disc ->> 'kind', 'value', (disc ->> 'value')::numeric, 'by', who);
    end if;
  else
    disc := o.discount;
  end if;
  due := private.order_due(o.id, disc);
  total := (due ->> 'total')::bigint;
  if tip > greatest(total, 1) * 5 then raise exception 'the tip is larger than five bills'; end if;
  if amount <> total then
    insert into public.audit_log (organization_id, location_id, actor_id, area, text)
    values (o.organization_id, o.location_id, who, 'money',
            format('Bill #%s: the phone sent %s, the bill is %s; recorded %s', o.no, amount, total, total));
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (o.organization_id, o.location_id, 'payment.mismatch', who, 'order', o.id,
            jsonb_build_object('sent', amount, 'due', total, 'device', d.name));
  end if;
  insert into public.payments (organization_id, location_id, order_id, amount, tip, method, item_ids, reason, created_by)
  values (o.organization_id, o.location_id, o.id, total, tip, method,
          array(select id from public.order_items where order_id = o.id and voided_at is null),
          'device ' || d.name, who);
  update public.order_items set state = 'served' where order_id = o.id and voided_at is null and state <> 'served';
  update public.orders set status = 'paid', closed_at = now(), discount = disc, waiter_id = coalesce(waiter_id, who) where id = o.id;
  return true;
end $$;

-- ---------------------------------------------------------------- B: stop-list
/* Dishes on the venue's stop-list, for every screen (the guest menu shows them too). */
create or replace function public.venue_stop(venue_slug text)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.item_id), '{}')
  from public.stop_list s join public.locations l on l.id = s.location_id
  where l.slug = venue_slug and l.archived_at is null
$$;

create or replace function private.stop_set(p_location uuid, p_item uuid, p_on boolean, p_by uuid, p_who text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  it public.menu_items;
begin
  select * into it from public.menu_items where id = p_item and location_id = p_location;
  if not found then raise exception 'a dish is not on the menu'; end if;
  if p_on then
    insert into public.stop_list (organization_id, location_id, item_id, by)
    values (it.organization_id, p_location, it.id, p_by)
    -- A person's stop replaces the stock's own: it no longer ends with a delivery.
    on conflict (location_id, item_id) do update set by = excluded.by, reason = null
      where public.stop_list.reason is not null;
  else
    delete from public.stop_list where location_id = p_location and item_id = it.id;
  end if;
  if not found then return true; end if;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (it.organization_id, p_location, p_by, 'menu',
          format('%s %s %s', p_who, case when p_on then 'stopped' else 'returned' end, it.name ->> 'en'));
  insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
  values (it.organization_id, p_location, case when p_on then 'menu.stopped' else 'menu.returned' end, p_by, 'menu_item', it.id,
          jsonb_build_object('by', p_who));
  return true;
end $$;

/* A station tablet or a phone puts a dish on the stop-list or takes it off. */
create or replace function public.device_stop(device_token text, item uuid, stopped boolean, waiter uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
begin
  d := private.device_by_token(device_token);
  if d.id is null then raise exception 'this device is not paired'; end if;
  return private.stop_set(d.location_id, item, stopped, private.device_person(d, waiter), d.name);
end $$;

/* The same from hq. */
create or replace function public.hq_stop(location uuid, item uuid, stopped boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.my_rights(l.organization_id) && array['menu.edit', 'stock.edit']) then
    raise exception 'not allowed';
  end if;
  return private.stop_set(l.id, item, stopped, auth.uid(), 'hq');
end $$;

-- ---------------------------------------------------------------- D: stock
create or replace function private.stock_take(p_item uuid, p_qty numeric, p_kind text, p_order uuid, p_note text, p_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.stock_items;
  b record;
  left_ numeric := p_qty;
  take numeric;
  before_ numeric;
  after_ numeric;
  dishes text;
begin
  select * into s from public.stock_items where id = p_item;
  if not found or p_qty <= 0 then return; end if;
  select coalesce(sum(qty), 0) into before_ from public.stock_moves where item_id = s.id;
  insert into public.stock_moves (organization_id, location_id, item_id, kind, qty, order_id, note, by)
  values (s.organization_id, s.location_id, s.id, p_kind, -p_qty, p_order, p_note, p_by);
  for b in select id, qty_left from public.stock_batches
           where item_id = s.id and qty_left > 0 order by expires_on nulls last, received_at for update loop
    exit when left_ <= 0;
    take := least(b.qty_left, left_);
    update public.stock_batches set qty_left = qty_left - take where id = b.id;
    left_ := left_ - take;
  end loop;
  -- More went out than came in: the shortfall stays as negative stock, and the next delivery covers it first.
  after_ := before_ - p_qty;

  if after_ <= 0 and before_ > 0 then
    -- Ran out: every dish made from it goes on the stop-list, and hq hears about it.
    with stopped as (
      insert into public.stop_list (organization_id, location_id, item_id, by, reason)
      select distinct s.organization_id, s.location_id, tl.item_id, null::uuid, 'stock'
      from public.tech_lines tl join public.menu_items mi on mi.id = tl.item_id
      where tl.stock_item_id = s.id and mi.location_id = s.location_id and mi.archived_at is null
      on conflict do nothing
      returning item_id)
    select string_agg(mi.name ->> 'en', ', ') into dishes
    from stopped join public.menu_items mi on mi.id = stopped.item_id;
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (s.organization_id, s.location_id, 'stock.out', p_by, 'stock_item', s.id,
            jsonb_build_object('name', s.name, 'unit', s.unit, 'qty', after_, 'stopped', coalesce(dishes, '')));
    insert into public.audit_log (organization_id, location_id, actor_id, area, text)
    values (s.organization_id, s.location_id, p_by, 'stock',
            format('%s ran out (%s %s)%s', s.name, round(after_, 2), s.unit,
                   case when dishes is null then '' else '; stopped: ' || dishes end));
  elsif coalesce(s.min_qty, 0) > 0 and after_ < s.min_qty and before_ >= s.min_qty then
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (s.organization_id, s.location_id, 'stock.low', p_by, 'stock_item', s.id,
            jsonb_build_object('name', s.name, 'unit', s.unit, 'qty', after_, 'min', s.min_qty));
  end if;
end $$;

/* A delivery first covers stock that went below zero; dishes the stock stopped come back when every ingredient is there. */
create or replace function public.hq_stock_receive(location uuid, lines jsonb, note text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  l public.locations := private.venue_writer(location, 'stock.edit');
  x jsonb;
  s public.stock_items;
  n integer := 0;
  q numeric;
  debt numeric;
begin
  for x in select * from jsonb_array_elements(lines) loop
    select * into s from public.stock_items where id = (x ->> 'item')::uuid and location_id = l.id;
    continue when not found;
    q := (x ->> 'qty')::numeric;
    continue when q is null or q <= 0;
    select greatest(0, -coalesce(sum(qty), 0)) into debt from public.stock_moves where item_id = s.id;
    if q > debt then
      insert into public.stock_batches (organization_id, location_id, item_id, qty_in, qty_left, cost, expires_on)
      values (l.organization_id, l.id, s.id, q, q - debt, coalesce((x ->> 'cost')::bigint, s.cost),
              coalesce(nullif(x ->> 'expires', '')::date,
                       case when s.shelf_days is not null then (now() at time zone l.timezone)::date + s.shelf_days end));
    end if;
    insert into public.stock_moves (organization_id, location_id, item_id, kind, qty, note, by)
    values (l.organization_id, l.id, s.id, 'delivery', q, note, auth.uid());
    if (x ->> 'cost') is not null then update public.stock_items set cost = (x ->> 'cost')::bigint where id = s.id; end if;
    n := n + 1;
  end loop;
  -- Dishes the stock stopped by itself return once all their ingredients are above zero.
  delete from public.stop_list sl
  where sl.location_id = l.id and sl.reason = 'stock'
    and exists (select 1 from public.tech_lines tl where tl.item_id = sl.item_id)
    and not exists (select 1 from public.tech_lines tl
                    where tl.item_id = sl.item_id
                      and (select coalesce(sum(m.qty), 0) from public.stock_moves m where m.item_id = tl.stock_item_id) <= 0);
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'stock', 'Delivery received: ' || n || ' products');
  return n;
end $$;

-- A stock item in a tech card goes with the venue (and with the card line).
alter table public.tech_lines drop constraint tech_lines_stock_item_id_fkey;
alter table public.tech_lines add constraint tech_lines_stock_item_id_fkey
  foreign key (stock_item_id) references public.stock_items (id) on delete cascade;

-- ---------------------------------------------------------------- grants
revoke all on function private.device_person(private.venue_devices, uuid), private.line_options(public.menu_items, jsonb),
  private.venue_doc(uuid, text, jsonb), private.order_due(uuid, jsonb),
  private.stop_set(uuid, uuid, boolean, uuid, text) from public, anon, authenticated;
revoke all on function public.floor_order(text, integer, jsonb, uuid), public.floor_serve(text, uuid, uuid),
  public.floor_void(text, uuid, text, uuid), public.floor_paid(text, uuid, text, bigint, bigint, text, uuid),
  public.venue_stop(text), public.device_stop(text, uuid, boolean, uuid), public.hq_stop(uuid, uuid, boolean) from public;
grant execute on function public.floor_order(text, integer, jsonb, uuid), public.floor_serve(text, uuid, uuid),
  public.floor_void(text, uuid, text, uuid), public.floor_paid(text, uuid, text, bigint, bigint, text, uuid),
  public.venue_stop(text), public.device_stop(text, uuid, boolean, uuid) to anon, authenticated;
grant execute on function public.hq_stop(uuid, uuid, boolean) to authenticated;
