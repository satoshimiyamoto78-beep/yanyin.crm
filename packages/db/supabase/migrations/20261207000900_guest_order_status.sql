-- The guest's order progress comes from the kitchen, not from a timer
-- (founder feedback 2026-12-06). A guest who ordered from a table QR asks for
-- the state of what they ordered since `since`: the dishes, each with the
-- kitchen's state, and one stage for the whole order:
--   1 accepted  the order is in the system, the kitchen has it
--   2 cooking   a station started at least one dish
--   3 ready     every dish is ready or served
-- A cancelled dish shows as cancelled and does not hold the order back.
-- Only the table's QR token opens it, and only the open order of that table.

create or replace function public.guest_order_status(table_token text, since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  t public.dining_tables;
  o public.orders;
  items jsonb;
  total int;
  done int;
  started int;
  ready_at timestamptz;
begin
  select * into t from public.dining_tables where qr_token = table_token and archived_at is null;
  if not found then raise exception 'this QR does not take orders'; end if;
  select * into o from public.orders where table_id = t.id and status in ('open', 'bill', 'closed')
   order by created_at desc limit 1;
  if not found then return null; end if;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'qty', i.qty, 'state', i.state,
      'cancelled', i.voided_at is not null, 'reason', i.voided_reason,
      'at', i.updated_at
    ) order by i.created_at), '[]'::jsonb),
    count(*) filter (where i.voided_at is null),
    count(*) filter (where i.voided_at is null and i.state in ('ready', 'served')),
    count(*) filter (where i.voided_at is null and i.state in ('cooking', 'ready', 'served')),
    max(i.created_at + make_interval(mins => coalesce(m.cook_minutes, 12))) filter (where i.voided_at is null)
  into items, total, done, started, ready_at
  from public.order_items i
  left join public.menu_items m on m.id = i.item_id
  where i.order_id = o.id and i.source = 'guest' and i.created_at >= since - interval '10 seconds';

  return jsonb_build_object(
    'orderId', o.id,
    'stage', case when total = 0 then 1 when done = total then 3 when started > 0 then 2 else 1 end,
    'total', total, 'done', done, 'started', started,
    'readyAt', ready_at,
    'items', items
  );
end $$;

revoke execute on function public.guest_order_status(text, timestamptz) from public;
grant execute on function public.guest_order_status(text, timestamptz) to anon, authenticated;
