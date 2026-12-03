-- yanyin.crm · 0001 · Tenancy: organizations, venues (locations), people, memberships, joining.
-- ADR-002: one schema, organization_id on every tenant table, RLS checks membership.
-- Helper functions live in `private`, are security definer + stable, and pin search_path.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- updated_at on every table ------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Organizations (a company: one owner, one plan, one or more venues) -----------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  country char(2) not null default 'VN',
  currency char(3) not null default 'VND',
  region text not null default 'ap-southeast-1',
  plan text not null default 'free' check (plan in ('free', 'starter', 'pro', 'ultimate')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Venues (a restaurant, café, bar; the guest QR points at one) -------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  kind text not null default 'restaurant',
  address text,
  city text,
  timezone text not null default 'Asia/Ho_Chi_Minh',
  languages text[] not null default array['en', 'vi'],
  -- Money rules (docs/07 §94): basis points so nothing is a float.
  service_bp integer not null default 500 check (service_bp between 0 and 3000),
  service_when text not null default 'dinein' check (service_when in ('all', 'dinein', 'groups')),
  vat_bp integer not null default 800 check (vat_bp between 0 and 3000),
  vat_included boolean not null default true,
  rounding integer not null default 1000 check (rounding in (1, 500, 1000, 5000)),
  tips_bp integer[] not null default array[500, 1000, 1500],
  -- Opening hours: [{open,from,to}] Monday first; holidays separately.
  hours jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index locations_org_idx on public.locations (organization_id);

-- People: one account for every venue and role (auth.users is Supabase Auth) ---
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  handle text unique check (handle ~ '^[a-z0-9_.]{3,24}$'),
  phone text,
  locale text not null default 'en',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Membership: who works where and as what. location_id null = every venue of the org.
create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid references public.locations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  roles text[] not null check (cardinality(roles) > 0 and roles <@ array['owner', 'admin', 'manager', 'senior', 'waiter', 'bartender', 'cook', 'host', 'runner', 'accountant']),
  stations text[] not null default '{}',
  -- Per-person exceptions to the role's rights: {"orders.discount": true, "cash.drawer": false}.
  perms_override jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active', 'left')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index memberships_one_per_place on public.memberships (organization_id, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid), user_id);
create index memberships_user_idx on public.memberships (user_id) where status = 'active';
create index memberships_org_idx on public.memberships (organization_id);

-- Platform staff (the founder's console). Not readable by venues.
create table private.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- Helpers ----------------------------------------------------------------------
create or replace function private.user_org_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organization_id from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
$$;

create or replace function private.has_role(p_org uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid()) and m.status = 'active'
      and m.organization_id = p_org and m.roles && p_roles
  )
$$;

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.platform_admins a where a.user_id = (select auth.uid()))
$$;

-- Policies use these set-returning forms: evaluated once per query, not once per row.
create or replace function private.org_ids_with_role(p_roles text[])
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organization_id from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.roles && p_roles
$$;

grant execute on function private.user_org_ids() to authenticated;
grant execute on function private.org_ids_with_role(text[]) to authenticated;
grant execute on function private.has_role(uuid, text[]) to authenticated;
grant execute on function private.is_platform_admin() to authenticated;

-- Joining (docs/07 §93): one team link per venue; requests wait for an admin ------
create table public.join_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  code text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  active boolean not null default true,
  needs_approval boolean not null default true,
  default_role text not null default 'waiter',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index join_links_org_idx on public.join_links (organization_id);

create table public.join_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  wants_role text not null default 'waiter',
  status text not null default 'new' check (status in ('new', 'ok', 'no')),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (location_id, user_id)
);
create index join_requests_org_idx on public.join_requests (organization_id);

