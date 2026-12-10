-- yanyin.crm · RLS and rules test (ADR-002: every table gets an isolation test).
-- Two companies: A (owner, manager, waiter, cook) and B (owner). Each check raises on failure.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test'),
  ('a0000000-0000-0000-0000-00000000000b', 'manager-a@test'),
  ('a0000000-0000-0000-0000-00000000000c', 'waiter-a@test'),
  ('a0000000-0000-0000-0000-00000000000d', 'cook-a@test'),
  ('b0000000-0000-0000-0000-00000000000a', 'owner-b@test'),
  ('c0000000-0000-0000-0000-00000000000a', 'newcomer@test');

insert into public.organizations (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.locations (id, organization_id, name, slug) values
  ('a2000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'Venue A', 'venue-a'),
  ('b2000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'Venue B', 'venue-b');
insert into public.memberships (organization_id, user_id, roles) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', array['owner']),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000b', array['manager']),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000c', array['waiter']),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000d', array['cook']),
  ('b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000a', array['owner']);
insert into public.menu_categories (id, organization_id, location_id, name, station) values
  ('a3000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', '{"en":"Mains"}', 'hot'),
  ('b3000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'b2000000-0000-0000-0000-000000000000', '{"en":"Mains"}', 'hot');
insert into public.menu_items (id, organization_id, location_id, category_id, name, price) values
  ('a4000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000', '{"en":"Plov"}', 155000),
  ('b4000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'b2000000-0000-0000-0000-000000000000', 'b3000000-0000-0000-0000-000000000000', '{"en":"Pizza"}', 199000);
insert into public.dining_tables (id, organization_id, location_id, number, qr_token) values
  ('a5000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 6, 'qr-a-6'),
  ('b5000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'b2000000-0000-0000-0000-000000000000', 1, 'qr-b-1');
insert into public.join_links (organization_id, location_id, code) values
  ('a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'TEAMA1');

-- Staff may not read the event log (console data); the tests count events as the server does.
create or replace function pg_temp.events(t text) returns bigint language sql security definer as $$
  select count(*) from public.domain_events where type = t
$$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute case when u is null then 'set local role anon' else 'set local role authenticated' end;
end $$;
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'FAIL: %', what; end if;
  raise notice 'ok  %', what;
end $$;

-- 1. Company B sees nothing of company A, on every table.
begin;
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.organizations) = 1, 'B sees only its own organization');
select pg_temp.expect((select count(*) from public.locations where organization_id = 'a1000000-0000-0000-0000-000000000000') = 0, 'B cannot read A venues');
select pg_temp.expect((select count(*) from public.menu_items where organization_id = 'a1000000-0000-0000-0000-000000000000') = 0, 'B cannot read A menu');
select pg_temp.expect((select count(*) from public.memberships where organization_id = 'a1000000-0000-0000-0000-000000000000') = 0, 'B cannot read A team');
select pg_temp.expect((select count(*) from public.dining_tables where organization_id = 'a1000000-0000-0000-0000-000000000000') = 0, 'B cannot read A tables');
with u as (update public.menu_items set price = 1 where id = 'a4000000-0000-0000-0000-000000000000' returning 1) select pg_temp.expect((select count(*) from u) = 0, 'B cannot change A prices');
with u as (delete from public.menu_items where id = 'a4000000-0000-0000-0000-000000000000' returning 1) select pg_temp.expect((select count(*) from u) = 0, 'B cannot delete A dishes');
rollback;

begin;
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000a');
do $$ begin
  insert into public.menu_items (organization_id, location_id, category_id, name, price)
  values ('a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000', '{"en":"Spam"}', 1);
  raise exception 'FAIL: B inserted into A menu';
exception when insufficient_privilege then raise notice 'ok  B cannot add dishes to A';
end $$;
rollback;

-- 2. Roles: the waiter reads the menu but does not change it.
begin;
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000c');
select pg_temp.expect((select count(*) from public.menu_items) = 1, 'waiter reads own menu');
with u as (update public.menu_items set price = 1 where id = 'a4000000-0000-0000-0000-000000000000' returning 1) select pg_temp.expect((select count(*) from u) = 0, 'waiter cannot change prices');
rollback;

-- 3. A manager cannot make themselves owner.
begin;
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000b');
do $$ begin
  update public.memberships set roles = array['owner'] where user_id = 'a0000000-0000-0000-0000-00000000000b';
  if found then raise exception 'FAIL: manager became owner'; end if;
exception when insufficient_privilege then null;
end $$;
select pg_temp.expect((select roles from public.memberships where user_id = 'a0000000-0000-0000-0000-00000000000b') = array['manager'], 'manager cannot make themselves owner');
rollback;

-- 4. Waiter takes an order; cancelling needs a reason and the right; discounts need the right or approval.
begin;
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000c');
insert into public.orders (id, organization_id, location_id, table_id, guests)
values ('a6000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a5000000-0000-0000-0000-000000000000', 2);
insert into public.order_items (id, organization_id, location_id, order_id, item_id, name, unit_price, qty, added_by)
values ('a7000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a6000000-0000-0000-0000-000000000000', 'a4000000-0000-0000-0000-000000000000', '{"en":"Plov"}', 155000, 2, 'a0000000-0000-0000-0000-00000000000c');
select pg_temp.expect(true, 'waiter opens an order and adds a dish');
do $$ begin
  update public.order_items set voided_at = now(), voided_reason = 'guest changed mind' where id = 'a7000000-0000-0000-0000-000000000000';
  raise exception 'FAIL: waiter cancelled without the right';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  waiter without orders.void cannot cancel a sent dish';
end $$;
do $$ begin
  update public.orders set discount = '{"name":"Regular guest","kind":"percent","value":10}' where id = 'a6000000-0000-0000-0000-000000000000';
  raise exception 'FAIL: waiter gave a discount without approval';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  waiter needs approval for a discount';
end $$;
with u as (update public.orders set discount = '{"name":"Long wait","kind":"amount","value":50000,"approved_by":"Huong"}' where id = 'a6000000-0000-0000-0000-000000000000' returning 1) select pg_temp.expect((select count(*) from u) > 0, 'discount with a manager''s approval goes through');
do $$ begin
  update public.order_items set unit_price = 1 where id = 'a7000000-0000-0000-0000-000000000000';
  raise exception 'FAIL: price of an ordered dish changed';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  price of an ordered dish is fixed';
end $$;
do $$ begin
  insert into public.payments (organization_id, location_id, order_id, amount, method)
  values ('a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a6000000-0000-0000-0000-000000000000', -100000, 'cash');
  raise exception 'FAIL: waiter made a refund';
exception when insufficient_privilege then raise notice 'ok  waiter cannot make a refund';
end $$;
insert into public.payments (organization_id, location_id, order_id, amount, tip, method, created_by)
values ('a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a6000000-0000-0000-0000-000000000000', 275000, 20000, 'vietqr', 'a0000000-0000-0000-0000-00000000000c');
-- A waiter may not read the event log or the journal (console data, 2026-12-06): check them as the server.
select pg_temp.expect((select count(*) from public.domain_events) = 0, 'waiter cannot read the event log');
reset role;
select pg_temp.expect(pg_temp.events('order.paid') = 1, 'payment writes order.paid');
select pg_temp.expect(pg_temp.events('order_item.placed') = 1, 'dish writes order_item.placed');
select pg_temp.expect((select count(*) from public.audit_log where sensitive) = 1, 'discount is in the journal');
rollback;

-- 5. The cook moves a dish on and can cancel with a reason (station.screen).
begin;
insert into public.orders (id, organization_id, location_id, table_id)
values ('a6000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a5000000-0000-0000-0000-000000000000');
insert into public.order_items (id, organization_id, location_id, order_id, name, unit_price, qty)
values ('a7000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'a6000000-0000-0000-0000-000000000001', '{"en":"Plov"}', 155000, 1);
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000d');
with u as (update public.order_items set state = 'ready' where id = 'a7000000-0000-0000-0000-000000000001' returning 1) select pg_temp.expect((select count(*) from u) > 0, 'cook marks a dish ready');
select pg_temp.expect(pg_temp.events('order_item.ready') = 1, 'ready writes an event');
do $$ begin
  update public.order_items set voided_at = now(), voided_reason = '' where id = 'a7000000-0000-0000-0000-000000000001';
  raise exception 'FAIL: cancelled without a reason';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  a cancelled dish needs a reason';
end $$;
update public.order_items set voided_at = now(), voided_reason = 'Ran out' where id = 'a7000000-0000-0000-0000-000000000001';
select pg_temp.expect((select voided_by from public.order_items where id = 'a7000000-0000-0000-0000-000000000001') = 'a0000000-0000-0000-0000-00000000000d', 'kitchen cancel records who');
rollback;

-- 6. The guest orders from the QR: price comes from the menu; the guest cannot read the tables.
begin;
select pg_temp.as_user(null);
select public.guest_place_order('qr-a-6', '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":2,"price":1}]');
do $$ begin
  perform count(*) from public.order_items;
  raise exception 'FAIL: guest read order_items';
exception when insufficient_privilege then raise notice 'ok  guest cannot read orders directly';
end $$;
do $$ begin
  perform public.guest_place_order('qr-a-6', '[{"itemId":"b4000000-0000-0000-0000-000000000000","qty":1}]');
  raise exception 'FAIL: guest ordered a dish of another venue';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  guest cannot order another venue''s dish';
end $$;
select pg_temp.expect((public.guest_menu('venue-a') -> 'categories' -> 0 -> 'items' -> 0 ->> 'price')::bigint = 155000, 'guest menu shows the published dish');
reset role;
select pg_temp.expect((select unit_price from public.order_items where source = 'guest') = 155000, 'guest order uses the menu price, not the phone''s');
rollback;

-- 7. Joining with the team link waits for the admin, then becomes a membership.
begin;
select pg_temp.as_user('c0000000-0000-0000-0000-00000000000a');
select pg_temp.expect(public.request_to_join('teama1') = 'waiting', 'team link creates a request');
select pg_temp.expect((select count(*) from public.menu_items) = 0, 'a waiting person sees no menu');
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000b');
select public.decide_join((select id from public.join_requests limit 1), true, array['waiter']);
select pg_temp.as_user('c0000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.menu_items) = 1, 'after approval the newcomer reads the menu');
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000a');
do $$ begin
  perform public.decide_join((select id from public.join_requests limit 1), true, array['owner']);
  raise exception 'FAIL: B decided an A request';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  another company cannot decide requests';
end $$;
rollback;

-- 8. Devices (ADR-047): a phone acts only in its own venue; a waiter cancels only a dish
--    the kitchen has not started; the same free table opened twice is one bill; payments are the bill's total.
begin;
insert into private.venue_devices (id, organization_id, location_id, kind, name, token) values
  ('a8000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'floor', 'Hall phone A', 'aaaa0000000000000000000000000001'),
  ('b8000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'b2000000-0000-0000-0000-000000000000', 'floor', 'Hall phone B', 'bbbb0000000000000000000000000001');
create temp table t8 (k text primary key, v jsonb);
grant all on t8 to anon;
select pg_temp.as_user(null);
insert into t8 values ('o1', public.floor_order('aaaa0000000000000000000000000001', 6,
  '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":1},{"itemId":"a4000000-0000-0000-0000-000000000000","qty":2}]',
  'a0000000-0000-0000-0000-00000000000c'));
do $$ begin
  perform public.floor_order('bbbb0000000000000000000000000001', 6, '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]', null);
  raise exception 'FAIL: venue B phone ordered a venue A dish';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  a phone cannot order another venue''s dish';
end $$;
select pg_temp.expect(not public.floor_void('bbbb0000000000000000000000000001', ((select v from t8) -> 'lines' -> 0 ->> 'id')::uuid, 'x', null),
  'a phone cannot cancel another venue''s dish');
select pg_temp.expect(not public.floor_paid('bbbb0000000000000000000000000001', ((select v from t8) ->> 'order')::uuid, 'cash', 1, 0, null, null),
  'a phone cannot close another venue''s bill');
select pg_temp.expect(public.guest_place_order('qr-a-6', '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]') = ((select v from t8) ->> 'order')::uuid,
  'a guest at an open table joins the same bill');
reset role;
update public.order_items set state = 'cooking' where id = ((select v from t8) -> 'lines' -> 1 ->> 'id')::uuid;
select pg_temp.as_user(null);
select pg_temp.expect(public.floor_void('aaaa0000000000000000000000000001', ((select v from t8) -> 'lines' -> 0 ->> 'id')::uuid, 'changed mind', 'a0000000-0000-0000-0000-00000000000c'),
  'a waiter cancels their own dish the kitchen has not started');
do $$ begin
  perform public.floor_void('aaaa0000000000000000000000000001', ((select v from t8) -> 'lines' -> 1 ->> 'id')::uuid, 'x', 'a0000000-0000-0000-0000-00000000000c');
  raise exception 'FAIL: a waiter cancelled a dish that is cooking';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  a waiter cannot cancel a dish that is cooking';
end $$;
select pg_temp.expect(public.floor_void('aaaa0000000000000000000000000001', ((select v from t8) -> 'lines' -> 1 ->> 'id')::uuid, 'manager call', 'a0000000-0000-0000-0000-00000000000b'),
  'a manager cancels a dish that is cooking');
select pg_temp.expect(public.floor_paid('aaaa0000000000000000000000000001', ((select v from t8) ->> 'order')::uuid, 'cash', 1, 0, null, 'a0000000-0000-0000-0000-00000000000c'),
  'the bill is paid');
select pg_temp.expect(not public.floor_paid('aaaa0000000000000000000000000001', ((select v from t8) ->> 'order')::uuid, 'cash', 1, 0, null, 'a0000000-0000-0000-0000-00000000000c'),
  'a paid bill cannot be paid twice');
reset role;
select pg_temp.expect((select amount from public.payments where order_id = ((select v from t8) ->> 'order')::uuid)
  = ((private.order_due(((select v from t8) ->> 'order')::uuid, null)) ->> 'total')::bigint,
  'the payment is the bill''s total, not what the phone sent');
rollback;

-- 9. Rate limits (ADR-048): a photographed QR cannot flood a table with orders.
begin;
select pg_temp.as_user(null);
do $$
declare n integer := 0;
begin
  for i in 1..20 loop
    begin
      perform public.guest_place_order('qr-a-6', '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]');
      n := n + 1;
    exception when sqlstate '54000' then exit;
    end;
  end loop;
  if n <> 12 then raise exception 'FAIL: the table took % orders before the limit, not 12', n; end if;
  raise notice 'ok  a table takes 12 orders in 10 minutes, then waits';
end $$;
rollback;

-- 10. Launch checks (ADR-049): a QR order waits for the waiter; tablets see their stations; delta reads.
begin;
insert into private.venue_devices (id, organization_id, location_id, kind, name, token, stations) values
  ('a8000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'floor', 'Hall phone A', 'aaaa0000000000000000000000000002', null),
  ('a8000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'station', 'Bar tablet', 'aaaa0000000000000000000000000003', '{bar}');
create temp table t10 (k text primary key, v text);
grant all on t10 to anon;
select pg_temp.as_user(null);
insert into t10 values ('order', public.guest_place_order('qr-a-6', '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]')::text);
reset role;
insert into t10 select 'item', id::text from public.order_items where order_id = (select v from t10 where k = 'order')::uuid limit 1;
select pg_temp.expect((select bool_and(held) from public.order_items where order_id = (select v from t10 where k = 'order')::uuid),
  'a first QR order on a free table waits for the waiter');
select pg_temp.expect((select count(*) from public.staff_notifications where kind = 'guest_confirm') > 0,
  'the floor team hears about the waiting QR order');
select pg_temp.as_user(null);
select pg_temp.expect((public.guest_order_status('qr-a-6', now() - interval '1 minute') ->> 'waiting')::boolean,
  'the guest sees the waiter will confirm');
select pg_temp.expect(public.floor_release('aaaa0000000000000000000000000002',
  (select v from t10 where k = 'item')::uuid), 'the waiter confirms the order');
select public.guest_place_order('qr-a-6', '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]');
reset role;
select pg_temp.expect((select count(*) from public.order_items where order_id = (select v from t10 where k = 'order')::uuid and held) = 0,
  'after the OK, the next QR order goes straight to the kitchen');
select pg_temp.as_user(null);
select pg_temp.expect(jsonb_array_length(public.station_feed('aaaa0000000000000000000000000003')) = 0,
  'a bar tablet does not see the hot kitchen''s dishes');
select pg_temp.expect(not public.station_mark('aaaa0000000000000000000000000003',
  (select v from t10 where k = 'item')::uuid, 'cooking'),
  'a bar tablet cannot mark a hot kitchen dish');
select pg_temp.expect((public.device_live('aaaa0000000000000000000000000002', now() + interval '1 second') ->> 'delta')::boolean
  and jsonb_array_length(public.device_live('aaaa0000000000000000000000000002', now() + interval '1 second') -> 'payments') = 0,
  'a delta read brings only what changed');
select pg_temp.expect(
  (public.floor_order('aaaa0000000000000000000000000002', 6, '[{"key":"l-1","itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]', null) -> 'lines' -> 0 ->> 'id')
  = (public.floor_order('aaaa0000000000000000000000000002', 6, '[{"key":"l-1","itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]', null) -> 'lines' -> 0 ->> 'id'),
  'a dish the phone sends twice after a lost answer is taken once');
rollback;

-- 11. VietQR bank and e-invoices: only the venue sets its bank; a company invoice joins the queue when paid.
begin;
create temp table t11 (k text primary key, v text);
grant all on t11 to anon;
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000a');
do $$ begin
  perform public.hq_venue_bank('a2000000-0000-0000-0000-000000000000', '{"bin":"970436","account":"123456789"}');
  raise exception 'FAIL: B set A''s bank account';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
select pg_temp.expect(public.hq_venue_bank('a2000000-0000-0000-0000-000000000000', '{"bin":"970436","account":"123456789","name":"Cafe A"}') ->> 'name' = 'CAFE A',
  'the owner saves the VietQR account');
select pg_temp.as_user(null);
select pg_temp.expect(public.guest_menu('venue-a') -> 'venue' -> 'bank' ->> 'bin' = '970436',
  'the guest menu carries the bank for the QR');
insert into t11 values ('order', public.guest_place_order('qr-a-6', '[{"itemId":"a4000000-0000-0000-0000-000000000000","qty":1}]')::text);
do $$ begin
  perform public.guest_request_invoice('qr-a-6', '{"name":"ACME","taxCode":"12","email":"a@b.vn"}');
  raise exception 'FAIL: a wrong tax code was taken';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.expect(public.guest_request_invoice('qr-a-6', '{"name":"ACME Co","taxCode":"0401234567","email":"acc@acme.vn"}') ->> 'status' = 'draft',
  'a company invoice waits as a draft until the bill is paid');
reset role;
update public.orders set status = 'paid' where id = (select v from t11 where k = 'order')::uuid;
select pg_temp.expect((select status from public.einvoices where order_id = (select v from t11 where k = 'order')::uuid) = 'queued',
  'a paid order joins the e-invoice queue');
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.einvoices) = 0, 'B cannot read A e-invoices');
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.einvoices) = 1, 'the owner reads their e-invoices');
rollback;

-- 12. Team onboarding (ADR-050): the owner sees each person's progress; a reset link works once, for one person.
begin;
create temp table t12 (k text primary key, v text);
grant all on t12 to authenticated;
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
select pg_temp.expect(jsonb_array_length(public.hq_onboarding('a2000000-0000-0000-0000-000000000000')) = 4,
  'the owner sees the onboarding of the whole team');
select pg_temp.expect((select bool_and((x ->> 'floor')::boolean) from jsonb_array_elements(public.hq_onboarding('a2000000-0000-0000-0000-000000000000')) x
  where x ->> 'userId' = 'a0000000-0000-0000-0000-00000000000c'), 'a waiter is marked as working on the floor');
insert into t12 values ('code', public.hq_password_link('a2000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000c'));
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000c');
do $$ begin
  perform public.hq_onboarding('a2000000-0000-0000-0000-000000000000');
  raise exception 'FAIL: a waiter read the team onboarding';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
do $$ begin
  perform public.redeem_invite((select v from t12 where k = 'code'));
  raise exception 'FAIL: a reset link joined a team';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000b');
do $$ begin
  perform public.hq_password_link('a2000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a');
  raise exception 'FAIL: a manager reset the owner''s password';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
reset role;
select pg_temp.expect(public.reset_take((select v from t12 where k = 'code')) ->> 'email' = 'waiter-a@test', 'a reset link names its person');
select pg_temp.expect(public.reset_take((select v from t12 where k = 'code')) is null, 'a reset link works only once');
rollback;

\echo 'ALL CHECKS PASSED'
