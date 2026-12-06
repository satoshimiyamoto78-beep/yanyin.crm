-- Connection watch (ADR-039). Every paired phone and tablet sends a pulse
-- every ~12 s while its screen is on, and says "asleep" when the screen goes
-- off. The pulse answers with the other devices of the venue, so a waiter
-- learns at once that the kitchen tablet went silent, and hq sees who is on
-- the line, asleep, or lost.

alter table private.venue_devices
  add column if not exists pulse_at timestamptz,
  add column if not exists awake boolean not null default false;

create or replace function public.device_pulse(device_token text, state text default 'awake')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
begin
  d := private.device_by_token(device_token);
  if d.id is null then raise exception 'not paired'; end if;
  update private.venue_devices
     set pulse_at = now(),
         awake = (state = 'awake'),
         last_seen_at = case when state = 'awake' then now() else last_seen_at end
   where id = d.id;
  return jsonb_build_object(
    'now', now(),
    'peers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'kind', p.kind, 'userId', p.user_id,
        'awake', p.awake, 'pulseAt', p.pulse_at) order by p.created_at)
      from private.venue_devices p
      where p.location_id = d.location_id and p.revoked_at is null and p.id <> d.id
        and p.pulse_at > now() - interval '12 hours'
    ), '[]'::jsonb));
end $$;

revoke all on function public.device_pulse(text, text) from public;
grant execute on function public.device_pulse(text, text) to anon, authenticated;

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
      'lastSeenAt', d.last_seen_at, 'createdAt', d.created_at,
      'awake', d.awake, 'pulseAt', d.pulse_at, 'now', now()) order by d.created_at)
    from private.venue_devices d where d.location_id = location and d.revoked_at is null
  ), '[]'::jsonb);
end $$;
