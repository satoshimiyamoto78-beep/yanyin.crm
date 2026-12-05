/*
 * What the live consoles show (ADR-035). hq_live returns one venue's real
 * state in a single read: the team, the floor with open orders, the last 30
 * days of closed orders and payments, bookings, devices and the journal.
 * platform_live returns the founder's overview across every venue. Both read
 * only; screens compute totals from these rows, so nothing is made up.
 */

create or replace function public.hq_live(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.locations;
  since timestamptz := now() - interval '30 days';
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.has_role(l.organization_id, array['owner', 'admin', 'manager'])) then
    raise exception 'not allowed';
  end if;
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
      where o.location_id = l.id and (o.status in ('open', 'bill') or o.opened_at > since)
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
          and (not a.sensitive or private.is_platform_admin() or private.has_role(l.organization_id, array['owner']))
        order by a.created_at desc limit 200) x
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.platform_live()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'founder only'; end if;
  return jsonb_build_object(
    'now', now(),
    'venues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'locationId', l.id, 'orgId', o.id, 'slug', l.slug, 'name', l.name, 'city', l.city, 'plan', o.plan,
        'createdAt', l.created_at,
        'status', case when l.archived_at is not null then 'deleted' when l.suspended_at is not null then 'paused' else 'open' end,
        'members', (select count(*) from public.memberships m where m.organization_id = o.id and m.status = 'active'),
        'devices', (select count(*) from private.venue_devices d where d.location_id = l.id and d.revoked_at is null),
        'lastSeen', (select max(d.last_seen_at) from private.venue_devices d where d.location_id = l.id and d.revoked_at is null),
        'orders30', (select count(*) from public.orders x where x.location_id = l.id and x.opened_at > now() - interval '30 days'),
        'ordersToday', (select count(*) from public.orders x where x.location_id = l.id and x.opened_at > now() - interval '24 hours'),
        'gmv30', (select coalesce(sum(p.amount), 0) from public.payments p
                  where p.location_id = l.id and p.status = 'confirmed' and p.created_at > now() - interval '30 days'),
        'currency', (select p.currency from public.payments p where p.location_id = l.id order by p.created_at desc limit 1),
        'tables', (select count(*) from public.dining_tables t where t.location_id = l.id and t.archived_at is null),
        'orders14', (select jsonb_agg((select count(*) from public.orders x
                       where x.location_id = l.id and x.opened_at >= g.day and x.opened_at < g.day + interval '1 day') order by g.day)
                     from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') as g(day))
      ) order by l.created_at)
      from public.locations l join public.organizations o on o.id = l.organization_id
    ), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'orders', d.orders, 'gmv', d.gmv) order by d.day)
      from (
        select date_trunc('day', x.opened_at)::date as day, count(*) as orders,
          coalesce(sum((select sum(p.amount) from public.payments p where p.order_id = x.id and p.status = 'confirmed')), 0) as gmv
        from public.orders x where x.opened_at > now() - interval '30 days' group by 1
      ) d
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(x.j) from (
        select jsonb_build_object('id', a.id, 'area', a.area, 'text', a.text, 'at', a.created_at,
          'venue', loc.name, 'who', coalesce(p.full_name, '')) j
        from public.audit_log a
        left join public.locations loc on loc.id = a.location_id
        left join public.profiles p on p.id = a.actor_id
        order by a.created_at desc limit 200) x
    ), '[]'::jsonb),
    'people', (select count(*) from public.profiles)
  );
end $$;

revoke all on function public.hq_live(uuid), public.platform_live() from public, anon;
grant execute on function public.hq_live(uuid), public.platform_live() to authenticated;
