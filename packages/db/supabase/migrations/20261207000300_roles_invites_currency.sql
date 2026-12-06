-- yanyin.crm · Real roles, staff invitations, any currency (ADR-038).
--
-- Roles: the venue's role list (the "roles" document the owner edits in hq →
-- Team → Roles) is what the server checks. A built-in role the owner never
-- edited keeps its default rights (private.role_perms). The owner has every
-- right. Nobody can give a right they do not have themselves.
--
-- Invitations: hq makes a one-time code for the roles chosen; the person opens
-- the link, makes an account, picks an @ID and their phone becomes their own
-- device on the venue (no shared-phone picker).
--
-- Currency: any ISO 4217 code, set by the owner while the venue has no money
-- on its books yet.

/* ------------------------------------------------------------------ roles */

-- Custom role ids live in the venue's roles document; the column only checks the shape.
alter table public.memberships drop constraint if exists memberships_roles_check;
alter table public.memberships add constraint memberships_roles_check
  check (cardinality(roles) between 1 and 8 and array_to_string(roles, ',') ~ '^[a-z0-9_-]{1,40}(,[a-z0-9_-]{1,40})*$');

-- Two new rights the console needs, given to the owner, admins and managers by default.
insert into private.role_perms (role, perm)
select r, p from unnest(array['owner', 'admin', 'manager']) r, unnest(array['quests.edit', 'settings.edit']) p
on conflict do nothing;

-- The rights of one role in an organisation: from the owner's roles document, else the default.
create or replace function private.role_rights(p_org uuid, p_role text)
returns text[] language sql stable security definer set search_path = '' as $$
  select case
    when p_role = 'owner' then (select array_agg(distinct perm) from private.role_perms)
    else coalesce(
      (select array(select jsonb_array_elements_text(r -> 'perms'))
       from public.venue_docs d, jsonb_array_elements(case when jsonb_typeof(d.data) = 'array' then d.data else '[]'::jsonb end) r
       where d.organization_id = p_org and d.key = 'roles' and r ->> 'id' = p_role
       limit 1),
      (select array_agg(perm) from private.role_perms where role = p_role),
      '{}'::text[])
  end
$$;

-- Does the signed-in person have this right? Owner: always. Then the per-person
-- exception (membership or the owner's "perm-overrides" document), then the roles.
create or replace function private.can(p_org uuid, p_perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid()) and m.status = 'active' and m.organization_id = p_org
      and ('owner' = any (m.roles) or coalesce(
        (m.perms_override ->> p_perm)::boolean,
        (select (d.data -> m.user_id::text ->> p_perm)::boolean from public.venue_docs d
         where d.organization_id = p_org and d.key = 'perm-overrides' and jsonb_typeof(d.data) = 'object' limit 1),
        exists (select 1 from unnest(m.roles) r where p_perm = any (private.role_rights(p_org, r)))
      ))
  )
$$;

-- Every right the signed-in person has in an organisation (for the screens: what to show).
create or replace function private.my_rights(p_org uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p order by p), '{}') from (select distinct perm p from private.role_perms) x
  where private.can(p_org, x.p)
$$;

