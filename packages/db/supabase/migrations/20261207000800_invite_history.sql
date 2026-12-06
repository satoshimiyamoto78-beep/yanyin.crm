-- Invitations with a history (founder feedback 2026-12-06): the owner sees every
-- invitation of the last 60 days with what became of it (open, joined by whom,
-- cancelled, expired) and can send one again. The link itself is never stored
-- (only its hash), so "send again" makes a new link with the same roles and
-- name and retires the old one.

alter table private.invites add column if not exists cancelled_at timestamptz;
-- Cancelled before this column existed: the cancel cut the 7 days short.
update private.invites set cancelled_at = expires_at
 where kind = 'venue' and used_at is null and cancelled_at is null
   and expires_at < created_at + interval '7 days' - interval '1 minute';

create or replace function public.hq_invite_cancel(location uuid, invite uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found or not (private.is_platform_admin() or private.can(l.organization_id, 'team.edit')) then raise exception 'not allowed'; end if;
  update private.invites set expires_at = least(expires_at, now()), cancelled_at = now()
   where id = invite and location_id = location and used_at is null and cancelled_at is null;
  return found;
end $$;

create or replace function public.hq_invites(location uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found or not (private.is_platform_admin() or private.can(l.organization_id, 'team.edit')) then raise exception 'not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'roles', i.roles, 'label', i.label, 'createdAt', i.created_at, 'expiresAt', i.expires_at,
      'status', case when i.used_at is not null then 'joined'
                     when i.cancelled_at is not null then 'cancelled'
                     when i.expires_at <= now() then 'expired'
                     else 'open' end,
      'usedAt', i.used_at,
      'usedBy', case when i.used_at is null then null else
        (select coalesce(nullif(p.full_name, ''), '@' || p.handle, split_part(u.email, '@', 1))
           from auth.users u left join public.profiles p on p.id = u.id where u.id = i.used_by) end,
      'usedById', i.used_by,
      'by', (select coalesce(nullif(p.full_name, ''), split_part(u.email, '@', 1))
               from auth.users u left join public.profiles p on p.id = u.id where u.id = i.created_by)
    ) order by i.created_at desc)
    from private.invites i
    where i.location_id = location and i.kind = 'venue' and i.created_at > now() - interval '60 days'
  ), '[]'::jsonb);
end $$;

-- Send again: a new link with the same roles and name; the old one stops working.
create or replace function public.hq_invite_again(location uuid, invite uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  old private.invites;
  code text;
begin
  select * into old from private.invites where id = invite and location_id = location and kind = 'venue';
  if not found then raise exception 'no such invitation'; end if;
  if old.used_at is not null then raise exception 'this invitation was already used'; end if;
  code := public.hq_invite(location, old.roles, old.label);  -- checks the rights and the roles again
  update private.invites set expires_at = least(expires_at, now()), cancelled_at = coalesce(cancelled_at, now())
   where id = invite and used_at is null;
  return code;
end $$;

revoke execute on function public.hq_invite_again(uuid, uuid) from public, anon;
grant execute on function public.hq_invite_again(uuid, uuid) to authenticated;
