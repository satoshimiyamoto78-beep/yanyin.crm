-- Owner console on real data (ADR-033): sign-in by invitation, the menu editor
-- and the guest games saved in the database, the founder pauses or deletes a venue.

/* ------------------------------------------------------------ Venue status */

-- Paused by the founder (unpaid, abuse): guests, stations and waiters stop.
-- Deleted = archived_at: restorable for 30 days, then purged with everything in it.
alter table public.locations add column if not exists suspended_at timestamptz;

create or replace function private.venue_live(p_location uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.locations where id = p_location and archived_at is null and suspended_at is null)
$$;

-- A device of a paused or deleted venue stops answering.
create or replace function private.device_by_token(p_token text)
returns private.venue_devices language sql stable security definer set search_path = '' as $$
  select d.* from private.venue_devices d
  join public.locations l on l.id = d.location_id and l.archived_at is null and l.suspended_at is null
  where d.token = p_token and d.revoked_at is null and p_token ~ '^[a-f0-9]{32,64}$'
$$;

/* ------------------------------------------------------------ Invitations */

-- One-time codes. Only the hash is stored; the code is shown once to whoever made it.
create table if not exists private.invites (
  hash text primary key,
  kind text not null check (kind in ('founder', 'venue')),
  organization_id uuid references public.organizations on delete cascade,
  location_id uuid references public.locations on delete cascade,
  roles text[] not null default '{owner}',
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_by uuid,
  used_at timestamptz
);
alter table private.invites enable row level security;

create or replace function private.invite_hash(code text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex')
$$;

create or replace function private.new_code()
returns text language sql volatile set search_path = '' as $$
  -- 10 characters from 32 unambiguous ones (50 bits), shown as XXXXX-XXXXX.
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '')
         filter (where i < 5) || '-' ||
         string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '')
         filter (where i >= 5)
  from (select extensions.gen_random_bytes(10) b) x, generate_series(0, 9) i
$$;

-- For the sign-up function (service role): is the code good, and for what.
create or replace function public.invite_check(code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'kind', i.kind, 'venue', l.name)
  from private.invites i left join public.locations l on l.id = i.location_id
  where i.hash = private.invite_hash(code) and i.used_at is null and i.expires_at > now()
$$;
revoke all on function public.invite_check(text) from public, anon, authenticated;
grant execute on function public.invite_check(text) to service_role;

-- What the signed-in person may open: founder or not, and their venues with roles.
create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'userId', auth.uid(),
    'email', (select email from auth.users where id = auth.uid()),
    'name', (select coalesce(p.full_name, '') from public.profiles p where p.id = auth.uid()),
    'founder', private.is_platform_admin(),
    'venues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orgId', o.id, 'locationId', l.id, 'slug', l.slug, 'name', l.name, 'roles', m.roles,
        'status', case when l.archived_at is not null then 'deleted' when l.suspended_at is not null then 'paused' else 'open' end
      ) order by l.name)
      from public.memberships m
      join public.organizations o on o.id = m.organization_id
      join public.locations l on l.organization_id = o.id and (m.location_id is null or m.location_id = l.id)
      where m.user_id = auth.uid() and m.status = 'active'
    ), '[]'::jsonb)
  )
  where auth.uid() is not null
$$;
revoke all on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- The signed-in person uses a code: founder rights, or a role in a venue.
create or replace function public.redeem_invite(code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i private.invites;
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first'; end if;
  select * into i from private.invites
  where hash = private.invite_hash(code) and used_at is null and expires_at > now() for update;
  if not found then raise exception 'this code is not valid or was already used'; end if;
  update private.invites set used_by = uid, used_at = now() where hash = i.hash;
  insert into public.profiles (id, full_name)
  select uid, nullif(u.raw_user_meta_data ->> 'full_name', '') from auth.users u where u.id = uid
  on conflict (id) do nothing;
  if i.kind = 'founder' then
    insert into private.platform_admins (user_id) values (uid) on conflict do nothing;
  else
    if exists (select 1 from public.memberships where user_id = uid and organization_id = i.organization_id) then
      update public.memberships
      set roles = array(select distinct unnest(roles || i.roles)), status = 'active', left_at = null
      where user_id = uid and organization_id = i.organization_id;
    else
      insert into public.memberships (organization_id, location_id, user_id, roles)
      values (i.organization_id, null, uid, i.roles);
    end if;
    insert into public.audit_log (organization_id, location_id, actor_id, area, text)
    values (i.organization_id, i.location_id, uid, 'team', 'joined by invitation as ' || array_to_string(i.roles, ', '));
  end if;
  return public.my_access();
end $$;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

/* ------------------------------------------------------------ Founder */

-- The founder's actions have their own journal area.
alter table public.audit_log drop constraint if exists audit_log_area_check;
alter table public.audit_log add constraint audit_log_area_check
  check (area = any (array['menu', 'money', 'team', 'orders', 'stock', 'settings', 'shift', 'platform']));

create or replace function public.platform_venues()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'founder only'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'locationId', l.id, 'orgId', o.id, 'slug', l.slug, 'name', l.name, 'city', l.city, 'plan', o.plan,
      'status', case when l.archived_at is not null then 'deleted' when l.suspended_at is not null then 'paused' else 'open' end,
      'deletedAt', l.archived_at, 'pausedAt', l.suspended_at,
      'purgeAt', l.archived_at + interval '30 days',
      'members', (select count(*) from public.memberships m where m.organization_id = o.id and m.status = 'active'),
      'ordersToday', (select count(*) from public.orders x where x.location_id = l.id and x.opened_at > now() - interval '24 hours'),
      'devices', (select count(*) from private.venue_devices d where d.location_id = l.id and d.revoked_at is null)
    ) order by l.created_at)
    from public.locations l join public.organizations o on o.id = l.organization_id
  ), '[]'::jsonb);