-- May open the hq console at all: any right that belongs to the console.
create or replace function private.console_ok(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.my_rights(p_org) && array['menu.edit', 'stock.edit', 'team.edit', 'schedule.edit', 'reports.view',
    'finance.view', 'settings.money', 'settings.edit', 'quests.edit']
$$;

-- May the signed-in person give this role to someone? Owner: any. Others: never
-- "owner", and only a role whose rights they all have themselves (and team.edit).
create or replace function private.can_grant(p_org uuid, p_role text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_role(p_org, array['owner'])
    or (p_role <> 'owner' and private.can(p_org, 'team.edit')
        and private.role_rights(p_org, p_role) <@ private.my_rights(p_org))
$$;

-- The roles and the rights documents shape the rights themselves: only the owner saves them.
create or replace function private.owner_doc(k text)
returns boolean language sql immutable set search_path = '' as $$
  select k in ('moves', 'expenses', 'expenses-v2', 'budget', 'closed-months', 'paid', 'hr', 'money-rules', 'roles', 'perm-overrides')
$$;

revoke all on function private.role_rights(uuid, text), private.my_rights(uuid), private.console_ok(uuid), private.can_grant(uuid, text) from public, anon;
grant execute on function private.role_rights(uuid, text), private.my_rights(uuid), private.console_ok(uuid), private.can_grant(uuid, text) to authenticated;

-- Change someone's roles. Not the owner's (unless you are the owner), not your own,
-- and only roles you may give.
create or replace function public.hq_member_roles(location uuid, member uuid, roles text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  m public.memberships;
  r text;
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if member = auth.uid() then raise exception 'you cannot change your own role'; end if;
  select * into m from public.memberships where organization_id = l.organization_id and user_id = member and status = 'active';
  if not found then raise exception 'this person is not on the team'; end if;
  if cardinality(roles) = 0 then raise exception 'pick at least one role'; end if;
  foreach r in array (m.roles || roles) loop
    if not private.can_grant(l.organization_id, r) then raise exception 'you cannot give or take the role %', r; end if;
  end loop;
  update public.memberships set roles = array(select distinct unnest(hq_member_roles.roles)) where id = m.id;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'team', 'Roles changed: ' || array_to_string(hq_member_roles.roles, ', '));
  return true;
end $$;

-- Take someone off the team: their account stays, the venue and their phone close for them.
create or replace function public.hq_member_remove(location uuid, member uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  m public.memberships;
  r text;
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if member = auth.uid() then raise exception 'you cannot remove yourself'; end if;
  select * into m from public.memberships where organization_id = l.organization_id and user_id = member and status = 'active';
  if not found then raise exception 'this person is not on the team'; end if;
  foreach r in array m.roles loop
    if not private.can_grant(l.organization_id, r) then raise exception 'you cannot remove someone with the role %', r; end if;
  end loop;
  update public.memberships set status = 'left', left_at = now() where id = m.id;
  update private.venue_devices set revoked_at = now() where user_id = member and organization_id = l.organization_id and revoked_at is null;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'team', 'Removed from the team');
  return true;
end $$;

revoke all on function public.hq_member_roles(uuid, uuid, text[]), public.hq_member_remove(uuid, uuid) from public, anon;
grant execute on function public.hq_member_roles(uuid, uuid, text[]), public.hq_member_remove(uuid, uuid) to authenticated;

/* --------------------------------------------- console checks on rights */

-- Stock, tech cards and quests: each needs its own right.
create or replace function private.venue_writer(p_location uuid, p_perm text)
returns public.locations language plpgsql stable security definer set search_path = '' as $$
declare l public.locations;
begin
  select * into l from public.locations where id = p_location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.can(l.organization_id, p_perm)) then
    raise exception 'you do not have the right for this';
  end if;
  return l;
end $$;
revoke all on function private.venue_writer(uuid, text) from public, anon;

-- Rewrite the console functions to check rights instead of fixed role names.
do $$
declare
  f record;
  src text;
begin
  for f in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('hq_live', 'hq_sales', 'hq_stock_item_save', 'hq_stock_receive', 'hq_stock_adjust',
      'hq_techcard_save', 'hq_quest_save', 'doc_save', 'decide_join', 'hq_device_pair', 'hq_device_forget', 'hq_devices', 'pair_station')
  loop
    src := pg_get_functiondef(f.oid);
    src := replace(src, 'private.has_role(l.organization_id, array[''owner'', ''admin'', ''manager''])', 'private.console_ok(l.organization_id)');
    src := replace(src, 'private.has_role(l.organization_id, array[''owner''])', 'private.can(l.organization_id, ''finance.view'')');
    src := replace(src, 'private.has_role(r.organization_id, array[''owner'', ''admin'', ''manager''])', 'private.can(r.organization_id, ''team.edit'')');
    src := replace(src, 'org in (select private.org_ids_with_role(array[''owner'', ''admin'', ''manager'']))', 'private.can(org, ''settings.edit'')');
    src := replace(src, 'private.has_role(org, array[''owner'', ''admin'', ''manager''])', 'private.can(org, ''settings.edit'')');
    if f.proname in ('hq_stock_item_save', 'hq_stock_receive', 'hq_stock_adjust', 'hq_techcard_save') then
      src := replace(src, 'private.venue_writer(location)', 'private.venue_writer(location, ''stock.edit'')');
    elsif f.proname = 'hq_quest_save' then
      src := replace(src, 'private.venue_writer(location)', 'private.venue_writer(location, ''quests.edit'')');
    end if;
    -- doc_save keeps "owner only" for money and rights documents.
    if f.proname = 'doc_save' then
      src := replace(src, 'private.can(l.organization_id, ''finance.view'')', 'private.has_role(l.organization_id, array[''owner''])');
    end if;
    execute src;
  end loop;
end $$;

/* ------------------------------------------------------------ invitations */

alter table private.invites add column if not exists id uuid not null default gen_random_uuid();
alter table private.invites add column if not exists label text;

-- A one-time link for a new team member, with the roles chosen. Seven days.
create or replace function public.hq_invite(location uuid, roles text[], label text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  code text := private.new_code();
  r text;
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.can(l.organization_id, 'team.edit')) then
    raise exception 'you do not have the right to invite people';
  end if;
  if roles is null or cardinality(roles) = 0 then raise exception 'pick at least one role'; end if;
  foreach r in array roles loop
    if r !~ '^[a-z0-9_-]{1,40}$' then raise exception 'unknown role'; end if;
    if not (private.is_platform_admin() or private.can_grant(l.organization_id, r)) then
      raise exception 'you cannot give the role %', r;
    end if;
  end loop;
  insert into private.invites (hash, kind, organization_id, location_id, roles, created_by, expires_at, label)
  values (private.invite_hash(code), 'venue', l.organization_id, l.id, hq_invite.roles, auth.uid(), now() + interval '7 days',
          nullif(left(btrim(coalesce(hq_invite.label, '')), 60), ''));
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'team', 'Invitation made: ' || array_to_string(hq_invite.roles, ', '));
  return code;
