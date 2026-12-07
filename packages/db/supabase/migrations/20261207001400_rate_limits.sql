-- Rate limits on the doors that need no sign-in (pre-launch, ADR-048).
-- A table's QR is printed on the table, so anyone with a photo of it can send orders:
-- a table takes at most 12 orders in 10 minutes. Staff writes (chat, tasks, requests)
-- take at most 60 a minute per person, so a stuck phone or a script cannot flood the venue.
-- report_error already folds repeats and stops at 500 new errors an hour.

create table if not exists private.rate_hits (
  key text not null,
  bucket timestamptz not null,
  hits integer not null default 1,
  primary key (key, bucket)
);
alter table private.rate_hits enable row level security;
alter table private.rate_hits force row level security;
revoke all on private.rate_hits from public, anon, authenticated;

-- Count one hit for `key` in the current window; refuse past `max_hits`.
create or replace function private.rate_limit(p_key text, max_hits integer, win interval)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b timestamptz := to_timestamp(floor(extract(epoch from now()) / extract(epoch from win)) * extract(epoch from win));
  n integer;
begin
  insert into private.rate_hits as r (key, bucket) values (p_key, b)
  on conflict (key, bucket) do update set hits = r.hits + 1
  returning hits into n;
  if n > max_hits then
    raise exception 'too many requests, try again in a minute' using errcode = '54000';
  end if;
end $$;
revoke all on function private.rate_limit(text, integer, interval) from public, anon, authenticated;

-- Old windows are dropped every night.
create or replace function private.rate_hits_purge()
returns void language sql security definer set search_path = '' as $$
  delete from private.rate_hits where bucket < now() - interval '1 day'
$$;
create extension if not exists pg_cron;
select cron.schedule('rate-hits-purge', '23 4 * * *', 'select private.rate_hits_purge()');

-- Wire the limits into the two functions (their bodies stay as they are).
do $$
declare
  def text;
  anchor text;
begin
  def := pg_get_functiondef('public.guest_place_order(text, jsonb)'::regprocedure);
  anchor := $a$if not found then raise exception 'this QR does not take orders'; end if;$a$;
  if position(anchor in def) = 0 then raise exception 'guest_place_order changed: limit not wired'; end if;
  if position('private.rate_limit' in def) = 0 then
    execute replace(def, anchor, anchor || E'\n  perform private.rate_limit(''qr:'' || t.id, 12, interval ''10 minutes'');');
  end if;

  def := pg_get_functiondef('public.staff_put(text, text, jsonb, text, uuid, uuid)'::regprocedure);
  anchor := 'select * into c from private.staff_caller(device_token, waiter, location);';
  if position(anchor in def) = 0 then raise exception 'staff_put changed: limit not wired'; end if;
  if position('private.rate_limit' in def) = 0 then
    execute replace(def, anchor, anchor || E'\n  perform private.rate_limit(''staff:'' || c.uid, 60, interval ''1 minute'');');
  end if;
end $$;
