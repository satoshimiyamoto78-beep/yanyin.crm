-- yanyin.crm · Errors from the working sites (ADR-037): every surface reports what broke
-- in the browser, so support (Claude) can read them, find the cause and fix it.
-- Kept in the private schema; written only through report_error, read by the platform.

create table private.client_errors (
  id bigint generated always as identity primary key,
  surface text not null,
  message text not null,
  stack text,
  url text,
  agent text,
  location_id uuid,
  fingerprint text not null,
  count integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  resolved_at timestamptz,
  note text
);
create unique index client_errors_fp_idx on private.client_errors (fingerprint) where resolved_at is null;
create index client_errors_last_idx on private.client_errors (last_at desc);

-- One row per distinct error; repeats only raise the count. Long texts are cut, so a
-- page cannot flood the table.
create or replace function public.report_error(surface text, message text, stack text default null, url text default null, agent text default null, device_token text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  fp text;
  loc uuid;
  d private.venue_devices;
begin
  if coalesce(btrim(message), '') = '' then return; end if;
  if device_token is not null then
    d := private.device_by_token(device_token);
    loc := d.location_id;
  end if;
  fp := md5(left(surface, 20) || '|' || left(message, 300) || '|' || coalesce(left(split_part(stack, E'\n', 2), 200), ''));
  update private.client_errors set count = count + 1, last_at = now(), url = coalesce(left(report_error.url, 400), client_errors.url)
  where fingerprint = fp and resolved_at is null;
  if found then return; end if;
  if (select count(*) from private.client_errors where first_at > now() - interval '1 hour') > 500 then return; end if;
  insert into private.client_errors (surface, message, stack, url, agent, location_id, fingerprint)
  values (left(surface, 20), left(message, 1000), left(stack, 4000), left(url, 400), left(agent, 300), loc, fp);
end $$;
revoke all on function public.report_error(text, text, text, text, text, text) from public;
grant execute on function public.report_error(text, text, text, text, text, text) to anon, authenticated;
