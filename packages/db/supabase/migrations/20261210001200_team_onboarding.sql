-- Team onboarding (ADR-050): the owner sees how far each person got (account,
-- @ID, phone, notifications, first work), and can give a forgotten password
-- back without email: a one-time reset link for that person only.

alter table private.invites drop constraint if exists invites_kind_check;
alter table private.invites add constraint invites_kind_check check (kind in ('founder', 'venue', 'reset'));
alter table private.invites add column if not exists target uuid references auth.users (id) on delete cascade;
create index if not exists invites_target_idx on private.invites (target);

-- What a code is for. A reset code also names the person, to greet them.
create or replace function public.invite_check(code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'kind', i.kind, 'venue', l.name,
    'name', case when i.kind = 'reset' then
      (select coalesce(nullif(p.full_name, ''), '@' || p.handle) from public.profiles p where p.id = i.target) end)
  from private.invites i left join public.locations l on l.id = i.location_id
  where i.hash = private.invite_hash(code) and i.used_at is null and i.cancelled_at is null and i.expires_at > now()
$$;
revoke all on function public.invite_check(text) from public, anon, authenticated;
grant execute on function public.invite_check(text) to service_role;

-- A reset code only resets; it never joins anyone to a team.
do $$
declare src text := pg_get_functiondef('public.redeem_invite(text)'::regprocedure);
  old text := 'where hash = private.invite_hash(code) and used_at is null and expires_at > now() for update;';
begin
  if position('kind <> ''reset''' in src) > 0 then return; end if;
  if position(old in src) = 0 then raise exception 'redeem_invite body changed'; end if;
  execute replace(src, old, 'where hash = private.invite_hash(code) and used_at is null and cancelled_at is null and kind <> ''reset'' and expires_at > now() for update;');
end $$;

-- The owner or an admin makes a reset link for one person of their team (24 hours).
create or replace function public.hq_password_link(location uuid, person uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare l public.locations; m public.memberships; code text := private.new_code(); r text;
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.can(l.organization_id, 'team.edit')) then raise exception 'you do not have the right to manage the team'; end if;
  select * into m from public.memberships where organization_id = l.organization_id and user_id = person and status = 'active';
  if not found then raise exception 'this person is not on the team'; end if;
  if person = auth.uid() then raise exception 'change your own password in your profile'; end if;
  foreach r in array m.roles loop
    if not (private.is_platform_admin() or private.can_grant(l.organization_id, r)) then
      raise exception 'only the owner can reset this person''s password';
    end if;
  end loop;
  update private.invites set cancelled_at = now() where kind = 'reset' and target = person and used_at is null and cancelled_at is null;
  insert into private.invites (hash, kind, organization_id, location_id, roles, created_by, expires_at, target)
  values (private.invite_hash(code), 'reset', l.organization_id, l.id, '{}', auth.uid(), now() + interval '24 hours', person);
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'team', 'Password reset link made for a team member');
  return code;
end $$;
revoke all on function public.hq_password_link(uuid, uuid) from public, anon;
grant execute on function public.hq_password_link(uuid, uuid) to authenticated;

-- The join function (service role) uses up a reset code and learns whose password to set.
create or replace function public.reset_take(code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i private.invites; e text;
begin
  select * into i from private.invites
  where hash = private.invite_hash(code) and kind = 'reset' and used_at is null and cancelled_at is null and expires_at > now() for update;
  if not found then return null; end if;
  update private.invites set used_at = now(), used_by = i.target where hash = i.hash;
  select email into e from auth.users where id = i.target;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (i.organization_id, i.location_id, i.target, 'team', 'Password changed by a reset link');
  return jsonb_build_object('userId', i.target, 'email', e);
end $$;
revoke all on function public.reset_take(text) from public, anon, authenticated;
grant execute on function public.reset_take(text) to service_role;

-- How far each person got: account, @ID, sign-in, own phone, notifications, first work.
create or replace function public.hq_onboarding(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found or not (private.is_platform_admin() or private.can(l.organization_id, 'team.edit')) then raise exception 'not allowed'; end if;
  return coalesce((
    select jsonb_agg(x order by x ->> 'joinedAt' desc) from (
      select jsonb_build_object(
        'userId', m.user_id,
        'name', coalesce(nullif(p.full_name, ''), '@' || p.handle, split_part(u.email, '@', 1)),
        'handle', p.handle,
        'email', u.email,
        'roles', m.roles,
        'joinedAt', coalesce(m.joined_at, m.created_at),
        'signedInAt', u.last_sign_in_at,
        'phoneAt', (select min(d.created_at) from private.venue_devices d
                    where d.user_id = m.user_id and d.location_id = l.id and d.kind = 'floor' and d.revoked_at is null),
        'seenAt', (select max(greatest(d.last_seen_at, d.pulse_at)) from private.venue_devices d
                   where d.user_id = m.user_id and d.location_id = l.id and d.revoked_at is null),
        'push', exists (select 1 from private.push_subs s where s.user_id = m.user_id and s.location_id = l.id),
        'workedAt', (select max(e.occurred_at) from public.domain_events e
                     where e.organization_id = l.organization_id and e.actor_id = m.user_id
                       and e.occurred_at > now() - interval '30 days'),
        'console', m.roles && array['owner', 'admin', 'manager', 'accountant'],
        'floor', exists (select 1 from private.role_perms rp where rp.role = any (m.roles)
                         and rp.perm in ('orders.take', 'station.screen'))
      ) x
      from public.memberships m
      join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id
      where m.organization_id = l.organization_id and m.status = 'active'
    ) t
  ), '[]'::jsonb);
end $$;
revoke all on function public.hq_onboarding(uuid) from public, anon;
grant execute on function public.hq_onboarding(uuid) to authenticated;
