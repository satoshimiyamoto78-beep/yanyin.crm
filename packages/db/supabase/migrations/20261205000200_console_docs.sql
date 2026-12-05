/*
 * Console documents (ADR-035). Every hq and core section that is not yet its
 * own relational table (settings, stock, books, HR, quests, checklists,
 * schedule, tasks, team chat...) keeps its state as one JSON document per
 * venue and key. The live consoles read them on start and on focus, and save
 * each change with doc_save. Founder-level state (plans, features, Yan,
 * announcements...) lives in platform_docs, readable and writable only by
 * the founder.
 */

create table public.venue_docs (
  location_id uuid not null references public.locations (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9:._-]{1,80}$'),
  data jsonb not null,
  version integer not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (location_id, key)
);
create index venue_docs_org_idx on public.venue_docs (organization_id);
alter table public.venue_docs enable row level security;
create policy venue_docs_read on public.venue_docs for select to authenticated
  using (organization_id in (select private.user_org_ids()) or (select private.is_platform_admin()));
revoke insert, update, delete on public.venue_docs from anon, authenticated;

create table public.platform_docs (
  key text primary key check (key ~ '^[a-z0-9:._-]{1,80}$'),
  data jsonb not null,
  version integer not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.platform_docs enable row level security;
create policy platform_docs_read on public.platform_docs for select to authenticated
  using ((select private.is_platform_admin()));
revoke insert, update, delete on public.platform_docs from anon, authenticated;

/* Keys only the owner (and the founder) may change: money and people's files. */
create or replace function private.owner_doc(k text)
returns boolean language sql immutable set search_path = '' as $$
  select k in ('moves', 'expenses', 'expenses-v2', 'budget', 'closed-months', 'paid', 'hr', 'money-rules')
$$;

create or replace function public.doc_list(location uuid)
returns table (key text, data jsonb, version integer, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select d.key, d.data, d.version, d.updated_at from public.venue_docs d where d.location_id = location
$$;

create or replace function public.doc_save(location uuid, doc_key text, doc jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  v integer;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if doc_key !~ '^[a-z0-9:._-]{1,80}$' then raise exception 'bad key'; end if;
  if pg_column_size(doc) > 900000 then raise exception 'the document is too big'; end if;
  if not private.is_platform_admin() then
    if private.owner_doc(doc_key) then
      if not private.has_role(l.organization_id, array['owner']) then raise exception 'owner only'; end if;
    elsif not private.has_role(l.organization_id, array['owner', 'admin', 'manager']) then
      raise exception 'not allowed';
    end if;
  end if;
  insert into public.venue_docs (location_id, organization_id, key, data, version, updated_by)
  values (l.id, l.organization_id, doc_key, doc, 1, auth.uid())
  on conflict (location_id, key) do update
    set data = excluded.data, version = public.venue_docs.version + 1, updated_by = auth.uid(), updated_at = now()
  returning version into v;
  insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, payload)
  values (l.organization_id, l.id, 'doc.saved', auth.uid(), 'venue_doc', jsonb_build_object('key', doc_key, 'version', v));
  return v;
end $$;

create or replace function public.platform_doc_list()
returns table (key text, data jsonb, version integer, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select d.key, d.data, d.version, d.updated_at from public.platform_docs d
$$;

create or replace function public.platform_doc_save(doc_key text, doc jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  if not private.is_platform_admin() then raise exception 'founder only'; end if;
  if doc_key !~ '^[a-z0-9:._-]{1,80}$' then raise exception 'bad key'; end if;
  if pg_column_size(doc) > 900000 then raise exception 'the document is too big'; end if;
  insert into public.platform_docs (key, data, version, updated_by) values (doc_key, doc, 1, auth.uid())
  on conflict (key) do update
    set data = excluded.data, version = public.platform_docs.version + 1, updated_by = auth.uid(), updated_at = now()
  returning version into v;
  return v;
end $$;

revoke execute on function public.doc_save(uuid, text, jsonb), public.platform_doc_save(text, jsonb) from public, anon;
grant execute on function public.doc_save(uuid, text, jsonb), public.platform_doc_save(text, jsonb) to authenticated;
revoke execute on function public.doc_list(uuid), public.platform_doc_list() from public, anon;
grant execute on function public.doc_list(uuid), public.platform_doc_list() to authenticated;
grant select on public.venue_docs, public.platform_docs to authenticated;
