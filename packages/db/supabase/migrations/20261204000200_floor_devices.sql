-- yanyin.crm · 0007 · A waiter's phone paired like a station tablet (ADR-032):
-- it reads the open tickets with prices, marks dishes served and records the payment.

alter table private.venue_devices drop constraint venue_devices_kind_check;
alter table private.venue_devices add constraint venue_devices_kind_check check (kind in ('station', 'floor'));

-- The feed carries the order's line prices, so the waiter's bill matches the database.
create or replace function public.station_feed(device_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
begin
  d := private.device_by_token(device_token);
  if d.id is null then raise exception 'this tablet is not paired'; end if;
  update private.venue_devices set last_seen_at = now() where id = d.id and (last_seen_at is null or last_seen_at < now() - interval '1 minute');
  return coalesce((
    select jsonb_agg(x.j order by x.opened_at) from (
      select o.opened_at, jsonb_build_object(
        'id', o.id, 'no', o.no, 'table', t.number,
        'sentAt', min(oi.created_at),
        'guest', bool_and(oi.source = 'guest'),
        'lines', jsonb_agg(jsonb_build_object(
          'id', oi.id, 'itemId', oi.item_id, 'name', oi.name, 'qty', oi.qty, 'station', oi.station,
          'state', oi.state, 'note', oi.note, 'course', oi.course, 'held', oi.held,
          'voided', oi.voided_reason, 'at', oi.created_at, 'price', oi.unit_price, 'source', oi.source) order by oi.created_at)
      ) j
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      left join public.dining_tables t on t.id = o.table_id
      where o.location_id = d.location_id and o.status in ('open', 'bill')
        and (
          (d.kind = 'station' and (oi.state in ('new', 'cooking') or (oi.state = 'ready' and oi.updated_at > now() - interval '30 minutes')))
          or d.kind = 'floor'
        )
      group by o.id, o.opened_at, o.no, t.number
    ) x
  ), '[]'::jsonb);
end $$;

create or replace function public.floor_serve(device_token text, item uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  update public.order_items set state = 'served'
  where id = item and location_id = d.location_id and voided_at is null and state <> 'served';
  return found;
end $$;

-- The waiter took the money: the payment is a ledger row, the order closes, the table is free for new guests.
create or replace function public.floor_paid(device_token text, order_ref uuid, method text, amount bigint, tip bigint default 0)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  o public.orders;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  select * into o from public.orders where id = order_ref and location_id = d.location_id and status in ('open', 'bill');
  if not found then return false; end if;
  if amount < 0 or tip < 0 then raise exception 'a payment is not negative'; end if;
  insert into public.payments (organization_id, location_id, order_id, amount, tip, method, item_ids, reason)
  values (o.organization_id, o.location_id, o.id, amount, tip, method,
          array(select id from public.order_items where order_id = o.id and voided_at is null),
          'device ' || d.name);
  update public.order_items set state = 'served' where order_id = o.id and voided_at is null and state <> 'served';
  update public.orders set status = 'paid', closed_at = now() where id = o.id;
  return true;
end $$;

revoke all on function public.floor_serve(text, uuid), public.floor_paid(text, uuid, text, bigint, bigint) from public;
grant execute on function public.floor_serve(text, uuid), public.floor_paid(text, uuid, text, bigint, bigint) to anon, authenticated;

-- The waiter sends dishes for a table: prices come from the menu, never from the phone.
create or replace function public.floor_order(device_token text, table_no integer, lines jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  t public.dining_tables;
  o public.orders;
  line jsonb;
  it public.menu_items;
  v public.menu_variants;
  extra bigint;
  ids jsonb := '[]'::jsonb;
  new_id uuid;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  select * into t from public.dining_tables where location_id = d.location_id and number = table_no and archived_at is null;
  if not found then raise exception 'no such table'; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) not between 1 and 50 then
    raise exception 'an order has 1 to 50 lines';
  end if;
  select * into o from public.orders where table_id = t.id and status in ('open', 'bill');
  if not found then
    insert into public.orders (organization_id, location_id, table_id, guests)
    values (t.organization_id, t.location_id, t.id, greatest(1, least(99, coalesce((lines -> 0 ->> 'guests')::integer, 2)))) returning * into o;
  end if;
  for line in select * from jsonb_array_elements(lines) loop
    select * into it from public.menu_items
    where id = (line ->> 'itemId')::uuid and location_id = t.location_id and archived_at is null;
    if not found then raise exception 'a dish is not on the menu'; end if;
    v := null;
    if line ->> 'variantId' is not null then
      select * into v from public.menu_variants where id = (line ->> 'variantId')::uuid and item_id = it.id;
      if not found then raise exception 'unknown size'; end if;
    end if;
    select coalesce(sum(op.price), 0) into extra from public.modifier_options op
    where op.id in (select (jsonb_array_elements_text(coalesce(line -> 'optionIds', '[]'::jsonb)))::uuid)
      and op.group_id in (select group_id from public.item_modifier_groups where item_id = it.id);
    insert into public.order_items (organization_id, location_id, order_id, item_id, variant_id, name, unit_price, qty, options, station, note, course, held, source)
    values (t.organization_id, t.location_id, o.id, it.id, v.id, it.name,
            coalesce(v.price, it.price) + extra,
            greatest(1, least(99, coalesce((line ->> 'qty')::integer, 1))),
            coalesce(line -> 'optionIds', '[]'::jsonb),
            coalesce(it.station, (select c.station from public.menu_categories c where c.id = it.category_id), 'hot'),
            left(line ->> 'note', 200),
            greatest(1, least(3, coalesce((line ->> 'course')::integer, 1))),
            coalesce((line ->> 'held')::boolean, false), 'waiter')
    returning id into new_id;
    ids := ids || jsonb_build_object('key', line ->> 'key', 'id', new_id);
  end loop;
  return jsonb_build_object('order', o.id, 'lines', ids);
end $$;
revoke all on function public.floor_order(text, integer, jsonb) from public;
grant execute on function public.floor_order(text, integer, jsonb) to anon, authenticated;

-- The waiter calls a course: its held dishes start on the stations.
create or replace function public.floor_release(device_token text, item uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  update public.order_items set held = false where id = item and location_id = d.location_id and held;
  return found;
end $$;
revoke all on function public.floor_release(text, uuid) from public;
grant execute on function public.floor_release(text, uuid) to anon, authenticated;
