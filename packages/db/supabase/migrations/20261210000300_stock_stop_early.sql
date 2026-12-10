-- Stock stops a dish before it runs out (ADR-049): when what is left cannot make
-- one more portion. A delivery brings the dish back once every ingredient covers a portion.

create or replace function private.stock_take(p_item uuid, p_qty numeric, p_kind text, p_order uuid, p_note text, p_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.stock_items;
  b record;
  left_ numeric := p_qty;
  take numeric;
  before_ numeric;
  after_ numeric;
  dishes text;
begin
  select * into s from public.stock_items where id = p_item;
  if not found or p_qty <= 0 then return; end if;
  select coalesce(sum(qty), 0) into before_ from public.stock_moves where item_id = s.id;
  insert into public.stock_moves (organization_id, location_id, item_id, kind, qty, order_id, note, by)
  values (s.organization_id, s.location_id, s.id, p_kind, -p_qty, p_order, p_note, p_by);
  for b in select id, qty_left from public.stock_batches
           where item_id = s.id and qty_left > 0 order by expires_on nulls last, received_at for update loop
    exit when left_ <= 0;
    take := least(b.qty_left, left_);
    update public.stock_batches set qty_left = qty_left - take where id = b.id;
    left_ := left_ - take;
  end loop;
  -- More went out than came in: the shortfall stays as negative stock, and the next delivery covers it first.
  after_ := before_ - p_qty;

  -- A dish stops as soon as what is left cannot make one more portion of it,
  -- so stock no longer slides below zero before the stop-list catches up.
  with stopped as (
    insert into public.stop_list (organization_id, location_id, item_id, by, reason)
    select distinct s.organization_id, s.location_id, tl.item_id, null::uuid, 'stock'
    from public.tech_lines tl join public.menu_items mi on mi.id = tl.item_id
    where tl.stock_item_id = s.id and mi.location_id = s.location_id and mi.archived_at is null
      and after_ < tl.qty and before_ >= tl.qty
    on conflict do nothing
    returning item_id)
  select string_agg(mi.name ->> 'en', ', ') into dishes
  from stopped join public.menu_items mi on mi.id = stopped.item_id;

  if dishes is not null or (after_ <= 0 and before_ > 0) then
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (s.organization_id, s.location_id, 'stock.out', p_by, 'stock_item', s.id,
            jsonb_build_object('name', s.name, 'unit', s.unit, 'qty', after_, 'stopped', coalesce(dishes, '')));
    insert into public.audit_log (organization_id, location_id, actor_id, area, text)
    values (s.organization_id, s.location_id, p_by, 'stock',
            format(case when after_ <= 0 then '%s ran out (%s %s)%s' else '%s is nearly out (%s %s left)%s' end, s.name, round(after_, 2), s.unit,
                   case when dishes is null then '' else '; stopped: ' || dishes end));
  elsif coalesce(s.min_qty, 0) > 0 and after_ < s.min_qty and before_ >= s.min_qty then
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (s.organization_id, s.location_id, 'stock.low', p_by, 'stock_item', s.id,
            jsonb_build_object('name', s.name, 'unit', s.unit, 'qty', after_, 'min', s.min_qty));
  end if;
end $$;

do $$
declare
  def text := pg_get_functiondef('public.hq_stock_receive(uuid, jsonb, text)'::regprocedure);
  old text := 'where m.item_id = tl.stock_item_id) <= 0);';
begin
  if position(old in def) = 0 then raise exception 'hq_stock_receive changed'; end if;
  execute replace(def, old, 'where m.item_id = tl.stock_item_id) < tl.qty);');
end $$;
