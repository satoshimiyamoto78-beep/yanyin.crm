-- VietQR: the venue's bank details live in locations.settings.bank = {bin, account, name}.
-- The guest menu exposes them so the guest's phone builds the payment QR itself.

create or replace function public.hq_venue_bank(location uuid, bank jsonb default null, clear boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.locations; b jsonb;
begin
  select * into l from public.locations where id = location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.can(l.organization_id, 'settings.edit')) then raise exception 'not allowed'; end if;
  if clear then
    update public.locations set settings = coalesce(settings, '{}'::jsonb) - 'bank' where id = l.id;
  elsif bank is not null then
    if coalesce(bank ->> 'bin', '') !~ '^\d{6}$' then raise exception 'bank code must be 6 digits'; end if;
    if coalesce(bank ->> 'account', '') !~ '^[0-9A-Za-z]{4,19}$' then raise exception 'account must be 4-19 letters or digits'; end if;
    b := jsonb_build_object('bin', bank ->> 'bin', 'account', bank ->> 'account',
      'name', left(upper(coalesce(bank ->> 'name', '')), 50));
    update public.locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{bank}', b) where id = l.id;
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (l.organization_id, l.id, 'venue.bank_set', auth.uid(), 'location', l.id, jsonb_build_object('bin', b ->> 'bin'));
  end if;
  return (select settings -> 'bank' from public.locations where id = l.id);
end $$;
revoke all on function public.hq_venue_bank(uuid, jsonb, boolean) from public, anon;
grant execute on function public.hq_venue_bank(uuid, jsonb, boolean) to authenticated;

do $$
declare src text := pg_get_functiondef('public.guest_menu(text)'::regprocedure);
begin
  if position('''bank''' in src) > 0 then return; end if;
  if (length(src) - length(replace(src, '''hours'', l.hours', ''))) / length('''hours'', l.hours') <> 1 then
    raise exception 'guest_menu body changed: venue block not found once';
  end if;
  execute replace(src, '''hours'', l.hours', '''hours'', l.hours, ''bank'', l.settings -> ''bank''');
end $$;

-- The waiter's phone shows the same QR at the table.
do $$
declare src text := pg_get_functiondef('public.device_live(text, timestamptz)'::regprocedure);
  old text := '''slug'', l.slug, ''currency'', cur)';
begin
  if position('''bank''' in src) > 0 then return; end if;
  if position(old in src) = 0 then raise exception 'device_live body changed: venue block not found'; end if;
  execute replace(src, old, '''slug'', l.slug, ''currency'', cur, ''bank'', l.settings -> ''bank'')');
end $$;
