-- Schema lint (tests/lint.sql) after the operations migrations:
-- every foreign key gets an index (deleting a venue and joins stay fast),
-- every public table has RLS forced, as ADR-002 asks (server functions run as postgres, which bypasses RLS).

create index if not exists tech_cards_location_id_fk on public.tech_cards (location_id);
create index if not exists stock_items_organization_id_fk on public.stock_items (organization_id);
create index if not exists stock_batches_organization_id_fk on public.stock_batches (organization_id);
create index if not exists stock_batches_location_id_fk on public.stock_batches (location_id);
create index if not exists stock_moves_organization_id_fk on public.stock_moves (organization_id);
create index if not exists stock_moves_order_id_fk on public.stock_moves (order_id);
create index if not exists tech_cards_organization_id_fk on public.tech_cards (organization_id);
create index if not exists staff_ledger_organization_id_fk on public.staff_ledger (organization_id);
create index if not exists quests_organization_id_fk on public.quests (organization_id);
create index if not exists quests_menu_item_id_fk on public.quests (menu_item_id);
create index if not exists quests_category_id_fk on public.quests (category_id);
create index if not exists tech_lines_stock_item_id_fk on public.tech_lines (stock_item_id);
create index if not exists staff_items_organization_id_fk on public.staff_items (organization_id);
create index if not exists staff_notifications_organization_id_fk on public.staff_notifications (organization_id);
create index if not exists staff_notifications_location_id_fk on public.staff_notifications (location_id);

alter table public.menu_overlays force row level security;
alter table public.venue_docs force row level security;
alter table public.platform_docs force row level security;
alter table public.stock_items force row level security;
alter table public.stock_batches force row level security;
alter table public.stock_moves force row level security;
alter table public.tech_cards force row level security;
alter table public.staff_ledger force row level security;
alter table public.tech_lines force row level security;
alter table public.quest_progress force row level security;
alter table public.quest_feed force row level security;
alter table public.quests force row level security;
alter table public.site_leads force row level security;
alter table public.staff_items force row level security;
alter table public.staff_notifications force row level security;
