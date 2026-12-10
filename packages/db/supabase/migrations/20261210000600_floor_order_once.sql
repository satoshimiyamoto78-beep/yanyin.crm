-- Offline queue for the waiter (ADR-049). A phone that lost the network sends its new
-- dishes again when it is back. The answer to the first try may have been lost on the
-- way, so floor_order remembers each line's key from the phone (device id + local key)
-- and a line sent twice is taken once.

alter table public.order_items add column if not exists client_key text;
create unique index if not exists order_items_client_key on public.order_items (location_id, client_key) where client_key is not null;

do $$
declare
  def text := pg_get_functiondef('public.floor_order(text, integer, jsonb, uuid)'::regprocedure);
  loop_ text := 'for line in select * from jsonb_array_elements(lines) loop';
begin
  if position('client_key' in def) > 0 then return; end if;
  if position(loop_ in def) = 0 or position('source, added_by)' in def) = 0 or position($a$'waiter', who)$a$ in def) = 0 then
    raise exception 'floor_order changed: dedupe not wired';
  end if;
  def := replace(def, loop_, loop_ || $b$
    -- Sent before (the answer was lost): hand back the same dish, do not add it again.
    select i.id into new_id from public.order_items i
    where i.location_id = t.location_id and i.client_key = d.id::text || ':' || (line ->> 'key');
    if found and line ->> 'key' is not null then
      ids := ids || jsonb_build_object('key', line ->> 'key', 'id', new_id);
      continue;
    end if;$b$);
  def := replace(def, 'source, added_by)', 'source, added_by, client_key)');
  def := replace(def, $a$'waiter', who)$a$, $a$'waiter', who, d.id::text || ':' || (line ->> 'key'))$a$);
  execute def;
end $$;
