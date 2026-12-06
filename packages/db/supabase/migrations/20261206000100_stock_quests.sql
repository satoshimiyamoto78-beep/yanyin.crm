/*
 * Stock, tech cards and quests as real tables (ADR-036). The database does the
 * counting: when a bill is paid, every dish on it writes its tech card off the
 * stock (oldest expiry first) and adds to the quests it counts for. The
 * consoles only read the result and send the owner's changes.
 */

/* ---------------------------------------------------------------- helpers */

-- The venue an owner, admin or manager (or the founder) may change; raises otherwise.
create or replace function private.venue_writer(p_location uuid)
returns public.locations language plpgsql stable security definer set search_path = '' as $$
declare l public.locations;
begin
  select * into l from public.locations where id = p_location and archived_at is null;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or private.has_role(l.organization_id, array['owner', 'admin', 'manager'])) then
    raise exception 'not allowed';
  end if;
  return l;
end $$;

/* ------------------------------------------------------------------ stock */

create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  cat text not null default 'Other',
  unit text not null check (unit in ('kg', 'l', 'pcs')),
  min_qty numeric(12, 3) not null default 0 check (min_qty >= 0),
  -- Price of one unit (one kg, one litre, one piece) in minor units.
  cost bigint not null default 0 check (cost >= 0),
  supplier text,
  shelf_days integer check (shelf_days between 1 and 3650),
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index stock_items_loc_idx on public.stock_items (location_id);
create unique index stock_items_name_uq on public.stock_items (location_id, lower(name)) where archived_at is null;

-- What came in together and spoils together; sales take the oldest expiry first.
create table public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  item_id uuid not null references public.stock_items (id) on delete cascade,
  qty_in numeric(12, 3) not null check (qty_in > 0),
  qty_left numeric(12, 3) not null check (qty_left >= 0),
  cost bigint not null default 0,
  expires_on date,
  received_at timestamptz not null default now()
);
create index stock_batches_item_idx on public.stock_batches (item_id, expires_on nulls last) where qty_left > 0;

-- The ledger: the level of a product is the sum of its moves.
create table public.stock_moves (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  item_id uuid not null references public.stock_items (id) on delete cascade,
  kind text not null check (kind in ('sale', 'delivery', 'writeoff', 'count', 'prep')),
  qty numeric(12, 3) not null,
  order_id uuid references public.orders (id) on delete set null,
  note text,
  by uuid,
  at timestamptz not null default now()
);
create index stock_moves_item_idx on public.stock_moves (item_id, at desc);
create index stock_moves_loc_idx on public.stock_moves (location_id, at desc);

