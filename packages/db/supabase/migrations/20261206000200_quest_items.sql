-- Quests: a goal of "any dish sold" (metric 'items'), counted from the paid bill
-- like the others (ADR-036).

alter table public.quests drop constraint if exists quests_metric_check;
alter table public.quests add constraint quests_metric_check
  check (metric in ('dish', 'category', 'items', 'bills', 'revenue', 'guests'));

create or replace function private.on_order_paid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  line record;
  q public.quests;
  delta numeric;
  per date;
  team numeric;
  mine numeric;
  nil uuid := '00000000-0000-0000-0000-000000000000';
  what text;
begin
  if new.status <> 'paid' or old.status = 'paid' then return new; end if;
  select * into l from public.locations where id = new.location_id;

  -- 1. Stock: each sold dish takes its card off the shelf.
  for line in
    select tl.stock_item_id, sum(tl.qty * i.qty) as qty
    from public.order_items i join public.tech_lines tl on tl.item_id = i.item_id
    where i.order_id = new.id and i.voided_at is null
    group by tl.stock_item_id
  loop
    perform private.stock_take(line.stock_item_id, line.qty, 'sale', new.id, 'bill #' || new.no, null);
  end loop;

  -- 2. Quests that run now at this venue.
  for q in select * from public.quests
           where location_id = new.location_id and status = 'active'
             and starts_at <= now() and (ends_at is null or ends_at > now())
  loop
    what := null;
    if q.metric = 'dish' then
      select coalesce(sum(qty), 0), string_agg(coalesce(name ->> 'en', name ->> 'ru', '') || ' ×' || qty, ', ')
        into delta, what
      from public.order_items where order_id = new.id and voided_at is null and item_id = q.menu_item_id;
    elsif q.metric = 'category' then
      select coalesce(sum(i.qty), 0), string_agg(coalesce(i.name ->> 'en', i.name ->> 'ru', '') || ' ×' || i.qty, ', ')
        into delta, what
      from public.order_items i join public.menu_items m on m.id = i.item_id
      where i.order_id = new.id and i.voided_at is null and m.category_id = q.category_id;
    elsif q.metric = 'items' then
      select coalesce(sum(qty), 0) into delta
      from public.order_items where order_id = new.id and voided_at is null;
    elsif q.metric = 'bills' then
      delta := 1;
    elsif q.metric = 'guests' then
      delta := coalesce(new.guests, 0);
    else
      select coalesce(sum(amount), 0) into delta from public.payments where order_id = new.id and status = 'confirmed';
    end if;
    continue when coalesce(delta, 0) <= 0;

    per := case q.repeat
      when 'day' then (now() at time zone l.timezone)::date
      when 'week' then date_trunc('week', now() at time zone l.timezone)::date
      else (q.starts_at at time zone l.timezone)::date end;

    insert into public.quest_progress (quest_id, period, user_id, value) values (q.id, per, nil, delta)
    on conflict (quest_id, period, user_id) do update set value = public.quest_progress.value + excluded.value
    returning value into team;
    mine := null;
    if new.waiter_id is not null then
      insert into public.quest_progress (quest_id, period, user_id, value) values (q.id, per, new.waiter_id, delta)
      on conflict (quest_id, period, user_id) do update set value = public.quest_progress.value + excluded.value
      returning value into mine;
    end if;
    insert into public.quest_feed (quest_id, user_id, order_id, delta, text)
    values (q.id, new.waiter_id, new.id, delta, coalesce(what, 'bill #' || new.no));
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (new.organization_id, new.location_id, 'quest.progress', new.waiter_id, 'quest', q.id,
            jsonb_build_object('delta', delta, 'team', team, 'mine', mine, 'order', new.id));

    -- Reached: the team together, or one person (solo and race).
    if q.mode = 'team' and team >= q.target then
      perform private.quest_award(q, per, null);
    elsif q.mode in ('solo', 'race') and mine is not null and mine >= q.target then
      perform private.quest_award(q, per, new.waiter_id);
    end if;
  end loop;
  return new;
end $$;
