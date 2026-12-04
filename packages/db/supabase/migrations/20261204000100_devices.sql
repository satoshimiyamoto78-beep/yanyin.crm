-- yanyin.crm · 0006 · Venue devices: a shared wall tablet (station) works the
-- live tickets with a device token instead of a personal login (ADR-032).
-- The token is a secret in the pairing link; a new token unpairs the old tablet.

create table private.venue_devices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  kind text not null default 'station' check (kind in ('station')),
  name text not null,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index venue_devices_loc_idx on private.venue_devices (location_id);

create or replace function private.device_by_token(p_token text)
returns private.venue_devices language sql stable security definer set search_path = '' as $$
  select * from private.venue_devices
  where token = p_token and revoked_at is null and p_token ~ '^[a-f0-9]{32,64}$'
$$;

-- What the stations work now: open dishes plus those made ready in the last 30 minutes.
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
          'voided', oi.voided_reason, 'at', oi.created_at) order by oi.created_at)
      ) j
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      left join public.dining_tables t on t.id = o.table_id
      where o.location_id = d.location_id and o.status in ('open', 'bill')
        and (oi.state in ('new', 'cooking') or (oi.state = 'ready' and oi.updated_at > now() - interval '30 minutes'))
      group by o.id, o.opened_at, o.no, t.number
    ) x
  ), '[]'::jsonb);
end $$;

-- A station moves a dish on, or cannot make it (with a reason).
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
    update public.order_items set voided_reason = left(reason, 200), voided_at = now()
    where id = item and location_id = d.location_id and voided_at is null;
    ok := found;
    if ok then
      insert into public.audit_log (organization_id, location_id, actor_id, area, text)
      select organization_id, location_id, null, 'orders', format('Station %s cancelled %s ×%s · %s', d.name, name ->> 'en', qty, reason)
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

revoke all on function private.device_by_token(text) from public, anon, authenticated;
revoke all on function public.station_feed(text), public.station_mark(text, uuid, text, text) from public;
grant execute on function public.station_feed(text), public.station_mark(text, uuid, text, text) to anon, authenticated;

-- Owners and admins pair a station tablet from the console; the token comes back once.
create or replace function public.pair_station(location uuid, device_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  tok text;
begin
  select organization_id into org from public.locations where id = location;
  if org is null or not (org in (select private.org_ids_with_role(array['owner', 'admin', 'manager']))) then
    raise exception 'only the owner or an admin pairs a station';
  end if;
  insert into private.venue_devices (organization_id, location_id, name)
  values (org, location, left(device_name, 60)) returning token into tok;
  return tok;
end $$;
revoke all on function public.pair_station(uuid, text) from public, anon;
grant execute on function public.pair_station(uuid, text) to authenticated;
