-- Web push for staff phones (ADR-049). A notification for a person (mention, task,
-- a guest's QR order waiting for the OK...) also goes to the lock screen of every phone
-- where that person turned push on. The database pokes the `push` edge function with the
-- notification id (pg_net); the function sends it once and marks it. The VAPID keys are
-- made by the function on its first run and kept here, so no key passes through a person.

create extension if not exists pg_net;

create table if not exists private.push_keys (
  id boolean primary key default true check (id),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
alter table private.push_keys enable row level security;
alter table private.push_keys force row level security;

create table if not exists private.push_subs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  user_id uuid not null,
  device_id uuid,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  lang text not null default 'en',
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on private.push_subs (user_id, location_id);
create index if not exists push_subs_org on private.push_subs (organization_id);
create index if not exists push_subs_loc on private.push_subs (location_id);
alter table private.push_subs enable row level security;
alter table private.push_subs force row level security;

alter table public.staff_notifications add column if not exists pushed_at timestamptz;

-- The phone asks for the public key to subscribe.
create or replace function public.push_public_key()
returns text language sql stable security definer set search_path = '' as $$
  select public_key from private.push_keys
$$;
grant execute on function public.push_public_key() to anon, authenticated;

-- A paired phone keeps its push subscription for the person working on it.
create or replace function public.device_push_subscribe(device_token text, sub jsonb, waiter uuid default null, lang text default 'en')
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
  who uuid;
begin
  d := private.device_by_token(device_token);
  if d.id is null or d.kind <> 'floor' then raise exception 'this phone is not paired to the floor'; end if;
  who := private.device_person(d, waiter);
  if who is null then raise exception 'pick who works on this phone first'; end if;
  if coalesce(sub ->> 'endpoint', '') !~ '^https://' or sub #>> '{keys,p256dh}' is null or sub #>> '{keys,auth}' is null then
    raise exception 'not a push subscription';
  end if;
  insert into private.push_subs (organization_id, location_id, user_id, device_id, endpoint, p256dh, auth, lang)
  values (d.organization_id, d.location_id, who, d.id, sub ->> 'endpoint', sub #>> '{keys,p256dh}', sub #>> '{keys,auth}',
          case when lang in ('en', 'ru', 'vi') then lang else 'en' end)
  on conflict (endpoint) do update set user_id = excluded.user_id, device_id = excluded.device_id,
    location_id = excluded.location_id, organization_id = excluded.organization_id, lang = excluded.lang;
  return true;
end $$;
grant execute on function public.device_push_subscribe(text, jsonb, uuid, text) to anon, authenticated;

-- For the edge function only (service role): one notification, once.
create or replace function public.push_job(note bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  n public.staff_notifications;
begin
  update public.staff_notifications set pushed_at = now() where id = note and pushed_at is null returning * into n;
  if n.id is null then return null; end if;
  return jsonb_build_object(
    'kind', n.kind, 'meta', n.meta, 'refKind', n.ref_kind, 'refId', n.ref_id,
    'who', (select coalesce(nullif(p.full_name, ''), p.handle) from public.profiles p where p.id = n.actor_id),
    'keys', (select jsonb_build_object('public', k.public_key, 'private', k.private_key) from private.push_keys k),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'lang', s.lang))
                      from private.push_subs s where s.user_id = n.user_id and s.location_id = n.location_id), '[]'::jsonb));
end $$;

create or replace function public.push_keys_init(pub text, priv text)
returns text language sql security definer set search_path = '' as $$
  insert into private.push_keys (public_key, private_key) values (pub, priv) on conflict (id) do nothing;
  select public_key from private.push_keys;
$$;

create or replace function public.push_gone(endpoints text[])
returns void language sql security definer set search_path = '' as $$
  delete from private.push_subs where endpoint = any (endpoints)
$$;

revoke all on function public.push_job(bigint), public.push_keys_init(text, text), public.push_gone(text[]) from public, anon, authenticated;
grant execute on function public.push_job(bigint), public.push_keys_init(text, text), public.push_gone(text[]) to service_role;

-- A new notification for someone with push on wakes the function.
create or replace function private.push_poke()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.push_subs s where s.user_id = new.user_id and s.location_id = new.location_id) then
    begin
      perform net.http_post(
        url := 'https://jsakozxrtxoekbyuufcv.supabase.co/functions/v1/push',
        body := jsonb_build_object('id', new.id),
        headers := '{"content-type": "application/json"}'::jsonb);
    exception when others then
      null; -- push is a courtesy; the notification is already in the app.
    end;
  end if;
  return null;
end $$;
revoke all on function private.push_poke() from public, anon, authenticated;
drop trigger if exists push on public.staff_notifications;
create trigger push after insert on public.staff_notifications for each row execute function private.push_poke();