-- A tech card: what one portion of a dish takes, by the product's id.
create table public.tech_cards (
  item_id uuid primary key references public.menu_items (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  portion_g integer,
  minutes integer,
  steps text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create table public.tech_lines (
  item_id uuid not null references public.tech_cards (item_id) on delete cascade,
  stock_item_id uuid not null references public.stock_items (id) on delete restrict,
  qty numeric(12, 4) not null check (qty > 0),
  position integer not null default 0,
  primary key (item_id, stock_item_id)
);

/* ----------------------------------------------------------------- quests */

create table public.quests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  text text not null default '',
  icon text not null default 'target',
  mode text not null default 'solo' check (mode in ('solo', 'team', 'race')),
  -- What counts: one dish, a category, bills, takings or guests.
  metric text not null check (metric in ('dish', 'category', 'bills', 'revenue', 'guests')),
  menu_item_id uuid references public.menu_items (id) on delete set null,
  category_id uuid references public.menu_categories (id) on delete set null,
  target numeric(14, 2) not null check (target > 0),
  unit text not null default '',
  xp integer not null default 100 check (xp between 0 and 10000),
  bonus bigint not null default 0 check (bonus >= 0),
  prize text,
  open text not null default 'all' check (open in ('all', 'hall', 'kitchen', 'bar')),
  repeat text not null default 'once' check (repeat in ('once', 'day', 'week')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  status text not null default 'active' check (status in ('active', 'done', 'cancelled')),
  source text not null default 'owner' check (source in ('owner', 'yan')),
  created_by uuid,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (metric <> 'dish' or menu_item_id is not null),
  check (metric <> 'category' or category_id is not null)
);
create index quests_loc_idx on public.quests (location_id, status);

-- Progress per period: the team total under the nil id, each person under their own.
create table public.quest_progress (
  quest_id uuid not null references public.quests (id) on delete cascade,
  period date not null,
  user_id uuid not null,
  value numeric(14, 2) not null default 0,
  done_at timestamptz,
  primary key (quest_id, period, user_id)
);
create table public.quest_feed (
  id bigint generated always as identity primary key,
  quest_id uuid not null references public.quests (id) on delete cascade,
  user_id uuid,
  order_id uuid,
  delta numeric(14, 2) not null,
  text text not null,
  at timestamptz not null default now()
);
create index quest_feed_quest_idx on public.quest_feed (quest_id, at desc);

-- What people earned: XP and money bonuses, for their profile and pay slip.
create table public.staff_ledger (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  user_id uuid not null,
  xp integer not null default 0,
  bonus bigint not null default 0,
  prize text,
  quest_id uuid references public.quests (id) on delete set null,
  period date,
  note text,
  at timestamptz not null default now(),
  unique (quest_id, period, user_id)
);
create index staff_ledger_user_idx on public.staff_ledger (location_id, user_id, at desc);

/* -------------------------------------------------------------------- RLS */

do $$
declare t text;
begin
  foreach t in array array['stock_items', 'stock_batches', 'stock_moves', 'tech_cards', 'quests', 'staff_ledger'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (organization_id in (select private.user_org_ids()) or (select private.is_platform_admin()))', t || '_read', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['tech_lines', 'quest_progress', 'quest_feed'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

/* ------------------------------------------------- the database counts */

-- Take qty of a product off the shelf: the ledger row, then the batches by expiry.
create or replace function private.stock_take(p_item uuid, p_qty numeric, p_kind text, p_order uuid, p_note text, p_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.stock_items;
  b record;
  left_ numeric := p_qty;
  take numeric;
begin
  select * into s from public.stock_items where id = p_item;
  if not found or p_qty <= 0 then return; end if;
  insert into public.stock_moves (organization_id, location_id, item_id, kind, qty, order_id, note, by)
  values (s.organization_id, s.location_id, s.id, p_kind, -p_qty, p_order, p_note, p_by);
  for b in select id, qty_left from public.stock_batches
           where item_id = s.id and qty_left > 0 order by expires_on nulls last, received_at for update loop
    exit when left_ <= 0;
    take := least(b.qty_left, left_);
    update public.stock_batches set qty_left = qty_left - take where id = b.id;
    left_ := left_ - take;
  end loop;
end $$;

-- A paid bill: write off the tech cards and count the quests.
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

-- Pay out a finished quest once per period: XP, the bonus and the prize go on the ledger.
create or replace function private.quest_award(q public.quests, per date, winner uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  nil uuid := '00000000-0000-0000-0000-000000000000';
  p record;
begin
  if winner is null then
    -- Team: everyone who added to it shares the reward.
    update public.quest_progress set done_at = now() where quest_id = q.id and period = per and user_id = nil and done_at is null;
    if not found then return; end if;
    for p in select user_id from public.quest_progress where quest_id = q.id and period = per and user_id <> nil and value > 0 loop
      insert into public.staff_ledger (organization_id, location_id, user_id, xp, bonus, prize, quest_id, period, note)
      values (q.organization_id, q.location_id, p.user_id, q.xp, q.bonus, q.prize, q.id, per, q.title)
      on conflict do nothing;
    end loop;
  else
    update public.quest_progress set done_at = now() where quest_id = q.id and period = per and user_id = winner and done_at is null;
    if not found then return; end if;
    -- A race has one winner: the first to finish closes it for the period.
    if q.mode = 'race' and exists (select 1 from public.staff_ledger where quest_id = q.id and period = per) then return; end if;
    insert into public.staff_ledger (organization_id, location_id, user_id, xp, bonus, prize, quest_id, period, note)
    values (q.organization_id, q.location_id, winner, q.xp, q.bonus, q.prize, q.id, per, q.title)
    on conflict do nothing;
  end if;
  if q.repeat = 'once' and (q.mode <> 'solo') then
    update public.quests set status = 'done', ended_at = now() where id = q.id;
  end if;
  insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
  values (q.organization_id, q.location_id, 'quest.done', winner, 'quest', q.id, jsonb_build_object('period', per, 'xp', q.xp, 'bonus', q.bonus));
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (q.organization_id, q.location_id, winner, 'team', 'Quest done: ' || q.title);
end $$;

create trigger order_paid after update of status on public.orders
  for each row when (new.status = 'paid' and old.status is distinct from 'paid')
  execute function private.on_order_paid();

/* ------------------------------------------------------- console reads */

create or replace function public.hq_stock(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l public.locations;
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or l.organization_id in (select private.user_org_ids())) then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'cat', s.cat, 'unit', s.unit, 'min', s.min_qty, 'cost', s.cost,
        'supplier', s.supplier, 'shelfDays', s.shelf_days,
        'qty', coalesce((select sum(m.qty) from public.stock_moves m where m.item_id = s.id), 0),
        'perDay', coalesce((select -sum(m.qty) / 14 from public.stock_moves m
                            where m.item_id = s.id and m.kind = 'sale' and m.at > now() - interval '14 days'), 0),
        'expires', (select min(b.expires_on) from public.stock_batches b where b.item_id = s.id and b.qty_left > 0),
        'batches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'left', b.qty_left, 'in', b.qty_in,
                              'expires', b.expires_on, 'at', b.received_at) order by b.expires_on nulls last)
                            from public.stock_batches b where b.item_id = s.id and b.qty_left > 0), '[]'::jsonb)
      ) order by s.name)
      from public.stock_items s where s.location_id = l.id and s.archived_at is null
    ), '[]'::jsonb),
    'moves', coalesce((
      select jsonb_agg(x.j) from (
        select jsonb_build_object('id', m.id, 'item', m.item_id, 'kind', m.kind, 'qty', m.qty, 'note', m.note, 'at', m.at) j
        from public.stock_moves m where m.location_id = l.id order by m.at desc limit 500) x
    ), '[]'::jsonb),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item', c.item_id, 'slug', mi.slug, 'portion', c.portion_g, 'minutes', c.minutes, 'steps', c.steps,
        'at', c.updated_at,
        'lines', coalesce((select jsonb_agg(jsonb_build_object('item', tl.stock_item_id, 'qty', tl.qty) order by tl.position)
                           from public.tech_lines tl where tl.item_id = c.item_id), '[]'::jsonb)))
      from public.tech_cards c join public.menu_items mi on mi.id = c.item_id
      where c.location_id = l.id
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.hq_quests(location uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.locations;
  nil uuid := '00000000-0000-0000-0000-000000000000';
begin
  select * into l from public.locations where id = location;
  if not found then raise exception 'no such venue'; end if;
  if not (private.is_platform_admin() or l.organization_id in (select private.user_org_ids())) then raise exception 'not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'title', q.title, 'text', q.text, 'icon', q.icon, 'mode', q.mode, 'metric', q.metric,
      'item', q.menu_item_id, 'itemSlug', mi.slug, 'category', q.category_id, 'target', q.target, 'unit', q.unit,
      'xp', q.xp, 'bonus', q.bonus, 'prize', q.prize, 'open', q.open, 'repeat', q.repeat,
      'startsAt', q.starts_at, 'endsAt', q.ends_at, 'status', q.status, 'source', q.source,
      'createdAt', q.created_at, 'endedAt', q.ended_at,
      'period', p.period,
      'team', coalesce((select value from public.quest_progress where quest_id = q.id and period = p.period and user_id = nil), 0),
      'teamDone', (select done_at from public.quest_progress where quest_id = q.id and period = p.period and user_id = nil),
      'players', coalesce((select jsonb_agg(jsonb_build_object('id', qp.user_id, 'value', qp.value, 'doneAt', qp.done_at) order by qp.value desc)
                           from public.quest_progress qp where qp.quest_id = q.id and qp.period = p.period and qp.user_id <> nil), '[]'::jsonb),
      'feed', coalesce((select jsonb_agg(x.j) from (
                 select jsonb_build_object('at', f.at, 'who', f.user_id, 'text', f.text, 'delta', f.delta) j
                 from public.quest_feed f where f.quest_id = q.id order by f.at desc limit 30) x), '[]'::jsonb),
      'winners', coalesce((select jsonb_agg(distinct s.user_id) from public.staff_ledger s where s.quest_id = q.id), '[]'::jsonb)
    ) order by q.created_at desc)
    from public.quests q
    left join public.menu_items mi on mi.id = q.menu_item_id
    cross join lateral (select case q.repeat
        when 'day' then (now() at time zone l.timezone)::date
        when 'week' then date_trunc('week', now() at time zone l.timezone)::date
        else (q.starts_at at time zone l.timezone)::date end as period) p
    where q.location_id = l.id and (q.status = 'active' or q.created_at > now() - interval '180 days')
  ), '[]'::jsonb);
