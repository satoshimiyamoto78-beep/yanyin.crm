-- Schema lint: every foreign key has an index, every public table has RLS forced.
\set ON_ERROR_STOP on
do $$
declare missing text;
begin
  select string_agg(format('%s.%s', c.conrelid::regclass, a.attname), ', ') into missing
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace
    and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and a.attnum = i.indkey[0]);
  if missing is not null then raise exception 'FAIL: foreign keys without an index: %', missing; end if;
  raise notice 'ok  every foreign key has an index';
  select string_agg(relname, ', ') into missing from pg_class
  where relnamespace = 'public'::regnamespace and relkind = 'r' and not (relrowsecurity and relforcerowsecurity);
  if missing is not null then raise exception 'FAIL: tables without forced RLS: %', missing; end if;
  raise notice 'ok  every public table has RLS on and forced';
end $$;
