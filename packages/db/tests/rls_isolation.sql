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
select pg_temp.expect((select count(*) from public.domain_events where type = 'order.paid') = 1, 'payment writes order.paid');
select pg_temp.expect((select count(*) from public.domain_events where type = 'order_item.placed') = 1, 'dish writes order_item.placed');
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
select pg_temp.expect((select count(*) from public.domain_events where type = 'order_item.ready') = 1, 'ready writes an event');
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

\echo 'ALL CHECKS PASSED'