end $$;

/* ------------------------------------------------------ console writes */

-- Create or change a product; returns its id (the tech card picker creates one inline).
create or replace function public.hq_stock_item_save(location uuid, item jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  l public.locations := private.venue_writer(location);
  rid uuid := nullif(item ->> 'id', '')::uuid;
  nm text := btrim(item ->> 'name');
begin
  if nm is null or nm = '' then raise exception 'a product needs a name'; end if;
  if rid is null then
    -- The same name again is the same product: no duplicates from fast typing.
    select id into rid from public.stock_items where location_id = l.id and lower(name) = lower(nm) and archived_at is null;
  end if;
  if rid is null then
    insert into public.stock_items (organization_id, location_id, name, cat, unit, min_qty, cost, supplier, shelf_days)
    values (l.organization_id, l.id, nm, coalesce(item ->> 'cat', 'Other'), coalesce(item ->> 'unit', 'kg'),
            coalesce((item ->> 'min')::numeric, 0), coalesce((item ->> 'cost')::bigint, 0), item ->> 'supplier',
            nullif(item ->> 'shelfDays', '')::integer)
    returning id into rid;
    insert into public.audit_log (organization_id, location_id, actor_id, area, text)
    values (l.organization_id, l.id, auth.uid(), 'stock', 'New product: ' || nm);
  else
    update public.stock_items set
      name = nm,
      cat = coalesce(item ->> 'cat', cat),
      unit = coalesce(item ->> 'unit', unit),
      min_qty = coalesce((item ->> 'min')::numeric, min_qty),
      cost = coalesce((item ->> 'cost')::bigint, cost),
      supplier = coalesce(item ->> 'supplier', supplier),
      shelf_days = coalesce(nullif(item ->> 'shelfDays', '')::integer, shelf_days),
      archived_at = case when (item ->> 'archived')::boolean then now() else archived_at end
    where id = rid and location_id = l.id;
  end if;
  return rid;
end $$;

-- A delivery: lines [{item, qty, cost?, expires?}]; each becomes a batch and a ledger row.
create or replace function public.hq_stock_receive(location uuid, lines jsonb, note text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  l public.locations := private.venue_writer(location);
  x jsonb;
  s public.stock_items;
  n integer := 0;
  q numeric;
begin
  for x in select * from jsonb_array_elements(lines) loop
    select * into s from public.stock_items where id = (x ->> 'item')::uuid and location_id = l.id;
    continue when not found;
    q := (x ->> 'qty')::numeric;
    continue when q is null or q <= 0;
    insert into public.stock_batches (organization_id, location_id, item_id, qty_in, qty_left, cost, expires_on)
    values (l.organization_id, l.id, s.id, q, q, coalesce((x ->> 'cost')::bigint, s.cost),
            coalesce(nullif(x ->> 'expires', '')::date,
                     case when s.shelf_days is not null then (now() at time zone l.timezone)::date + s.shelf_days end));
    insert into public.stock_moves (organization_id, location_id, item_id, kind, qty, note, by)
    values (l.organization_id, l.id, s.id, 'delivery', q, note, auth.uid());
    if (x ->> 'cost') is not null then update public.stock_items set cost = (x ->> 'cost')::bigint where id = s.id; end if;
    n := n + 1;
  end loop;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'stock', 'Delivery received: ' || n || ' products');
  return n;
end $$;

-- Write off (spoiled, broken) or count (set the real level): both are ledger rows.
create or replace function public.hq_stock_adjust(location uuid, item uuid, kind text, qty numeric, note text default null)
returns numeric language plpgsql security definer set search_path = '' as $$
declare
  l public.locations := private.venue_writer(location);
  s public.stock_items;
  cur numeric;
  diff numeric;
begin
  select * into s from public.stock_items where id = item and location_id = l.id;
  if not found then raise exception 'no such product'; end if;
  select coalesce(sum(m.qty), 0) into cur from public.stock_moves m where m.item_id = s.id;
  if kind = 'writeoff' then
    if qty <= 0 then raise exception 'write off a positive amount'; end if;
    perform private.stock_take(s.id, qty, 'writeoff', null, note, auth.uid());
  elsif kind = 'count' then
    if qty < 0 then raise exception 'a count is not negative'; end if;
    diff := qty - cur;
    if diff < 0 then
      perform private.stock_take(s.id, -diff, 'count', null, note, auth.uid());
    elsif diff > 0 then
      insert into public.stock_moves (organization_id, location_id, item_id, kind, qty, note, by)
      values (l.organization_id, l.id, s.id, 'count', diff, note, auth.uid());
      insert into public.stock_batches (organization_id, location_id, item_id, qty_in, qty_left, cost)
      values (l.organization_id, l.id, s.id, diff, diff, s.cost);
    end if;
  else
    raise exception 'kind is writeoff or count';
  end if;
  insert into public.audit_log (organization_id, location_id, actor_id, area, text)
  values (l.organization_id, l.id, auth.uid(), 'stock',
          case kind when 'writeoff' then 'Written off: ' else 'Counted: ' end || s.name || ' ' || qty || ' ' || s.unit);
  select coalesce(sum(m.qty), 0) into cur from public.stock_moves m where m.item_id = s.id;
  return cur;
end $$;

-- Save a dish's tech card: lines [{item: stock id, qty}], the rest is the method.
create or replace function public.hq_techcard_save(location uuid, item uuid, card jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  l public.locations := private.venue_writer(location);
  x jsonb;
  pos integer := 0;
begin
  if not exists (select 1 from public.menu_items where id = item and location_id = l.id) then raise exception 'no such dish'; end if;
  insert into public.tech_cards (item_id, organization_id, location_id, portion_g, minutes, steps, updated_by, updated_at)
  values (item, l.organization_id, l.id, nullif(card ->> 'portion', '')::integer, nullif(card ->> 'minutes', '')::integer,
          card ->> 'steps', auth.uid(), now())
  on conflict (item_id) do update set portion_g = excluded.portion_g, minutes = excluded.minutes,
    steps = excluded.steps, updated_by = excluded.updated_by, updated_at = now();
  delete from public.tech_lines where item_id = item;
  for x in select * from jsonb_array_elements(coalesce(card -> 'lines', '[]'::jsonb)) loop
    if exists (select 1 from public.stock_items where id = (x ->> 'item')::uuid and location_id = l.id)
       and (x ->> 'qty')::numeric > 0 then
      insert into public.tech_lines (item_id, stock_item_id, qty, position)
      values (item, (x ->> 'item')::uuid, (x ->> 'qty')::numeric, pos)
      on conflict (item_id, stock_item_id) do update set qty = public.tech_lines.qty + excluded.qty;
      pos := pos + 1;
    end if;
  end loop;
end $$;

-- Create or change a quest; returns its id.
create or replace function public.hq_quest_save(location uuid, quest jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  l public.locations := private.venue_writer(location);
  rid uuid := nullif(quest ->> 'id', '')::uuid;
  mi uuid := nullif(quest ->> 'item', '')::uuid;
  cat uuid := nullif(quest ->> 'category', '')::uuid;
begin
  if mi is not null and not exists (select 1 from public.menu_items where id = mi and location_id = l.id) then raise exception 'no such dish'; end if;
  if cat is not null and not exists (select 1 from public.menu_categories where id = cat and location_id = l.id) then raise exception 'no such category'; end if;
  if rid is null then
    insert into public.quests (organization_id, location_id, title, text, icon, mode, metric, menu_item_id, category_id,
      target, unit, xp, bonus, prize, open, repeat, starts_at, ends_at, source, created_by)
    values (l.organization_id, l.id, quest ->> 'title', coalesce(quest ->> 'text', ''), coalesce(quest ->> 'icon', 'target'),
      coalesce(quest ->> 'mode', 'solo'), quest ->> 'metric', mi, cat, (quest ->> 'target')::numeric, coalesce(quest ->> 'unit', ''),
      coalesce((quest ->> 'xp')::integer, 100), coalesce((quest ->> 'bonus')::bigint, 0), nullif(quest ->> 'prize', ''),
      coalesce(quest ->> 'open', 'all'), coalesce(quest ->> 'repeat', 'once'),
      coalesce(nullif(quest ->> 'startsAt', '')::timestamptz, now()), nullif(quest ->> 'endsAt', '')::timestamptz,
      coalesce(quest ->> 'source', 'owner'), auth.uid())
    returning id into rid;
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (l.organization_id, l.id, 'quest.created', auth.uid(), 'quest', rid, quest);
    insert into public.audit_log (organization_id, location_id, actor_id, area, text)
    values (l.organization_id, l.id, auth.uid(), 'team', 'Quest started: ' || (quest ->> 'title'));
  else
    update public.quests set
      title = coalesce(quest ->> 'title', title), text = coalesce(quest ->> 'text', text), icon = coalesce(quest ->> 'icon', icon),
      target = coalesce((quest ->> 'target')::numeric, target), unit = coalesce(quest ->> 'unit', unit),
      xp = coalesce((quest ->> 'xp')::integer, xp), bonus = coalesce((quest ->> 'bonus')::bigint, bonus),
      prize = coalesce(quest ->> 'prize', prize), open = coalesce(quest ->> 'open', open),
      ends_at = case when quest ? 'endsAt' then nullif(quest ->> 'endsAt', '')::timestamptz else ends_at end,
      status = coalesce(quest ->> 'status', status),
      ended_at = case when quest ->> 'status' in ('done', 'cancelled') then now() else ended_at end
    where id = rid and location_id = l.id;
  end if;
  return rid;
end $$;

revoke all on function public.hq_stock(uuid), public.hq_quests(uuid), public.hq_stock_item_save(uuid, jsonb),
  public.hq_stock_receive(uuid, jsonb, text), public.hq_stock_adjust(uuid, uuid, text, numeric, text),
  public.hq_techcard_save(uuid, uuid, jsonb), public.hq_quest_save(uuid, jsonb) from public, anon;
grant execute on function public.hq_stock(uuid), public.hq_quests(uuid), public.hq_stock_item_save(uuid, jsonb),
  public.hq_stock_receive(uuid, jsonb, text), public.hq_stock_adjust(uuid, uuid, text, numeric, text),
  public.hq_techcard_save(uuid, uuid, jsonb), public.hq_quest_save(uuid, jsonb) to authenticated;
revoke all on function private.venue_writer(uuid), private.stock_take(uuid, numeric, text, uuid, text, uuid),
  private.quest_award(public.quests, date, uuid) from public, anon, authenticated;
