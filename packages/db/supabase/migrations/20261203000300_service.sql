-- yanyin.crm · 0003 · Service: floor, orders, station tickets, payments, bookings,
-- rights per role, the action journal and domain events (outbox).
-- The live chain (docs/07 §99): guest or waiter order → order_items → stations →
-- state back to the table → payment → events for quests, reports and Yan.

-- Rights (docs/07 §91): what each role may do; a person can be given or denied one right.
create table private.role_perms (
  role text not null,
  perm text not null,
  primary key (role, perm)
);
insert into private.role_perms (role, perm)
select r.role, p.perm
from (values
  ('owner', array['orders.take','orders.void','orders.discount','orders.refund','orders.move','payments.accept','cash.drawer','shift.close','station.screen','stop.edit','menu.edit','stock.edit','team.edit','schedule.edit','reports.view','finance.view','settings.money']),
  ('admin', array['orders.take','orders.void','orders.discount','orders.move','payments.accept','cash.drawer','shift.close','station.screen','stop.edit','menu.edit','stock.edit','team.edit','schedule.edit']),
  ('manager', array['orders.take','orders.void','orders.discount','orders.move','payments.accept','cash.drawer','shift.close','station.screen','stop.edit','menu.edit','stock.edit','team.edit','schedule.edit']),
  ('senior', array['orders.take','orders.void','orders.discount','orders.move','payments.accept','cash.drawer','stop.edit']),
  ('waiter', array['orders.take','orders.move','payments.accept']),
  ('bartender', array['orders.take','payments.accept','cash.drawer','station.screen','stop.edit']),
  ('cook', array['station.screen','stop.edit']),
  ('host', array['orders.take']),
  ('runner', array['station.screen']),
  ('accountant', array['reports.view','finance.view'])
) as r(role, perms), unnest(r.perms) as p(perm);

-- Parameters are prefixed (p_) so they never shadow a column name inside the query.
create or replace function private.can(p_org uuid, p_perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid()) and m.status = 'active' and m.organization_id = p_org
      and coalesce(
        (m.perms_override ->> p_perm)::boolean,
        exists (select 1 from private.role_perms rp where rp.role = any (m.roles) and rp.perm = p_perm)
      )
  )
