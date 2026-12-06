/*
 * The owner's money from the venue's real records (ADR-040, task #78).
 * hq_finance gives what Finance and Reports cannot count from the bills alone:
 * - cost of products by month: every sale write-off at the stock item's price,
 *   kitchen and bar apart (stock category "Drinks" is the bar);
 * - quest bonuses paid by month (staff_ledger);
 * - discounts and cancelled dishes of the last 90 days, with who and why;
 * - alerts of the last 3 days: stock that ran out or went low (and the
 *   dishes it stopped), and bills where the phone's sum differed from the
 *   database's.
 * Owner and founder only (finance.view), like the rest of the books.
 */
create or replace function public.hq_finance(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.my_rights(l.organization_id) && array['finance.view']) then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'months', coalesce((
      select jsonb_agg(jsonb_build_object('month', x.month, 'food', round(x.food)::bigint, 'drinks', round(x.drinks)::bigint,
                                          'bonus', x.bonus::bigint) order by x.month)
      from (
        select u.month, sum(u.food) as food, sum(u.drinks) as drinks, sum(u.bonus) as bonus from (
          select to_char(m.at at time zone l.timezone, 'YYYY-MM') as month,
                 case when coalesce(s.cat, '') <> 'Drinks' then -m.qty * coalesce(s.cost, 0) else 0 end as food,
                 case when s.cat = 'Drinks' then -m.qty * coalesce(s.cost, 0) else 0 end as drinks,
                 0::numeric as bonus
          from public.stock_moves m join public.stock_items s on s.id = m.item_id
          where m.location_id = l.id and m.kind = 'sale' and m.at > now() - interval '13 months'
          union all
          select to_char(sl.at at time zone l.timezone, 'YYYY-MM'), 0, 0, coalesce(sl.bonus, 0)
          from public.staff_ledger sl
          where sl.location_id = l.id and sl.at > now() - interval '13 months'
        ) u group by u.month
      ) x
    ), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(r.j order by r.at desc) from (
        -- Discounts on paid bills: what the guest did not pay for the dishes.
        select o.closed_at as at, jsonb_build_object(
          'at', o.closed_at, 'bill', o.no, 'who', coalesce((o.discount ->> 'by'), o.waiter_id::text),
          'reason', coalesce(o.discount ->> 'name', 'Discount'), 'kind', 'discount',
          'amount', ((private.order_due(o.id, o.discount) ->> 'discount')::bigint)) as j
        from public.orders o
        where o.location_id = l.id and o.status = 'paid' and o.discount is not null
          and o.closed_at > now() - interval '90 days'
        union all
        -- Cancelled dishes: never charged, kept with the reason.
        select i.voided_at, jsonb_build_object(
          'at', i.voided_at, 'bill', o.no, 'who', coalesce(i.voided_by::text, ''),
          'reason', coalesce(i.name ->> 'en', '') || ' · ' || coalesce(i.voided_reason, ''), 'kind', 'void',
          'amount', i.unit_price * i.qty)
        from public.order_items i join public.orders o on o.id = i.order_id
        where i.location_id = l.id and i.voided_at is not null and i.voided_at > now() - interval '90 days'
        order by 1 desc limit 300
      ) r
    ), '[]'::jsonb),
    'alerts', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.type, 'at', e.occurred_at, 'data', e.payload) order by e.occurred_at desc)
      from (select * from public.domain_events e
            where e.location_id = l.id and e.type in ('stock.out', 'stock.low', 'payment.mismatch')
              and e.occurred_at > now() - interval '3 days'
            order by e.occurred_at desc limit 50) e
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.hq_finance(uuid) from public, anon;
grant execute on function public.hq_finance(uuid) to authenticated;
