-- Fixes from the month stress test of a busy venue (ADR-047).
-- 1. hq_live sends the floor (open bills plus the venue's today), not 30 days of orders with items.
-- 2. hq_sales reads incrementally: rows carry an id and a `since` returns only what closed after it.
-- 3. A waiter cancels only a dish not yet cooking on their own bill; anything else needs orders.void.
-- 4. Two people opening the same free table at once share one bill instead of failing.
-- 5. The task author hears "done" also when a task started with done: false.
-- 6. staff_sync sends notifications as a delta after the first read; chat history on a full read is 7 days.
-- 7. A station's cancellation shows the tablet in the refunds list.
-- 8. Indexes for reads by venue and time.

-- What a person may do, by id (private.can is the same for the signed-in caller).
create or replace function private.can_person(p_org uuid, p_uid uuid, p_perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = p_uid and m.status = 'active' and m.organization_id = p_org
      and ('owner' = any (m.roles) or coalesce(
        (m.perms_override ->> p_perm)::boolean,
        (select (d.data -> m.user_id::text ->> p_perm)::boolean from public.venue_docs d
         where d.organization_id = p_org and d.key = 'perm-overrides' and jsonb_typeof(d.data) = 'object' limit 1),
        exists (select 1 from unnest(m.roles) r where p_perm = any (private.role_rights(p_org, r)))
      ))
  )
$$;
revoke all on function private.can_person(uuid, uuid, text) from public, anon, authenticated;

-- 1
create or replace function public.hq_live(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.locations;
  since timestamptz;
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.console_ok(l.organization_id)) then
    raise exception 'not allowed';
  end if;
  -- The venue's today, and at least the last 6 hours so a late shift keeps its evening after midnight.
  since := least(date_trunc('day', now() at time zone coalesce(l.timezone, 'UTC')) at time zone coalesce(l.timezone, 'UTC'),
                 now() - interval '6 hours');
  return jsonb_build_object(
    'now', now(),
    'timezone', l.timezone,
    'team', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', m.user_id, 'name', coalesce(nullif(p.full_name, ''), split_part(u.email, '@', 1)),
        'handle', p.handle, 'avatar', p.avatar_url, 'roles', m.roles, 'stations', m.stations,
        'status', m.status, 'joinedAt', m.joined_at) order by m.joined_at)
      from public.memberships m
      left join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = m.user_id
      where m.organization_id = l.organization_id and (m.location_id is null or m.location_id = l.id) and m.status = 'active'
    ), '[]'::jsonb),
    'zones', coalesce((
      select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name) order by z.position)
      from public.zones z where z.location_id = l.id
    ), '[]'::jsonb),
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'zoneId', t.zone_id, 'number', t.number, 'seats', t.seats,
        'shape', t.shape, 'x', t.x, 'y', t.y) order by t.number)
      from public.dining_tables t where t.location_id = l.id and t.archived_at is null
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'no', o.no, 'tableId', o.table_id, 'status', o.status, 'guests', o.guests,
        'waiterId', o.waiter_id, 'discount', o.discount, 'openedAt', o.opened_at, 'closedAt', o.closed_at,
        'items', coalesce((select jsonb_agg(jsonb_build_object(
            'id', i.id, 'itemId', i.item_id, 'name', i.name, 'price', i.unit_price, 'qty', i.qty,
            'station', i.station, 'state', i.state, 'held', i.held, 'note', i.note,
            'voided', i.voided_at is not null, 'paid', i.paid_by is not null, 'at', i.created_at) order by i.created_at)
          from public.order_items i where i.order_id = o.id), '[]'::jsonb)
      ) order by o.opened_at)
      from public.orders o
      where o.location_id = l.id and (o.status in ('open', 'bill') or o.opened_at > since or o.closed_at > since)
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'orderId', p.order_id, 'amount', p.amount, 'tip', p.tip,
        'currency', p.currency, 'method', p.method, 'status', p.status, 'at', p.created_at) order by p.created_at)
      from public.payments p where p.location_id = l.id and p.created_at > since
    ), '[]'::jsonb),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'tableId', b.table_id, 'name', b.name, 'phone', b.phone,
        'guests', b.guests, 'startsAt', b.starts_at, 'note', b.note, 'status', b.status) order by b.starts_at)
      from public.bookings b where b.location_id = l.id and b.starts_at > now() - interval '1 day'
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'lastSeenAt', d.last_seen_at, 'createdAt', d.created_at))
      from private.venue_devices d where d.location_id = l.id and d.revoked_at is null
    ), '[]'::jsonb),
    'journal', coalesce((
      select jsonb_agg(x.j) from (
        select jsonb_build_object('id', a.id, 'area', a.area, 'text', a.text, 'at', a.created_at,
          'who', coalesce(p.full_name, '')) j
        from public.audit_log a left join public.profiles p on p.id = a.actor_id
        where a.organization_id = l.organization_id and (a.location_id is null or a.location_id = l.id)
          and (not a.sensitive or private.is_platform_admin() or private.can(l.organization_id, 'finance.view'))
        order by a.created_at desc limit 200) x
    ), '[]'::jsonb)
  );
