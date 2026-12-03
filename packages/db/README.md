# @yanyin/db — the database (Supabase Postgres)

Project: **YanYin CRM** · `https://jsakozxrtxoekbyuufcv.supabase.co` · region Singapore (ap-southeast-1).

## What is here

| Path | What |
|---|---|
| `supabase/migrations/` | The schema, forward-only, applied in name order |
| `supabase/seed.sql` | The pilot venues (Samarkand, Zabey) with their real menus and tables; generated, safe to re-run |
| `scripts/seed.ts` | Builds `seed.sql` from `packages/seed` (`npx tsx packages/db/scripts/seed.ts > packages/db/supabase/seed.sql`) |
| `tests/run-local.sh` | Applies everything to a throwaway local Postgres and runs the checks below |
| `tests/rls_isolation.sql` | One company cannot see or change another's data; role rights; guest prices come from the menu; joining |
| `tests/lint.sql` | Every foreign key has an index; every table has RLS on and forced |

## Migrations

1. `0001_tenancy` — organizations, venues, profiles (@ID), memberships with roles, stations and per-person rights; team link and join requests.
2. `0002_menu` — categories, dishes, sizes, modifier library, stop-list; `guest_menu(slug)` is the only way guests read the menu.
3. `0003_service` — floor (zones, tables with QR tokens), orders, order items (also the station tickets), payments (a ledger), bookings, rights per role (`private.can`), the action journal, domain events (the outbox); `guest_place_order(qr, lines)` takes prices from the menu, never from the phone.
4. `0004_hardening` — indexes on every foreign key; functions are not callable unless granted.
5. `0005_menu_display` — what builders and hookah screens need from modifiers.

Rules (ADR-002, `.claude/skills/yanyin-product/references/engineering.md`): `organization_id` on every tenant table, RLS forced on every table, money as `bigint` in the venue currency, ledgers append-only, helpers in the `private` schema as `security definer` with an empty `search_path`.

## Apply to the project

Either way, run the migrations in order, then the seed.

- **With the Supabase connector** (claude.ai → Customize → Connectors, then a new session): Claude applies them.
- **By hand**: Supabase → SQL Editor → paste each file from `supabase/migrations/` in order → Run; then `supabase/seed.sql`.

Project settings at creation: Data API on, automatic API access for new tables **off** (each table is granted in its migration), automatic RLS on.

## Check locally

```bash
packages/db/tests/run-local.sh
```
It needs only a local Postgres 15+ (no Docker, no Supabase CLI); it ends with `ALL CHECKS PASSED` and the seed counts.
