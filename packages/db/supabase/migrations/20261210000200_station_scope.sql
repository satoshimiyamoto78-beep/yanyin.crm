-- A station tablet sees and marks only its own stations (ADR-049).
-- venue_devices.stations (added with the device_live delta): null or empty means every station.

create or replace function private.device_sees(d private.venue_devices, st text)
returns boolean language sql immutable set search_path = '' as $$
  select d.kind = 'floor' or coalesce(cardinality(d.stations), 0) = 0 or st = any (d.stations)
$$;

do $$
declare
  def text;
begin
  def := pg_get_functiondef('public.station_feed(text)'::regprocedure);
  if position('private.device_sees' in def) = 0 then
    if position('group by o.id, o.opened_at, o.no, t.number' in def) = 0 then raise exception 'station_feed changed'; end if;
    execute replace(def, 'group by o.id, o.opened_at, o.no, t.number',
      'and private.device_sees(d, oi.station)' || E'\n      ' || 'group by o.id, o.opened_at, o.no, t.number');
  end if;

  def := pg_get_functiondef('public.station_mark(text, uuid, text, text)'::regprocedure);
  if position('private.device_sees' in def) = 0 then
    if position('where id = item and location_id = d.location_id and voided_at is null' in def) = 0 then raise exception 'station_mark changed'; end if;
    execute replace(def, 'where id = item and location_id = d.location_id and voided_at is null',
      'where id = item and location_id = d.location_id and voided_at is null and private.device_sees(d, station)');
  end if;
end $$;

-- The owner sets a tablet's stations; an empty list means every station.
create or replace function public.hq_device_stations(location uuid, device uuid, stations text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  nm text;
  st text[] := (select array_agg(distinct s order by s) from unnest(coalesce(stations, '{}')) s where s in ('hot', 'cold', 'bar'));
begin
  select organization_id into org from public.locations where id = location;
  if org is null or not (private.is_platform_admin() or private.can(org, 'settings.edit')) then
    raise exception 'only the owner or an admin sets a tablet''s stations';
  end if;
  update private.venue_devices set stations = st
  where id = device and location_id = location and revoked_at is null and kind = 'station' returning name into nm;
  if nm is null then return false; end if;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (org, location, auth.uid(), 'settings', format('Tablet %s shows %s', nm, coalesce(array_to_string(st, ', '), 'every station')));
  return true;
end $$;
revoke all on function public.hq_device_stations(uuid, uuid, text[]) from public, anon;
grant execute on function public.hq_device_stations(uuid, uuid, text[]) to authenticated;

create or replace function public.hq_devices(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.locations where id = location;
  if org is null or not (private.is_platform_admin() or private.can(org, 'settings.edit')) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind, 'userId', d.user_id,
      'lastSeenAt', d.last_seen_at, 'createdAt', d.created_at, 'stations', coalesce(d.stations, '{}'),
      'awake', d.awake, 'pulseAt', d.pulse_at, 'now', now()) order by d.created_at)
    from private.venue_devices d where d.location_id = location and d.revoked_at is null
  ), '[]'::jsonb);
end $$;