end $$;

-- 2
drop function if exists public.hq_sales(uuid);
create or replace function public.hq_sales(location uuid, since timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.console_ok(l.organization_id)) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'at', coalesce(o.closed_at, o.opened_at),
      'waiterId', o.waiter_id,
      'guests', o.guests,
      'amount', coalesce(p.amount, 0),
      'tip', coalesce(p.tip, 0),
      'method', p.method,
      'items', coalesce((select jsonb_agg(jsonb_build_array(i.item_id, i.qty, i.unit_price))
                         from public.order_items i where i.order_id = o.id and i.voided_at is null), '[]'::jsonb)
    ) order by o.closed_at)
    from public.orders o
    left join lateral (
      select sum(x.amount) amount, sum(x.tip) tip, (array_agg(x.method order by x.amount desc))[1] method
      from public.payments x where x.order_id = o.id and x.status = 'confirmed'
    ) p on true
    where o.location_id = l.id and o.status = 'paid'
      and coalesce(o.closed_at, o.opened_at) > greatest(now() - interval '400 days', coalesce(hq_sales.since, '-infinity'))
  ), '[]'::jsonb);
end $$;
revoke all on function public.hq_sales(uuid, timestamptz) from public, anon;
grant execute on function public.hq_sales(uuid, timestamptz) to authenticated;