$$;
create or replace function private.org_ids_can(p_perm text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organization_id from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and coalesce(
      (m.perms_override ->> p_perm)::boolean,
      exists (select 1 from private.role_perms rp where rp.role = any (m.roles) and rp.perm = p_perm)
    )
$$;
grant execute on function private.can(uuid, text) to authenticated;
grant execute on function private.org_ids_can(text) to authenticated;

-- Floor -------------------------------------------------------------------------
create table public.zones (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index zones_org_idx on public.zones (organization_id);

create table public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  zone_id uuid references public.zones (id) on delete set null,
  number integer not null check (number > 0),
  seats integer not null default 4 check (seats between 1 and 40),
  shape text not null default 'square' check (shape in ('round', 'square', 'long')),
  x numeric(5, 2) not null default 50,
  y numeric(5, 2) not null default 50,
  -- What the printed QR carries; a new token makes the old sticker stop taking orders.
  qr_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (location_id, number)
);
create index dining_tables_org_idx on public.dining_tables (organization_id);

-- Orders: one open order per table at a time; joined tables share one.
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  table_id uuid references public.dining_tables (id) on delete set null,
  no bigint generated always as identity,
  status text not null default 'open' check (status in ('open', 'bill', 'paid', 'void')),
  guests integer not null default 1 check (guests between 0 and 99),
  waiter_id uuid references auth.users (id),
  joined_table_ids uuid[] not null default '{}',
  -- From the venue's list only (docs/07 §95): {name, kind, value, by, approved_by, reason}.
  discount jsonb,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_org_idx on public.orders (organization_id);
create index orders_loc_open_idx on public.orders (location_id, status) where status in ('open', 'bill');
create unique index orders_one_open_per_table on public.orders (table_id) where status in ('open', 'bill');

-- Each dish on an order is also the station ticket line (one row, one truth).
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  item_id uuid references public.menu_items (id) on delete set null,
  variant_id uuid references public.menu_variants (id) on delete set null,
  -- Snapshot at order time: the menu can change, history must not.
  name jsonb not null,
  unit_price bigint not null check (unit_price >= 0),
  qty integer not null check (qty between 1 and 99),
  options jsonb not null default '[]'::jsonb,
  station text not null default 'hot' check (station in ('hot', 'cold', 'bar')),
  state text not null default 'new' check (state in ('new', 'cooking', 'ready', 'served')),
  course smallint not null default 1 check (course between 1 and 3),
  held boolean not null default false,
  note text,
  source text not null default 'waiter' check (source in ('waiter', 'guest')),
  added_by uuid references auth.users (id),
  voided_reason text,
  voided_by uuid references auth.users (id),
  voided_at timestamptz,
  paid_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index order_items_org_idx on public.order_items (organization_id);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_station_idx on public.order_items (location_id, station, state) where voided_at is null and state <> 'served';

-- Payments are a ledger: never edited by staff, refunds are rows with a negative amount.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete restrict,
  amount bigint not null,
  tip bigint not null default 0 check (tip >= 0),
  currency char(3) not null default 'VND',
  method text not null check (method in ('cash', 'card', 'vietqr', 'momo', 'zalopay')),
  status text not null default 'confirmed' check (status in ('pending', 'confirmed', 'failed')),
  item_ids uuid[] not null default '{}',
  provider text,
  provider_ref text,
  einvoice jsonb,
  reason text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index payments_org_idx on public.payments (organization_id);
create index payments_order_idx on public.payments (order_id);
create unique index payments_provider_ref on public.payments (provider, provider_ref) where provider_ref is not null;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  table_id uuid references public.dining_tables (id) on delete set null,
  name text not null,
  phone text,
  guests integer not null check (guests between 1 and 99),
  starts_at timestamptz not null,
  note text,
  status text not null default 'booked' check (status in ('booked', 'waiting', 'seated', 'cancelled', 'noshow')),
  cancel_reason text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bookings_org_idx on public.bookings (organization_id);
create index bookings_loc_day_idx on public.bookings (location_id, starts_at);

-- Domain events: append-only, and the outbox for integrations (docs/10, ADR-019).
create table public.domain_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid references public.locations (id) on delete cascade,
  type text not null check (type ~ '^[a-z_]+\.[a-z_]+$'),
  actor_id uuid,
  subject_type text,
  subject_id uuid,
  payload jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  published_at timestamptz
);
create index domain_events_org_idx on public.domain_events (organization_id, occurred_at desc);
create index domain_events_outbox_idx on public.domain_events (id) where published_at is null;

