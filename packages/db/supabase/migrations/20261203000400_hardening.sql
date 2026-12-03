-- yanyin.crm · 0004 · Hardening (Supabase Postgres best practices).
-- 1. Every foreign key has an index: fast joins and cascades, no table scans on delete.
-- 2. Functions are not callable by anyone by default; each one is granted on purpose.
-- Checked by packages/db/tests/lint.sql.

create index memberships_location_id_fk on public.memberships (location_id);
create index join_links_location_id_fk on public.join_links (location_id);
create index join_requests_user_id_fk on public.join_requests (user_id);
create index join_requests_decided_by_fk on public.join_requests (decided_by);
create index menu_items_category_id_fk on public.menu_items (category_id);
create index modifier_groups_location_id_fk on public.modifier_groups (location_id);
create index item_modifier_groups_group_id_fk on public.item_modifier_groups (group_id);
create index stop_list_item_id_fk on public.stop_list (item_id);
create index stop_list_by_fk on public.stop_list (by);
create index zones_location_id_fk on public.zones (location_id);
create index dining_tables_zone_id_fk on public.dining_tables (zone_id);
create index orders_waiter_id_fk on public.orders (waiter_id);
create index order_items_item_id_fk on public.order_items (item_id);
create index order_items_variant_id_fk on public.order_items (variant_id);
create index order_items_added_by_fk on public.order_items (added_by);
create index order_items_voided_by_fk on public.order_items (voided_by);
create index payments_location_id_fk on public.payments (location_id);
create index payments_created_by_fk on public.payments (created_by);
create index bookings_table_id_fk on public.bookings (table_id);
create index bookings_created_by_fk on public.bookings (created_by);
create index domain_events_location_id_fk on public.domain_events (location_id);
create index audit_log_location_id_fk on public.audit_log (location_id);

-- Functions: Postgres grants EXECUTE to PUBLIC by default, Supabase also to anon.
revoke execute on all functions in schema private from public, anon;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.guest_menu(text) to anon, authenticated;
grant execute on function public.guest_place_order(text, jsonb) to anon, authenticated;
grant execute on function public.request_to_join(text) to authenticated;
grant execute on function public.decide_join(uuid, boolean, text[]) to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