-- 3
create or replace function public.floor_void(device_token text, item uuid, reason text, waiter uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  who uuid;
  i public.order_items;
  o public.orders;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'a cancelled dish needs a reason'; end if;
  who := private.device_person(d, waiter);
  select * into i from public.order_items where id = item and location_id = d.location_id and voided_at is null for update;
  if not found then return false; end if;
  select * into o from public.orders where id = i.order_id;
  -- A waiter takes back a dish the kitchen has not started, on their own bill; the rest is a manager's call.
  if not ((who is not null and private.can_person(d.organization_id, who, 'orders.void'))
          or (i.state = 'new' and i.paid_by is null and o.status in ('open', 'bill')
              and (o.waiter_id is null or o.waiter_id = who or i.added_by = who))) then
    raise exception 'only a manager can cancel a dish that is cooking, served or on another bill';
  end if;
  update public.order_items set voided_reason = left(reason, 200), voided_at = now(), voided_by = who, voided_device = d.id
  where id = i.id;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (i.organization_id, i.location_id, who, 'orders', format('%s cancelled %s ×%s · %s', d.name, i.name ->> 'en', i.qty, reason));
  return true;
end $$;

-- 4: the open bill of a table, made once even when two people start it at the same instant.
create or replace function private.open_bill(t public.dining_tables, p_guests integer, p_waiter uuid)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where table_id = t.id and status in ('open', 'bill');
  if found then return o; end if;
  begin
    insert into public.orders (organization_id, location_id, table_id, guests, waiter_id)
    values (t.organization_id, t.location_id, t.id, p_guests, p_waiter)
    returning * into o;
  exception when unique_violation then
    select * into o from public.orders where table_id = t.id and status in ('open', 'bill');
  end;
  return o;
end $$;
revoke all on function private.open_bill(public.dining_tables, integer, uuid) from public, anon, authenticated;

create or replace function public.floor_order(device_token text, table_no integer, lines jsonb, waiter uuid default null)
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
  o := private.open_bill(t, greatest(1, least(99, coalesce((lines -> 0 ->> 'guests')::integer, 2))), who);
  if o.waiter_id is null and who is not null then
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
  o := private.open_bill(t, 2, null);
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

-- 5
create or replace function public.staff_put(kind text, item_id text, doc jsonb,
  device_token text default null, waiter uuid default null, location uuid default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  c record;
  old public.staff_items;
  lead boolean;
  aud uuid[];
  who uuid[];
  dm text[];
  t timestamptz := now();
  k text := staff_put.kind;
begin
  select * into c from private.staff_caller(device_token, waiter, location);
  if k not in ('chat', 'task', 'clock', 'request', 'news') then raise exception 'unknown kind %', k; end if;
  if doc is not null and (jsonb_typeof(doc) <> 'object' or length(doc::text) > 20000) then
    raise exception 'this item is too large';
  end if;
  lead := c.uid = any (private.staff_leads(c.org));
  select * into old from public.staff_items s where s.location_id = c.loc and s.kind = k and s.id = item_id;

  -- Who may change an item that is already there.
  if found then
    if doc is null then
      if old.author_id <> c.uid and not lead then raise exception 'only the author or a lead can take this back'; end if;
      update public.staff_items s set deleted_at = t, updated_at = t
       where s.location_id = c.loc and s.kind = k and s.id = item_id;
      return t;
    end if;
    if old.author_id <> c.uid and not lead then
      if k = 'chat' and (doc - 're') = (old.data - 're') then null;          -- a reaction
      elsif k = 'news' and (doc - 'read') = (old.data - 'read') then null;   -- marking read
      elsif k = 'task' and c.uid::text = old.data ->> 'to' and (doc - 'done') = (old.data - 'done') then null; -- done by the assignee
      else raise exception 'you cannot change this'; end if;
    end if;
    if k = 'request' and not lead and (doc ->> 'status') is distinct from (old.data ->> 'status') then
      raise exception 'only a lead can approve or decline';
    end if;
    aud := old.audience;
  else
    if doc is null then return t; end if;
    if k = 'clock' and not lead and (doc ->> 'person') is distinct from c.uid::text then
      raise exception 'you can clock only yourself';
    end if;
    if k = 'request' then
      if (doc ->> 'person') is distinct from c.uid::text and not lead then raise exception 'a request is made for yourself'; end if;
      doc := doc || jsonb_build_object('status', 'new');
    end if;
    if k = 'chat' and (doc ->> 'to') like 'dm:%' then
      dm := string_to_array(substr(doc ->> 'to', 4), '|');
      if not (c.uid::text = any (dm)) then raise exception 'a direct message must include you'; end if;
      aud := (select array_agg(x::uuid) from unnest(dm) x where x ~ '^[0-9a-f-]{36}$');
    end if;
    if k = 'request' then aud := array[c.uid]; end if;
  end if;

  insert into public.staff_items as s (location_id, organization_id, kind, id, author_id, audience, data, created_at, updated_at)
  values (c.loc, c.org, k, item_id, c.uid, aud, doc, t, t)
  on conflict on constraint staff_items_pkey do update set data = excluded.data, updated_at = t, deleted_at = null;

  -- Notifications, only to the people this is for.
  if k = 'chat' and old.id is null then
    who := case when aud is not null then aud else private.staff_mentions(c.org, doc ->> 'text') end;
    perform private.staff_notify(c.org, c.loc, who, c.uid, case when aud is not null then 'dm' else 'mention' end,
      'chat', item_id, jsonb_build_object('text', left(doc ->> 'text', 160), 'to', doc ->> 'to'));
  elsif k = 'task' and old.id is null and (doc ->> 'to') ~ '^[0-9a-f-]{36}$' then
    perform private.staff_notify(c.org, c.loc, array[(doc ->> 'to')::uuid], c.uid, 'task', 'task', item_id,
      jsonb_build_object('text', left(doc ->> 'title', 160), 'due', doc ->> 'due'));
  elsif k = 'task' and old.id is not null and coalesce(old.data -> 'done', 'null') in ('null'::jsonb, 'false'::jsonb) and coalesce(doc -> 'done', 'null') not in ('null'::jsonb, 'false'::jsonb) then
    perform private.staff_notify(c.org, c.loc, array[old.author_id], c.uid, 'task_done', 'task', item_id,
      jsonb_build_object('text', left(doc ->> 'title', 160)));
  elsif k = 'request' and old.id is null then
    perform private.staff_notify(c.org, c.loc, private.staff_leads(c.org), c.uid, 'request', 'request', item_id,
      jsonb_build_object('kind', doc ->> 'kind', 'amount', doc -> 'amount', 'when', doc ->> 'when'));
  elsif k = 'request' and old.id is not null and (doc ->> 'status') is distinct from (old.data ->> 'status') then
    perform private.staff_notify(c.org, c.loc, array[old.author_id], c.uid,
      case when doc ->> 'status' = 'ok' then 'request_ok' else 'request_no' end, 'request', item_id,
      jsonb_build_object('kind', doc ->> 'kind', 'amount', doc -> 'amount', 'when', doc ->> 'when'));
  elsif k = 'news' and old.id is null then
    who := case when jsonb_typeof(doc -> 'to') = 'array' and jsonb_array_length(doc -> 'to') > 0
      then (select array_agg(x::uuid) from jsonb_array_elements_text(doc -> 'to') x where x ~ '^[0-9a-f-]{36}$')
      else private.staff_team(c.org) end;
    perform private.staff_notify(c.org, c.loc, who, c.uid, 'news', 'news', item_id,
      jsonb_build_object('text', left(doc ->> 'text', 160)));
  end if;
  return t;
end $$;

-- 6
create or replace function public.staff_sync(device_token text default null, waiter uuid default null,
  location uuid default null, since timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c record;
  lead boolean;
  floor_ts timestamptz := coalesce(since, now() - interval '14 days');
begin
  select * into c from private.staff_caller(device_token, waiter, location);
  lead := c.uid = any (private.staff_leads(c.org));
  return jsonb_build_object(
    'now', now(),
    'me', c.uid,
    'delta', since is not null,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', s.kind, 'id', s.id, 'author', s.author_id, 'data', s.data,
        'created', s.created_at, 'updated', s.updated_at, 'deleted', s.deleted_at is not null)
        order by s.created_at)
      from (select * from public.staff_items s
        where s.location_id = c.loc and s.updated_at > floor_ts
          and (s.kind <> 'clock' or s.created_at > now() - interval '36 hours' or since is not null)
          and (s.kind <> 'chat' or s.updated_at > now() - interval '7 days' or since is not null)
          and (s.author_id = c.uid or c.uid = any (coalesce(s.audience, '{}'))
            or (s.audience is null and s.kind <> 'request')
            or (lead and s.kind = 'request'))
        order by s.updated_at desc limit 1500) s), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', n.id, 'kind', n.kind, 'actor', n.actor_id, 'refKind', n.ref_kind, 'refId', n.ref_id,
        'meta', n.meta, 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc)
      from (select * from public.staff_notifications n
        where n.user_id = c.uid and n.location_id = c.loc and n.created_at > now() - interval '14 days'
          and (since is null or n.created_at > since or n.read_at > since)
        order by n.created_at desc limit 100) n), '[]'::jsonb)
  );