end $$;

-- open | pause | delete | restore. Every change is journaled.
create or replace function public.platform_venue_state(location uuid, state text, reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
begin
  if not private.is_platform_admin() then raise exception 'founder only'; end if;
  select * into l from public.locations where id = location for update;
  if not found then raise exception 'no such venue'; end if;
  if state = 'pause' then
    update public.locations set suspended_at = coalesce(suspended_at, now()) where id = l.id;
  elsif state = 'open' then
    update public.locations set suspended_at = null where id = l.id;
  elsif state = 'delete' then
    update public.locations set archived_at = coalesce(archived_at, now()) where id = l.id;
  elsif state = 'restore' then
    update public.locations set archived_at = null where id = l.id;
  else
    raise exception 'unknown state';
  end if;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text, sensitive)
  values (l.organization_id, l.id, auth.uid(), 'platform', 'venue ' || state || coalesce(': ' || left(reason, 200), ''), true);
  insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
  values (l.organization_id, l.id, 'venue.' || state, auth.uid(), 'location', l.id, jsonb_build_object('reason', reason));
  return (select x from jsonb_array_elements(public.platform_venues()) x where x ->> 'locationId' = l.id::text);
end $$;

-- A one-time code that makes its holder the venue's owner (or another role).
create or replace function public.platform_invite(location uuid, roles text[] default '{owner}')
returns text language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  code text := private.new_code();
begin
  if not private.is_platform_admin()
     and not exists (select 1 from public.locations x where x.id = location and private.can(x.organization_id, 'team.edit')) then
    raise exception 'not allowed';
  end if;
  if not roles <@ array['owner','admin','manager','senior','waiter','bartender','cook','host','runner','accountant'] or cardinality(roles) = 0 then
    raise exception 'unknown role';
  end if;
  if 'owner' = any (roles) and not private.is_platform_admin()
     and not exists (select 1 from public.locations x where x.id = location and private.has_role(x.organization_id, array['owner'])) then
    raise exception 'only an owner can invite an owner';
  end if;
  select * into l from public.locations where id = location;
  insert into private.invites (hash, kind, organization_id, location_id, roles, created_by)
  values (private.invite_hash(code), 'venue', l.organization_id, l.id, roles, auth.uid());
  return code;
end $$;

-- Thirty days after deletion: a venue that never took a payment goes for good; one with money on its
-- books stays archived and read-only (accounting is kept 10 years, ADR-020).
create or replace function private.purge_deleted_venues()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.locations l
  where l.archived_at < now() - interval '30 days'
    and not exists (select 1 from public.payments p where p.location_id = l.id);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.platform_venues(), public.platform_venue_state(uuid, text, text), public.platform_invite(uuid, text[]) from public, anon;
grant execute on function public.platform_venues(), public.platform_venue_state(uuid, text, text), public.platform_invite(uuid, text[]) to authenticated;

/* ------------------------------------------------------------ Menu overlay */

