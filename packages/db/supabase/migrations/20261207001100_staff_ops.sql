-- Staff work in the database (ADR-046). Until now the team chat, tasks, the
-- clock at the door, requests (advance, time off, swaps) and the news feed
-- lived on each device or in one shared hq document, so the waiter's phone
-- never saw what the admin wrote and two people writing at once lost a change.
--
-- Now every message, task, clock mark, request and post is its own row in
-- public.staff_items, written only through staff_put, which checks who may
-- write what and sends notifications to the right people. Phones (by device
-- token) and the hq console (by sign-in) read with staff_sync.

create table if not exists public.staff_items (
  location_id uuid not null references public.locations (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('chat', 'task', 'clock', 'request', 'news')),
  id text not null check (length(id) between 1 and 80),
  author_id uuid not null,
  -- Who may see it besides the venue's leads; null means the whole team.
  audience uuid[],
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (location_id, kind, id)
);
create index if not exists staff_items_feed on public.staff_items (location_id, updated_at);
alter table public.staff_items enable row level security;
-- No direct access: the server commands below are the only door.
revoke all on public.staff_items from anon, authenticated;

create table if not exists public.staff_notifications (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  user_id uuid not null,
  kind text not null,
  actor_id uuid,
  ref_kind text,
  ref_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists staff_notifications_user on public.staff_notifications (user_id, location_id, created_at desc);
create unique index if not exists staff_notifications_once
  on public.staff_notifications (user_id, kind, ref_kind, ref_id) where kind = 'doc_due';
alter table public.staff_notifications enable row level security;
revoke all on public.staff_notifications from anon, authenticated;

-- Who is calling: a paired phone (its person, or the one picked on a shared phone)
-- or a signed-in member of the venue.
create or replace function private.staff_caller(p_token text, p_waiter uuid, p_location uuid,
  out org uuid, out loc uuid, out uid uuid)
language plpgsql stable security definer set search_path = '' as $$
declare
  d private.venue_devices;
  l public.locations;
begin
  if p_token is not null then
    d := private.device_by_token(p_token);
    if d.id is null then raise exception 'this device is not paired'; end if;
    org := d.organization_id;
    loc := d.location_id;
    uid := private.device_person(d, p_waiter);
    if uid is null then raise exception 'pick who you are first'; end if;
    return;
  end if;
  uid := auth.uid();
  if uid is null then raise exception 'sign in first'; end if;
  select * into l from public.locations where id = p_location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not exists (select 1 from public.memberships m
      where m.user_id = uid and m.organization_id = l.organization_id and m.status = 'active') then
    raise exception 'you are not on this team';
  end if;
  org := l.organization_id;
  loc := l.id;
end $$;

-- The venue's leads: the owner and everyone whose role may edit the team.
create or replace function private.staff_leads(p_org uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct m.user_id), '{}') from public.memberships m
  where m.organization_id = p_org and m.status = 'active'
    and ('owner' = any (m.roles) or exists (select 1 from unnest(m.roles) r
      where 'team.edit' = any (private.role_rights(p_org, r))))
$$;

create or replace function private.staff_team(p_org uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct m.user_id), '{}') from public.memberships m
  where m.organization_id = p_org and m.status = 'active'
$$;

-- People named in a text: @handle of an active member, @all for everyone.
create or replace function private.staff_mentions(p_org uuid, p_text text)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select case
    when p_text ~* '(^|[^a-z0-9_])@all([^a-z0-9_]|$)' then private.staff_team(p_org)
    else coalesce((select array_agg(distinct m.user_id) from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.organization_id = p_org and m.status = 'active' and p.handle is not null
        and lower(p.handle) in (select lower(x[1]) from regexp_matches(coalesce(p_text, ''), '@([A-Za-z0-9_.]+)', 'g') x)), '{}')
  end
$$;