end $$;

-- 7
create or replace function public.hq_finance(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.my_rights(l.organization_id) && array['finance.view']) then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'months', coalesce((
      select jsonb_agg(jsonb_build_object('month', x.month, 'food', round(x.food)::bigint, 'drinks', round(x.drinks)::bigint,
                                          'bonus', x.bonus::bigint) order by x.month)
      from (
        select u.month, sum(u.food) as food, sum(u.drinks) as drinks, sum(u.bonus) as bonus from (
          select to_char(m.at at time zone l.timezone, 'YYYY-MM') as month,
                 case when coalesce(s.cat, '') <> 'Drinks' then -m.qty * coalesce(s.cost, 0) else 0 end as food,
                 case when s.cat = 'Drinks' then -m.qty * coalesce(s.cost, 0) else 0 end as drinks,
                 0::numeric as bonus
          from public.stock_moves m join public.stock_items s on s.id = m.item_id
          where m.location_id = l.id and m.kind = 'sale' and m.at > now() - interval '13 months'
          union all
          select to_char(sl.at at time zone l.timezone, 'YYYY-MM'), 0, 0, coalesce(sl.bonus, 0)
          from public.staff_ledger sl
          where sl.location_id = l.id and sl.at > now() - interval '13 months'
        ) u group by u.month
      ) x
    ), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(r.j order by r.at desc) from (
        -- Discounts on paid bills: what the guest did not pay for the dishes.
        select o.closed_at as at, jsonb_build_object(
          'at', o.closed_at, 'bill', o.no, 'who', coalesce((o.discount ->> 'by'), o.waiter_id::text),
          'reason', coalesce(o.discount ->> 'name', 'Discount'), 'kind', 'discount',
          'amount', ((private.order_due(o.id, o.discount) ->> 'discount')::bigint)) as j
        from public.orders o
        where o.location_id = l.id and o.status = 'paid' and o.discount is not null
          and o.closed_at > now() - interval '90 days'
        union all
        -- Cancelled dishes: never charged, kept with the reason.
        select i.voided_at, jsonb_build_object(
          'at', i.voided_at, 'bill', o.no, 'who', coalesce(i.voided_by::text, 'device:' || dv.name, ''),
          'reason', coalesce(i.name ->> 'en', '') || ' · ' || coalesce(i.voided_reason, ''), 'kind', 'void',
          'amount', i.unit_price * i.qty)
        from public.order_items i join public.orders o on o.id = i.order_id
        left join private.venue_devices dv on dv.id = i.voided_device
        where i.location_id = l.id and i.voided_at is not null and i.voided_at > now() - interval '90 days'
        order by 1 desc limit 300
      ) r
    ), '[]'::jsonb),
    'alerts', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.type, 'at', e.occurred_at, 'data', e.payload) order by e.occurred_at desc)
      from (select * from public.domain_events e
            where e.location_id = l.id and e.type in ('stock.out', 'stock.low', 'payment.mismatch')
              and e.occurred_at > now() - interval '3 days'
            order by e.occurred_at desc limit 50) e
    ), '[]'::jsonb)
  );
end $$;

-- 8: indexes the floor reads need once a venue has a month of bills. Without them every phone's poll
-- (device_live), the console (hq_live, hq_sales) and finance read all orders of every venue.
create index if not exists orders_loc_opened_idx on public.orders (location_id, opened_at desc);
create index if not exists orders_loc_closed_paid_idx on public.orders (location_id, closed_at) where status = 'paid';
create index if not exists payments_loc_created_idx on public.payments (location_id, created_at desc);
create index if not exists order_items_loc_voided_idx on public.order_items (location_id, voided_at desc) where voided_at is not null;
