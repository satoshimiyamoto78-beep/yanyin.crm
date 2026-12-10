-- Shift checklists in the database, with photo proof (ADR-049).
-- Each person's list for a day is one staff_items row (kind 'checklist', id
-- template:person:date). Only the person (or a lead) signs it. A photo goes to the
-- private bucket checklist-photos under <org>/<location>/<date>/; the phone gets a
-- one-time upload URL from the `upload` edge function, and the venue's console reads
-- the photos.

alter table public.staff_items drop constraint if exists staff_items_kind_check;
alter table public.staff_items add constraint staff_items_kind_check
  check (kind in ('chat', 'task', 'clock', 'request', 'news', 'checklist'));

do $$
declare
  def text := pg_get_functiondef('public.staff_put(text, text, jsonb, text, uuid, uuid)'::regprocedure);
begin
  if position($a$'news', 'checklist')$a$ in def) = 0 then
    if position($a$if k not in ('chat', 'task', 'clock', 'request', 'news') then$a$ in def) = 0
       or position($a$    if k = 'clock' and not lead and (doc ->> 'person') is distinct from c.uid::text then$a$ in def) = 0 then
      raise exception 'staff_put changed';
    end if;
    def := replace(def, $a$if k not in ('chat', 'task', 'clock', 'request', 'news') then$a$,
                        $a$if k not in ('chat', 'task', 'clock', 'request', 'news', 'checklist') then$a$);
    def := replace(def, $a$    if k = 'clock' and not lead and (doc ->> 'person') is distinct from c.uid::text then$a$,
      $a$    if k = 'checklist' and not lead and (doc ->> 'personId') is distinct from c.uid::text then
      raise exception 'you sign only your own checklist';
    end if;
    if k = 'clock' and not lead and (doc ->> 'person') is distinct from c.uid::text then$a$);
    execute def;
  end if;

  def := pg_get_functiondef('public.staff_sync(text, uuid, uuid, timestamptz)'::regprocedure);
  if position($a$(s.kind <> 'clock' or$a$ in def) > 0 then
    execute replace(def, $a$(s.kind <> 'clock' or$a$, $a$(s.kind not in ('clock', 'checklist') or$a$);
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checklist-photos', 'checklist-photos', false, 2097152, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- The venue's console reads its own photos.
drop policy if exists "console reads checklist photos" on storage.objects;
create policy "console reads checklist photos" on storage.objects for select to authenticated
using (bucket_id = 'checklist-photos'
  and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
  and (private.is_platform_admin() or private.console_ok(((storage.foldername(name))[1])::uuid)));

-- For the upload edge function only: which venue a device token belongs to.
create or replace function public.upload_slot(device_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d private.venue_devices;
begin
  d := private.device_by_token(device_token);
  if d.id is null then return null; end if;
  perform private.rate_limit('photo:' || d.id, 60, interval '1 hour');
  return jsonb_build_object('org', d.organization_id, 'loc', d.location_id,
    'day', (now() at time zone (select l.timezone from public.locations l where l.id = d.location_id))::date);
end $$;
revoke all on function public.upload_slot(text) from public, anon, authenticated;
grant execute on function public.upload_slot(text) to service_role;