-- A person opens the team link: the request is created for them (or they join at once).
create or replace function public.request_to_join(link_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  l public.join_links;
begin
  if (select auth.uid()) is null then raise exception 'sign in first'; end if;
  select * into l from public.join_links where code = upper(link_code) and active;
  if not found then raise exception 'this link does not work any more'; end if;
  if not l.needs_approval then
    insert into public.memberships (organization_id, location_id, user_id, roles)
    values (l.organization_id, l.location_id, (select auth.uid()), array[l.default_role])
    on conflict do nothing;
    return 'joined';
  end if;
  insert into public.join_requests (organization_id, location_id, user_id, wants_role)
  values (l.organization_id, l.location_id, (select auth.uid()), l.default_role)
  on conflict (location_id, user_id) do update set status = 'new', updated_at = now();
  return 'waiting';
end $$;
grant execute on function public.request_to_join(text) to authenticated;

-- The admin answers: approve with roles, or decline.
create or replace function public.decide_join(request_id uuid, approve boolean, give_roles text[] default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.join_requests;
begin
  select * into r from public.join_requests where id = request_id;
  if not found or not private.has_role(r.organization_id, array['owner', 'admin', 'manager']) then
    raise exception 'not allowed';
  end if;
  update public.join_requests
  set status = case when approve then 'ok' else 'no' end, decided_by = (select auth.uid()), decided_at = now()
  where id = request_id;
  if approve then
    insert into public.memberships (organization_id, location_id, user_id, roles)
    values (r.organization_id, r.location_id, r.user_id, coalesce(give_roles, array[r.wants_role]))
    on conflict do nothing;
  end if;
end $$;
grant execute on function public.decide_join(uuid, boolean, text[]) to authenticated;

-- Triggers -----------------------------------------------------------------------
create trigger touch before update on public.organizations for each row execute function private.touch_updated_at();
create trigger touch before update on public.locations for each row execute function private.touch_updated_at();
create trigger touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger touch before update on public.memberships for each row execute function private.touch_updated_at();
create trigger touch before update on public.join_links for each row execute function private.touch_updated_at();
create trigger touch before update on public.join_requests for each row execute function private.touch_updated_at();

-- RLS --------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.organizations force row level security;
create policy "members read their org" on public.organizations for select to authenticated
  using (id in (select private.user_org_ids()) or private.is_platform_admin());
create policy "owner edits the org" on public.organizations for update to authenticated
  using (id in (select private.org_ids_with_role(array['owner']))) with check (id in (select private.org_ids_with_role(array['owner'])));

alter table public.locations enable row level security;
alter table public.locations force row level security;
create policy "members read venues" on public.locations for select to authenticated
  using (organization_id in (select private.user_org_ids()) or private.is_platform_admin());
create policy "owner and admin edit venues" on public.locations for all to authenticated
  using (organization_id in (select private.org_ids_with_role(array['owner', 'admin'])))
  with check (organization_id in (select private.org_ids_with_role(array['owner', 'admin'])));

alter table public.profiles enable row level security;
alter table public.profiles force row level security;
-- A person sees themselves and the people they work with (names, @ID, photo).
create policy "self and teammates read profiles" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.memberships m
      where m.user_id = profiles.id and m.organization_id in (select private.user_org_ids())
    )
  );
create policy "self edits own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "self creates own profile" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));

alter table public.memberships enable row level security;
alter table public.memberships force row level security;
create policy "members read the team" on public.memberships for select to authenticated
  using (organization_id in (select private.user_org_ids()) or user_id = (select auth.uid()));
-- Admins and managers manage the team; only the owner gives or takes owner and admin.
create policy "admins manage the team" on public.memberships for all to authenticated
  using (
    organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager']))
    and (organization_id in (select private.org_ids_with_role(array['owner'])) or not roles && array['owner', 'admin'])
  )
  with check (
    organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager']))
    and (organization_id in (select private.org_ids_with_role(array['owner'])) or not roles && array['owner', 'admin'])
  );

alter table public.join_links enable row level security;
alter table public.join_links force row level security;
create policy "admins manage join links" on public.join_links for all to authenticated
  using (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])))
  with check (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])));

alter table public.join_requests enable row level security;
alter table public.join_requests force row level security;
create policy "admins and the asker read requests" on public.join_requests for select to authenticated
  using (user_id = (select auth.uid()) or organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])));

-- Explicit API access (the project does not grant new tables automatically).
grant select, update on public.organizations to authenticated;
grant select, insert, update, delete on public.locations, public.memberships, public.join_links to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.join_requests to authenticated;
