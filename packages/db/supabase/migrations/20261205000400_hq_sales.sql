/*
 * The venue's sales for Finance and Reports (ADR-035): one compact row per
 * paid order over the last 400 days, with its payments and dishes. The
 * screens build days, months, dishes, people, payment methods and busy
 * hours from these rows, so no figure on a live console is made up.
 */

create or replace function public.hq_sales(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.has_role(l.organization_id, array['owner', 'admin', 'manager'])) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'at', coalesce(o.closed_at, o.opened_at),
      'waiterId', o.waiter_id,
      'guests', o.guests,
      'amount', coalesce((select sum(p.amount) from public.payments p where p.order_id = o.id and p.status = 'confirmed'), 0),
      'tip', coalesce((select sum(p.tip) from public.payments p where p.order_id = o.id and p.status = 'confirmed'), 0),
      'method', (select p.method from public.payments p where p.order_id = o.id and p.status = 'confirmed' order by p.amount desc limit 1),
      'items', coalesce((select jsonb_agg(jsonb_build_array(i.item_id, i.qty, i.unit_price))
                         from public.order_items i where i.order_id = o.id and i.voided_at is null), '[]'::jsonb)
    ) order by o.closed_at)
    from public.orders o
    where o.location_id = l.id and o.status = 'paid' and coalesce(o.closed_at, o.opened_at) > now() - interval '400 days'
  ), '[]'::jsonb);
end $$;

revoke all on function public.hq_sales(uuid) from public, anon;
grant execute on function public.hq_sales(uuid) to authenticated;