-- The admin's menu edits (the app's MenuEdits document), one per venue. Guests,
-- waiters and stations lay it over the menu; the server prices from menu_items,
-- which hq_save_menu keeps in step.
create table if not exists public.menu_overlays (
  location_id uuid primary key references public.locations on delete cascade,
  organization_id uuid not null references public.organizations on delete cascade,
  edits jsonb not null default '{}'::jsonb,
  version integer not null default 0,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index if not exists menu_overlays_org on public.menu_overlays (organization_id);
alter table public.menu_overlays enable row level security;
drop policy if exists "members read the overlay" on public.menu_overlays;
create policy "members read the overlay" on public.menu_overlays for select to authenticated
  using (organization_id in (select private.user_org_ids()));

-- The seed values of a dish, kept once, so removing an edit brings them back.
alter table public.menu_items add column if not exists seed jsonb;
alter table public.menu_variants add column if not exists seed_price bigint;

/*
 * Saves the editor's document and brings menu_items in line: price, name,
 * description, photos (web addresses only), hidden or archived. New dishes are
 * added under the category with the same English name (`cats` maps the app's
 * category ids to English names and roles). Returns the new version.
 */
create or replace function public.hq_save_menu(location uuid, edits jsonb, cats jsonb default '{}'::jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  v integer;
  n jsonb;
  cat_id uuid;
  cname text;
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.can(l.organization_id, 'menu.edit') or private.is_platform_admin()) then raise exception 'not allowed'; end if;
  if jsonb_typeof(edits) <> 'object' or pg_column_size(edits) > 600000 then raise exception 'the menu document is too big'; end if;

  insert into public.menu_overlays (location_id, organization_id, edits, version, updated_by)
  values (l.id, l.organization_id, edits, 1, auth.uid())
  on conflict (location_id) do update set edits = excluded.edits, version = public.menu_overlays.version + 1,
    updated_by = excluded.updated_by, updated_at = now()
  returning version into v;

  -- New dishes first, so the update below covers them too.
  for n in select * from jsonb_array_elements(coalesce(edits -> 'added', '[]'::jsonb)) loop
    continue when coalesce(n ->> 'id', '') !~ '^[a-z0-9-]{1,80}$';
    cname := coalesce(cats -> (n ->> 'categoryId') ->> 'en', '');
    cat_id := null;
    select id into cat_id from public.menu_categories
    where location_id = l.id and archived_at is null and lower(name ->> 'en') = lower(cname) limit 1;
    if cat_id is null and cname <> '' then
      insert into public.menu_categories (organization_id, location_id, name, role, position)
      values (l.organization_id, l.id, jsonb_build_object('en', cname, 'ru', coalesce(cats -> (n ->> 'categoryId') ->> 'ru', cname)),
              coalesce(cats -> (n ->> 'categoryId') ->> 'role', 'food'),
              (select coalesce(max(position), 0) + 1 from public.menu_categories where location_id = l.id))
      returning id into cat_id;
    end if;
    continue when cat_id is null;
    -- A dish made in the editor keeps its own values as the seed, marked as added.
    insert into public.menu_items (organization_id, location_id, category_id, slug, name, description, price, status, position, seed)
    values (l.organization_id, l.id, cat_id, n ->> 'id', coalesce(n -> 'name', '{}'::jsonb), coalesce(n -> 'description', '{}'::jsonb),
            greatest(0, coalesce((n ->> 'price')::bigint, 0)), 'published',
            (select coalesce(max(position), 0) + 1 from public.menu_items where category_id = cat_id),
            jsonb_build_object('added', true, 'price', greatest(0, coalesce((n ->> 'price')::bigint, 0)),
              'name', coalesce(n -> 'name', '{}'::jsonb), 'description', coalesce(n -> 'description', '{}'::jsonb),
              'photos', coalesce(n -> 'photos', '[]'::jsonb), 'status', 'published'))
    on conflict (location_id, slug) where slug is not null do update set seed = excluded.seed, category_id = excluded.category_id
      where public.menu_items.seed ->> 'added' = 'true';
  end loop;

  update public.menu_items set seed = jsonb_build_object('price', price, 'name', name, 'description', description, 'photos', to_jsonb(photos), 'status', status)
  where location_id = l.id and seed is null;
  update public.menu_variants mv set seed_price = mv.price
  from public.menu_items i where i.id = mv.item_id and i.location_id = l.id and mv.seed_price is null;

  update public.menu_items i set
    price = greatest(0, coalesce((x.e ->> 'price')::bigint, (i.seed ->> 'price')::bigint)),
    name = (i.seed -> 'name') || coalesce(x.e -> 'name', '{}'::jsonb),
    description = coalesce(i.seed -> 'description', '{}'::jsonb) || coalesce(x.e -> 'description', '{}'::jsonb),
    photos = coalesce(
      (select array_agg(p) from (select jsonb_array_elements_text(x.e -> 'photos') p limit 5) ph where p ~ '^https://'),
      case when x.e ->> 'photo' ~ '^https://' then array[x.e ->> 'photo'] end,
      array(select jsonb_array_elements_text(coalesce(i.seed -> 'photos', '[]'::jsonb)))),
    status = case when coalesce((x.e ->> 'hidden')::boolean, false) then 'hidden' else coalesce(i.seed ->> 'status', 'published') end,
    -- Archived in the editor, or an added dish the admin deleted.
    archived_at = case when coalesce((x.e ->> 'archived')::boolean, false)
        or (coalesce((i.seed ->> 'added')::boolean, false)
            and not exists (select 1 from jsonb_array_elements(coalesce(edits -> 'added', '[]'::jsonb)) a where a ->> 'id' = i.slug))
      then coalesce(i.archived_at, now()) else null end
  from (select i2.id, edits -> 'items' -> i2.slug as e from public.menu_items i2 where i2.location_id = l.id) x
  where x.id = i.id;

  -- Size prices by English size name.
  update public.menu_variants mv set price = coalesce(
    (select (ve ->> 'price')::bigint from public.menu_items i, jsonb_array_elements(coalesce(edits -> 'items' -> i.slug -> 'variants', '[]'::jsonb)) ve
     where i.id = mv.item_id and lower(ve ->> 'name') = lower(mv.name ->> 'en') limit 1),
    mv.seed_price)
  from public.menu_items i where i.id = mv.item_id and i.location_id = l.id;

  insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
  values (l.organization_id, l.id, 'menu.saved', auth.uid(), 'location', l.id, jsonb_build_object('version', v));
  return v;
end $$;
revoke all on function public.hq_save_menu(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.hq_save_menu(uuid, jsonb, jsonb) to authenticated;

/* ------------------------------------------------------------ Games */

-- Guest games and builders live in locations.settings.games (shape in apps/web/src/lib/games.ts).
create or replace function public.hq_save_games(location uuid, games jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.locations;
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.can(l.organization_id, 'menu.edit') or private.is_platform_admin()) then raise exception 'not allowed'; end if;
  if jsonb_typeof(games) <> 'object' or pg_column_size(games) > 60000 then raise exception 'bad settings'; end if;
  update public.locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{games}', games) where id = l.id;
  insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
  values (l.organization_id, l.id, 'games.saved', auth.uid(), 'location', l.id, games);
  return games;
end $$;
revoke all on function public.hq_save_games(uuid, jsonb) from public, anon;
grant execute on function public.hq_save_games(uuid, jsonb) to authenticated;

/* ------------------------------------------------------------ What every screen pulls */

-- Status, the menu overlay and the games, for the guest menu, the waiter and the stations.
create or replace function public.guest_venue(venue_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'locationId', l.id,
    'status', case when l.archived_at is not null then 'closed' when l.suspended_at is not null then 'paused' else 'open' end,
    'menu', case when l.archived_at is null and l.suspended_at is null then
      (select jsonb_build_object('version', m.version, 'edits', m.edits) from public.menu_overlays m where m.location_id = l.id) end,
    'games', coalesce(l.settings -> 'games', '{}'::jsonb)
  )
  from public.locations l where l.slug = venue_slug
$$;
revoke all on function public.guest_venue(text) from public;
grant execute on function public.guest_venue(text) to anon, authenticated;

-- A paused venue takes no orders.
create or replace function private.guard_venue_orders()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.venue_live(new.location_id) then raise exception 'this venue is paused'; end if;
  return new;
end $$;
drop trigger if exists guard_venue_orders on public.order_items;
create trigger guard_venue_orders before insert on public.order_items
  for each row execute function private.guard_venue_orders();

/* ------------------------------------------------------------ Dish photos */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-photos', 'menu-photos', true, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Files go under <organization id>/…; whoever may edit that menu may upload there.
drop policy if exists "menu editors upload photos" on storage.objects;
create policy "menu editors upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-photos' and (
    (storage.foldername(name))[1] in (select x::text from private.org_ids_can('menu.edit') x) or private.is_platform_admin()));
drop policy if exists "menu editors manage photos" on storage.objects;
create policy "menu editors manage photos" on storage.objects for delete to authenticated
  using (bucket_id = 'menu-photos' and (
    (storage.foldername(name))[1] in (select x::text from private.org_ids_can('menu.edit') x) or private.is_platform_admin()));

-- Daily purge of venues deleted more than 30 days ago.
create extension if not exists pg_cron;
select cron.schedule('purge-deleted-venues', '17 3 * * *', $$select private.purge_deleted_venues()$$);
