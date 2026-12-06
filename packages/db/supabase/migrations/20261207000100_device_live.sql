-- yanyin.crm · Waiter phones and station tablets on live data (ADR-037).
-- The owner pairs a device from hq (a link with a secret token). The device then
-- reads the venue the way the waiter or the cook needs it: team, floor, today's
-- orders and payments, bookings, active quests and XP. No demo on these sites.

-- Pair a device: a waiter's phone (floor) or a station tablet (station). Returns the token for the link.
create or replace function public.hq_device_pair(location uuid, device_name text, device_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  tok text;
  nm text := left(btrim(coalesce(device_name, '')), 60);
begin
  select organization_id into org from public.locations where id = location;
  if org is null or not (private.is_platform_admin() or org in (select private.org_ids_with_role(array['owner', 'admin', 'manager']))) then
    raise exception 'only the owner or an admin pairs a device';
  end if;
  if device_kind not in ('floor', 'station') then raise exception 'a device is a waiter phone or a station tablet'; end if;
  if nm = '' then nm := case device_kind when 'floor' then 'Waiter phone' else 'Station tablet' end; end if;
  insert into private.venue_devices (organization_id, location_id, name, kind)
  values (org, location, nm, device_kind) returning token into tok;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (org, location, auth.uid(), 'settings', 'Device paired: ' || nm);
  return tok;
end $$;

-- Unpair: the device stops reading at its next request.
create or replace function public.hq_device_forget(location uuid, device uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  nm text;
begin
  select organization_id into org from public.locations where id = location;
  if org is null or not (private.is_platform_admin() or org in (select private.org_ids_with_role(array['owner', 'admin', 'manager']))) then
    raise exception 'only the owner or an admin unpairs a device';
  end if;
  update private.venue_devices set revoked_at = now()
  where id = device and location_id = location and revoked_at is null returning name into nm;
  if nm is null then return false; end if;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (org, location, auth.uid(), 'settings', 'Device unpaired: ' || nm);
  return true;
end $$;

-- The venue's devices with their kind, for the hq settings page.
create or replace function public.hq_devices(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.locations where id = location;
  if org is null or not (private.is_platform_admin() or private.has_role(org, array['owner', 'admin', 'manager'])) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind,
      'lastSeenAt', d.last_seen_at, 'createdAt', d.created_at) order by d.created_at)
    from private.venue_devices d where d.location_id = location and d.revoked_at is null
  ), '[]'::jsonb);
end $$;

revoke all on function public.hq_device_pair(uuid, text, text), public.hq_device_forget(uuid, uuid), public.hq_devices(uuid) from public, anon;
grant execute on function public.hq_device_pair(uuid, text, text), public.hq_device_forget(uuid, uuid), public.hq_devices(uuid) to authenticated;

-- What a paired device sees. Same shape as hq_live for the floor, plus quests and XP;
-- money is today's only, no journal, no other devices, no e-mail addresses.
create or replace function public.device_live(device_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  l public.locations;
  cur text;
  day0 timestamptz;
  nil uuid := '00000000-0000-0000-0000-000000000000';
begin
  d := private.device_by_token(device_token);
  if d.id is null then raise exception 'this device is not paired'; end if;
  update private.venue_devices set last_seen_at = now() where id = d.id and (last_seen_at is null or last_seen_at < now() - interval '1 minute');
  select * into l from public.locations where id = d.location_id;
  select o.currency into cur from public.organizations o where o.id = l.organization_id;
  day0 := date_trunc('day', now() at time zone l.timezone) at time zone l.timezone;
  return jsonb_build_object(
    'now', now(),
    'timezone', l.timezone,
    'device', jsonb_build_object('id', d.id, 'kind', d.kind, 'name', d.name),
    'venue', jsonb_build_object('id', l.id, 'name', l.name, 'slug', l.slug, 'currency', cur),
    'team', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', m.user_id, 'name', coalesce(nullif(p.full_name, ''), p.handle, 'Staff'),
        'handle', p.handle, 'avatar', p.avatar_url, 'roles', m.roles, 'stations', m.stations) order by m.joined_at)
      from public.memberships m
      left join public.profiles p on p.id = m.user_id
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
      where o.location_id = l.id and (o.status in ('open', 'bill') or o.opened_at >= day0)
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'orderId', p.order_id, 'amount', p.amount, 'tip', p.tip,
        'currency', p.currency, 'method', p.method, 'status', p.status, 'at', p.created_at) order by p.created_at)
      from public.payments p where p.location_id = l.id and p.created_at >= day0
    ), '[]'::jsonb),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'tableId', b.table_id, 'name', b.name, 'phone', b.phone,
        'guests', b.guests, 'startsAt', b.starts_at, 'note', b.note, 'status', b.status) order by b.starts_at)
      from public.bookings b where b.location_id = l.id and b.starts_at > now() - interval '1 day' and b.starts_at < now() + interval '14 days'
    ), '[]'::jsonb),
    'devices', '[]'::jsonb,
    'journal', '[]'::jsonb,
    'quests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'title', q.title, 'text', q.text, 'icon', q.icon, 'mode', q.mode, 'metric', q.metric,
        'item', q.menu_item_id, 'target', q.target, 'unit', q.unit, 'xp', q.xp, 'bonus', q.bonus, 'prize', q.prize,
        'open', q.open, 'repeat', q.repeat, 'startsAt', q.starts_at, 'endsAt', q.ends_at,
        'team', coalesce((select value from public.quest_progress where quest_id = q.id and period = p.period and user_id = nil), 0),
        'players', coalesce((select jsonb_agg(jsonb_build_object('id', qp.user_id, 'value', qp.value, 'doneAt', qp.done_at) order by qp.value desc)
                             from public.quest_progress qp where qp.quest_id = q.id and qp.period = p.period and qp.user_id <> nil), '[]'::jsonb)
      ) order by q.created_at desc)
      from public.quests q
      cross join lateral (select case q.repeat
          when 'day' then (now() at time zone l.timezone)::date
          when 'week' then date_trunc('week', now() at time zone l.timezone)::date
          else (q.starts_at at time zone l.timezone)::date end as period) p
      where q.location_id = l.id and q.status = 'active'
    ), '[]'::jsonb),
    'xp', coalesce((
      select jsonb_object_agg(s.user_id, jsonb_build_object('xp', s.xp, 'bonus', s.bonus))
      from (select user_id, sum(xp)::int xp, sum(bonus)::bigint bonus from public.staff_ledger
            where location_id = l.id group by user_id) s
    ), '{}'::jsonb)
  );
end $$;

revoke all on function public.device_live(text) from public;
grant execute on function public.device_live(text) to anon, authenticated;