create or replace function private.staff_notify(p_org uuid, p_loc uuid, p_users uuid[], p_actor uuid,
  p_kind text, p_ref_kind text, p_ref_id text, p_meta jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.staff_notifications (organization_id, location_id, user_id, kind, actor_id, ref_kind, ref_id, meta)
  select p_org, p_loc, u, p_kind, p_actor, p_ref_kind, p_ref_id, coalesce(p_meta, '{}'::jsonb)
  from (select distinct unnest(p_users) u) x
  where u is not null and u is distinct from p_actor
$$;

-- Everything new for the caller since `since`: the items they may see and their notifications.
create or replace function public.staff_sync(device_token text default null, waiter uuid default null,
  location uuid default null, since timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c record;
  lead boolean;
  floor_ts timestamptz := coalesce(since, now() - interval '14 days');
begin
  select * into c from private.staff_caller(device_token, waiter, location);
  lead := c.uid = any (private.staff_leads(c.org));
  return jsonb_build_object(
    'now', now(),
    'me', c.uid,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', s.kind, 'id', s.id, 'author', s.author_id, 'data', s.data,
        'created', s.created_at, 'updated', s.updated_at, 'deleted', s.deleted_at is not null)
        order by s.created_at)
      from (select * from public.staff_items s
        where s.location_id = c.loc and s.updated_at > floor_ts
          and (s.kind <> 'clock' or s.created_at > now() - interval '36 hours' or since is not null)
          and (s.author_id = c.uid or c.uid = any (coalesce(s.audience, '{}'))
            or (s.audience is null and s.kind <> 'request')
            or (lead and s.kind = 'request'))
        order by s.updated_at desc limit 1500) s), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', n.id, 'kind', n.kind, 'actor', n.actor_id, 'refKind', n.ref_kind, 'refId', n.ref_id,
        'meta', n.meta, 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc)
      from (select * from public.staff_notifications n
        where n.user_id = c.uid and n.location_id = c.loc and n.created_at > now() - interval '14 days'
        order by n.created_at desc limit 100) n), '[]'::jsonb)
  );
end $$;