end $$;

-- Open invitations (not used, not expired) for the team page.
create or replace function public.hq_invites(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found or not (private.is_platform_admin() or private.can(l.organization_id, 'team.edit')) then raise exception 'not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', i.id, 'roles', i.roles, 'label', i.label, 'createdAt', i.created_at,
      'expiresAt', i.expires_at) order by i.created_at desc)
    from private.invites i where i.location_id = location and i.kind = 'venue' and i.used_at is null and i.expires_at > now()
  ), '[]'::jsonb);
end $$;

-- Cancel an invitation that was not used yet.
create or replace function public.hq_invite_cancel(location uuid, invite uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found or not (private.is_platform_admin() or private.can(l.organization_id, 'team.edit')) then raise exception 'not allowed'; end if;
  update private.invites set expires_at = now() where id = invite and location_id = location and used_at is null;
  return found;
end $$;

revoke all on function public.hq_invite(uuid, text[], text), public.hq_invites(uuid), public.hq_invite_cancel(uuid, uuid) from public, anon;
grant execute on function public.hq_invite(uuid, text[], text), public.hq_invites(uuid), public.hq_invite_cancel(uuid, uuid) to authenticated;

-- The @ID a person picks for themselves; one per person across the platform.
create or replace function public.set_my_handle(handle text)
returns text language plpgsql security definer set search_path = '' as $$
declare h text := lower(btrim(handle));
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if h !~ '^[a-z0-9_.]{3,24}$' then raise exception 'an @ID is 3 to 24 letters, digits, _ or .'; end if;
  if exists (select 1 from public.profiles p where p.handle = h and p.id <> auth.uid()) then
    raise exception 'this @ID is taken';
  end if;
  insert into public.profiles (id, handle) values (auth.uid(), h)
  on conflict (id) do update set handle = h, updated_at = now();
  return h;
end $$;
revoke all on function public.set_my_handle(text) from public, anon;
grant execute on function public.set_my_handle(text) to authenticated;

/* -------------------------------------------------------- own phone */

alter table private.venue_devices add column if not exists user_id uuid references auth.users on delete cascade;
create index if not exists venue_devices_user_idx on private.venue_devices (user_id) where user_id is not null;

-- A device of someone who left the team stops at once.
create or replace function private.device_by_token(p_token text)
returns private.venue_devices language sql stable security definer set search_path = '' as $$
  select d.* from private.venue_devices d
  join public.locations l on l.id = d.location_id and l.archived_at is null and l.suspended_at is null
  where d.token = p_token and d.revoked_at is null and p_token ~ '^[a-f0-9]{32,64}$'
    and (d.user_id is null or exists (select 1 from public.memberships m
         where m.user_id = d.user_id and m.organization_id = d.organization_id and m.status = 'active'))
$$;

-- The signed-in team member's own phone on a venue: the same device link, tied to them.
create or replace function public.my_device(location uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  tok text;
  nm text;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.organization_id = l.organization_id and m.status = 'active') then
    raise exception 'you are not on this team';
  end if;
  select token into tok from private.venue_devices
  where user_id = auth.uid() and location_id = l.id and kind = 'floor' and revoked_at is null limit 1;
  if tok is not null then return tok; end if;
  select coalesce(nullif(p.full_name, ''), p.handle, 'Staff') into nm from public.profiles p where p.id = auth.uid();
  insert into private.venue_devices (organization_id, location_id, name, kind, user_id)
  values (l.organization_id, l.id, left(coalesce(nm, 'Staff') || ' · own phone', 60), 'floor', auth.uid())
  returning token into tok;
  return tok;
end $$;
revoke all on function public.my_device(uuid) from public, anon;
grant execute on function public.my_device(uuid) to authenticated;

-- device_live says whose phone it is.
do $$
declare src text;
begin
  src := pg_get_functiondef('public.device_live(text)'::regprocedure);
  src := replace(src, '''device'', jsonb_build_object(''id'', d.id, ''kind'', d.kind, ''name'', d.name)',
                      '''device'', jsonb_build_object(''id'', d.id, ''kind'', d.kind, ''name'', d.name, ''userId'', d.user_id)');
  execute src;
end $$;

-- my_access: the person's rights and the venue's currency, so screens show only what works.
create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'userId', auth.uid(),
    'email', (select email from auth.users where id = auth.uid()),
    'name', (select coalesce(p.full_name, '') from public.profiles p where p.id = auth.uid()),
    'handle', (select p.handle from public.profiles p where p.id = auth.uid()),
    'founder', private.is_platform_admin(),
    'venues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orgId', o.id, 'locationId', l.id, 'slug', l.slug, 'name', l.name, 'roles', m.roles,
        'perms', private.my_rights(o.id), 'currency', o.currency,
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

/* --------------------------------------------------------------- currency */

alter table public.organizations drop constraint if exists organizations_currency_check;
alter table public.organizations add constraint organizations_currency_check check (currency ~ '^[A-Z]{3}$');

-- The owner picks the venue's currency (any ISO 4217 code) while no money is on the books:
-- after the first payment, changing it would rewrite the meaning of every amount.
create or replace function public.hq_set_currency(location uuid, code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  c text := upper(btrim(code));
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.can(l.organization_id, 'settings.money')) then
    raise exception 'only the owner changes the currency';
  end if;
  if c !~ '^[A-Z]{3}$' then raise exception 'unknown currency'; end if;
  if exists (select 1 from public.payments p where p.organization_id = l.organization_id) then
    raise exception 'the venue already has payments in its currency: it cannot change';
  end if;
  update public.organizations set currency = c, updated_at = now() where id = l.organization_id;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'settings', 'Currency set to ' || c);
  return c;
end $$;
revoke all on function public.hq_set_currency(uuid, text) from public, anon;
grant execute on function public.hq_set_currency(uuid, text) to authenticated;