-- The action journal (docs/07 §94): who changed what; nobody edits or deletes it.
create table public.audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid references public.locations (id) on delete cascade,
  actor_id uuid,
  area text not null check (area in ('menu', 'money', 'team', 'orders', 'stock', 'settings', 'shift')),
  text text not null,
  sensitive boolean not null default false,
  created_at timestamptz not null default now()
);
create index audit_log_org_idx on public.audit_log (organization_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['zones', 'dining_tables', 'orders', 'order_items', 'bookings'] loop
    execute format('create trigger touch before update on public.%I for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;

-- Rules the screens cannot skip -------------------------------------------------
create or replace function private.guard_order_items()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  -- Service role and the guest RPC (no user) are trusted; people are checked.
  if me is null then return new; end if;
  if tg_op = 'UPDATE' then
    if new.unit_price <> old.unit_price or new.name <> old.name then
      raise exception 'the price and name of an ordered dish do not change';
    end if;
    if new.voided_at is not null and old.voided_at is null then
      if not (private.can(new.organization_id, 'orders.void') or private.can(new.organization_id, 'station.screen')) then
        raise exception 'cancelling a sent dish needs the right orders.void';
      end if;
      if coalesce(trim(new.voided_reason), '') = '' then raise exception 'a cancelled dish needs a reason'; end if;
      new.voided_by := me;
      new.voided_at := now();
      insert into public.audit_log (organization_id, location_id, actor_id, area, text)
      values (new.organization_id, new.location_id, me, 'orders',
              format('Cancelled %s ×%s · %s', new.name ->> 'en', new.qty, new.voided_reason));
    end if;
  end if;
  return new;
end $$;
create trigger guard before update on public.order_items for each row execute function private.guard_order_items();

create or replace function private.guard_orders()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then return new; end if;
  if new.discount is distinct from old.discount and new.discount is not null then
    -- Without the right, a manager's approval must be on the discount (docs/07 §95).
    if not private.can(new.organization_id, 'orders.discount') and (new.discount ->> 'approved_by') is null then
      raise exception 'a discount needs the right orders.discount or a manager''s approval';
    end if;
    insert into public.audit_log (organization_id, location_id, actor_id, area, text, sensitive)
    values (new.organization_id, new.location_id, me, 'orders',
            format('Discount %s on order %s', new.discount ->> 'name', new.no), true);
  end if;
  return new;
end $$;
create trigger guard before update on public.orders for each row execute function private.guard_orders();

-- Events from the rows themselves, so no screen can forget them.
create or replace function private.emit_item_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (new.organization_id, new.location_id, 'order_item.placed', new.added_by, 'order_item', new.id,
            jsonb_build_object('order_id', new.order_id, 'item_id', new.item_id, 'qty', new.qty, 'amount', new.unit_price * new.qty, 'source', new.source));
  elsif new.voided_at is not null and old.voided_at is null then
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (new.organization_id, new.location_id, 'order_item.voided', new.voided_by, 'order_item', new.id,
            jsonb_build_object('reason', new.voided_reason, 'amount', new.unit_price * new.qty));
  elsif new.state <> old.state then
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (new.organization_id, new.location_id, 'order_item.' || new.state, (select auth.uid()), 'order_item', new.id,
            jsonb_build_object('order_id', new.order_id, 'item_id', new.item_id, 'qty', new.qty, 'station', new.station));
  end if;
  return new;
end $$;
create trigger events after insert or update on public.order_items for each row execute function private.emit_item_events();

create or replace function private.emit_payment_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'confirmed' then
    insert into public.domain_events (organization_id, location_id, type, actor_id, subject_type, subject_id, payload)
    values (new.organization_id, new.location_id, case when new.amount < 0 then 'order.refunded' else 'order.paid' end,
            new.created_by, 'order', new.order_id,
            jsonb_build_object('amount', new.amount, 'tip', new.tip, 'method', new.method, 'items', new.item_ids));
  end if;
  return new;
end $$;
create trigger events after insert on public.payments for each row execute function private.emit_payment_events();

-- The guest orders from the QR (docs/07 §99): prices come from the menu, never from the phone.
create or replace function public.guest_place_order(table_token text, lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  t public.dining_tables;
  o public.orders;
  line jsonb;
  it public.menu_items;
  v public.menu_variants;
  extra bigint;
  n integer := 0;
begin
  select * into t from public.dining_tables where qr_token = table_token and archived_at is null;
  if not found then raise exception 'this QR does not take orders'; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) not between 1 and 30 then
    raise exception 'an order has 1 to 30 lines';
  end if;
  select * into o from public.orders where table_id = t.id and status in ('open', 'bill');
  if not found then
    insert into public.orders (organization_id, location_id, table_id, guests)
    values (t.organization_id, t.location_id, t.id, 2) returning * into o;
  end if;
  for line in select * from jsonb_array_elements(lines) loop
    select * into it from public.menu_items
    where id = (line ->> 'itemId')::uuid and location_id = t.location_id
      and status = 'published' and archived_at is null and 'qr' = any (channels);
    if not found then raise exception 'a dish is not on the menu'; end if;
    if exists (select 1 from public.stop_list s where s.item_id = it.id) then
      raise exception '% ran out', it.name ->> 'en';
    end if;
    v := null;
    if line ? 'variantId' and line ->> 'variantId' is not null then
      select * into v from public.menu_variants where id = (line ->> 'variantId')::uuid and item_id = it.id;
      if not found then raise exception 'unknown size'; end if;
    end if;
    select coalesce(sum(op.price), 0) into extra from public.modifier_options op
    where op.id in (select (jsonb_array_elements_text(coalesce(line -> 'optionIds', '[]'::jsonb)))::uuid)
      and op.group_id in (select group_id from public.item_modifier_groups where item_id = it.id);
    insert into public.order_items (organization_id, location_id, order_id, item_id, variant_id, name, unit_price, qty, options, station, note, source)
    values (t.organization_id, t.location_id, o.id, it.id, v.id, it.name,
            coalesce(v.price, it.price) + extra,
            greatest(1, least(20, coalesce((line ->> 'qty')::integer, 1))),
            coalesce(line -> 'optionIds', '[]'::jsonb),
            coalesce(it.station, (select c.station from public.menu_categories c where c.id = it.category_id), 'hot'),
            left(line ->> 'note', 200), 'guest');
    n := n + 1;
  end loop;
  return o.id;
end $$;
grant execute on function public.guest_place_order(text, jsonb) to anon, authenticated;

-- RLS ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['zones', 'dining_tables', 'orders', 'order_items', 'payments', 'bookings', 'domain_events', 'audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format($p$create policy "team reads" on public.%I for select to authenticated
      using (organization_id in (select private.user_org_ids()))$p$, t);
  end loop;
end $$;

create policy "admins shape the floor" on public.zones for all to authenticated
  using (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])))
  with check (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])));