-- One message, task, clock mark, request or post: create, change or (doc = null) take back.
create or replace function public.staff_put(kind text, item_id text, doc jsonb,
  device_token text default null, waiter uuid default null, location uuid default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  c record;
  old public.staff_items;
  lead boolean;
  aud uuid[];
  who uuid[];
  dm text[];
  t timestamptz := now();
  k text := staff_put.kind;
begin
  select * into c from private.staff_caller(device_token, waiter, location);
  if k not in ('chat', 'task', 'clock', 'request', 'news') then raise exception 'unknown kind %', k; end if;
  if doc is not null and (jsonb_typeof(doc) <> 'object' or length(doc::text) > 20000) then
    raise exception 'this item is too large';
  end if;
  lead := c.uid = any (private.staff_leads(c.org));
  select * into old from public.staff_items s where s.location_id = c.loc and s.kind = k and s.id = item_id;

  -- Who may change an item that is already there.
  if found then
    if doc is null then
      if old.author_id <> c.uid and not lead then raise exception 'only the author or a lead can take this back'; end if;
      update public.staff_items s set deleted_at = t, updated_at = t
       where s.location_id = c.loc and s.kind = k and s.id = item_id;
      return t;
    end if;
    if old.author_id <> c.uid and not lead then
      if k = 'chat' and (doc - 're') = (old.data - 're') then null;          -- a reaction
      elsif k = 'news' and (doc - 'read') = (old.data - 'read') then null;   -- marking read
      elsif k = 'task' and c.uid::text = old.data ->> 'to' and (doc - 'done') = (old.data - 'done') then null; -- done by the assignee
      else raise exception 'you cannot change this'; end if;
    end if;
    if k = 'request' and not lead and (doc ->> 'status') is distinct from (old.data ->> 'status') then
      raise exception 'only a lead can approve or decline';
    end if;
    aud := old.audience;
  else
    if doc is null then return t; end if;
    if k = 'clock' and not lead and (doc ->> 'person') is distinct from c.uid::text then
      raise exception 'you can clock only yourself';
    end if;
    if k = 'request' then
      if (doc ->> 'person') is distinct from c.uid::text and not lead then raise exception 'a request is made for yourself'; end if;
      doc := doc || jsonb_build_object('status', 'new');
    end if;
    if k = 'chat' and (doc ->> 'to') like 'dm:%' then
      dm := string_to_array(substr(doc ->> 'to', 4), '|');
      if not (c.uid::text = any (dm)) then raise exception 'a direct message must include you'; end if;
      aud := (select array_agg(x::uuid) from unnest(dm) x where x ~ '^[0-9a-f-]{36}$');
    end if;
    if k = 'request' then aud := array[c.uid]; end if;
  end if;

  insert into public.staff_items as s (location_id, organization_id, kind, id, author_id, audience, data, created_at, updated_at)
  values (c.loc, c.org, k, item_id, c.uid, aud, doc, t, t)
  on conflict on constraint staff_items_pkey do update set data = excluded.data, updated_at = t, deleted_at = null;

  -- Notifications, only to the people this is for.
  if k = 'chat' and old.id is null then
    who := case when aud is not null then aud else private.staff_mentions(c.org, doc ->> 'text') end;
    perform private.staff_notify(c.org, c.loc, who, c.uid, case when aud is not null then 'dm' else 'mention' end,
      'chat', item_id, jsonb_build_object('text', left(doc ->> 'text', 160), 'to', doc ->> 'to'));
  elsif k = 'task' and old.id is null and (doc ->> 'to') ~ '^[0-9a-f-]{36}$' then
    perform private.staff_notify(c.org, c.loc, array[(doc ->> 'to')::uuid], c.uid, 'task', 'task', item_id,
      jsonb_build_object('text', left(doc ->> 'title', 160), 'due', doc ->> 'due'));
  elsif k = 'task' and old.id is not null and old.data -> 'done' is null and doc -> 'done' is not null then
    perform private.staff_notify(c.org, c.loc, array[old.author_id], c.uid, 'task_done', 'task', item_id,
      jsonb_build_object('text', left(doc ->> 'title', 160)));
  elsif k = 'request' and old.id is null then
    perform private.staff_notify(c.org, c.loc, private.staff_leads(c.org), c.uid, 'request', 'request', item_id,
      jsonb_build_object('kind', doc ->> 'kind', 'amount', doc -> 'amount', 'when', doc ->> 'when'));
  elsif k = 'request' and old.id is not null and (doc ->> 'status') is distinct from (old.data ->> 'status') then
    perform private.staff_notify(c.org, c.loc, array[old.author_id], c.uid,
      case when doc ->> 'status' = 'ok' then 'request_ok' else 'request_no' end, 'request', item_id,
      jsonb_build_object('kind', doc ->> 'kind', 'amount', doc -> 'amount', 'when', doc ->> 'when'));
  elsif k = 'news' and old.id is null then
    who := case when jsonb_typeof(doc -> 'to') = 'array' and jsonb_array_length(doc -> 'to') > 0
      then (select array_agg(x::uuid) from jsonb_array_elements_text(doc -> 'to') x where x ~ '^[0-9a-f-]{36}$')
      else private.staff_team(c.org) end;
    perform private.staff_notify(c.org, c.loc, who, c.uid, 'news', 'news', item_id,
      jsonb_build_object('text', left(doc ->> 'text', 160)));
  end if;
  return t;
end $$;

create or replace function public.staff_note_read(ids bigint[], device_token text default null,
  waiter uuid default null, location uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c record;
  n integer;
begin
  select * into c from private.staff_caller(device_token, waiter, location);
  update public.staff_notifications set read_at = now()
   where user_id = c.uid and read_at is null and (ids is null or id = any (ids));
  get diagnostics n = row_count;
  return n;
end $$;

-- Documents that run out: once, 14 days ahead, the leads hear about each one (hq keeps them in the 'hr' document).
create or replace function private.staff_doc_due()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select d.organization_id org, l.id loc, p.key person, doc ->> 'kind' kind, doc ->> 'expires' expires
    from public.venue_docs d
    join public.locations l on l.organization_id = d.organization_id and l.archived_at is null
    cross join lateral jsonb_each(case when jsonb_typeof(d.data) = 'object' then d.data else '{}'::jsonb end) p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.value -> 'docs') = 'array' then p.value -> 'docs' else '[]'::jsonb end) doc
    where d.key = 'hr' and (doc ->> 'expires') ~ '^\d{4}-\d{2}-\d{2}$'
      and (doc ->> 'expires')::date between current_date and current_date + 14
  loop
    insert into public.staff_notifications (organization_id, location_id, user_id, kind, ref_kind, ref_id, meta)
    select r.org, r.loc, u, 'doc_due', 'doc', r.person || ':' || r.kind || ':' || r.expires,
      jsonb_build_object('person', r.person, 'kind', r.kind, 'expires', r.expires)
    from unnest(private.staff_leads(r.org) || case when r.person ~ '^[0-9a-f-]{36}$' then array[r.person::uuid] else '{}' end) u
    on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function private.staff_caller(text, uuid, uuid), private.staff_leads(uuid), private.staff_team(uuid),
  private.staff_mentions(uuid, text), private.staff_notify(uuid, uuid, uuid[], uuid, text, text, text, jsonb),
  private.staff_doc_due() from public, anon, authenticated;
revoke all on function public.staff_sync(text, uuid, uuid, timestamptz), public.staff_put(text, text, jsonb, text, uuid, uuid),
  public.staff_note_read(bigint[], text, uuid, uuid) from public;
grant execute on function public.staff_sync(text, uuid, uuid, timestamptz), public.staff_put(text, text, jsonb, text, uuid, uuid),
  public.staff_note_read(bigint[], text, uuid, uuid) to anon, authenticated;

-- Every morning at 08:05 UTC the document deadlines are checked.
create extension if not exists pg_cron;
select cron.schedule('staff-doc-due', '5 8 * * *', 'select private.staff_doc_due()');