create policy "admins shape the floor" on public.dining_tables for all to authenticated
  using (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])))
  with check (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])));

create policy "staff open and run orders" on public.orders for insert to authenticated
  with check (organization_id in (select private.org_ids_can('orders.take')));
create policy "staff update orders" on public.orders for update to authenticated
  using (organization_id in (select private.org_ids_can('orders.take')) or organization_id in (select private.org_ids_can('payments.accept')))
  with check (organization_id in (select private.org_ids_can('orders.take')) or organization_id in (select private.org_ids_can('payments.accept')));

create policy "staff add dishes" on public.order_items for insert to authenticated
  with check (organization_id in (select private.org_ids_can('orders.take')));
-- Waiters move dishes on and cancel with the right; stations mark cooking and ready.
create policy "staff and stations update dishes" on public.order_items for update to authenticated
  using (organization_id in (select private.org_ids_can('orders.take')) or organization_id in (select private.org_ids_can('station.screen')))
  with check (organization_id in (select private.org_ids_can('orders.take')) or organization_id in (select private.org_ids_can('station.screen')));

create policy "cashiers record payments" on public.payments for insert to authenticated
  with check (
    organization_id in (select private.org_ids_can('payments.accept'))
    and (amount >= 0 or organization_id in (select private.org_ids_can('orders.refund')))
  );

create policy "hosts and waiters run bookings" on public.bookings for all to authenticated
  using (organization_id in (select private.org_ids_can('orders.take')))
  with check (organization_id in (select private.org_ids_can('orders.take')));

grant select, insert, update, delete on public.zones, public.dining_tables, public.bookings to authenticated;
grant select, insert, update on public.orders, public.order_items to authenticated;
grant select, insert on public.payments to authenticated;
grant select on public.domain_events, public.audit_log to authenticated;

-- Live updates for the screens (Supabase Realtime), when the publication exists.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.order_items, public.dining_tables, public.bookings, public.stop_list;
  end if;
end $$;
