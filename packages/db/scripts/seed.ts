/*
 * Builds supabase/seed.sql from the pilot menus in packages/seed (Samarkand and
 * Zabey, Da Nang): each venue as its own organization with its categories,
 * dishes, sizes, modifier library and tables. Ids are stable (derived from the
 * menu ids), so running the seed twice changes nothing.
 *
 * Run: npx tsx packages/db/scripts/seed.ts > packages/db/supabase/seed.sql
 */
import { createHash } from "node:crypto";
import { stationFor, type Menu } from "../../domain/src/index";
import { getMenu, venueSlugs } from "../../seed/src/index";

const uuid = (key: string) => {
  const h = createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const q = (s: string | undefined | null) => (s == null ? "null" : `'${s.replace(/'/g, "''")}'`);
const j = (v: unknown) => (v == null ? "null" : `${q(JSON.stringify(v))}::jsonb`);
const arr = (xs: string[]) => `array[${xs.map(q).join(",")}]::text[]`;
/** Our three stations: hookah goes to the bar, pastry to the cold kitchen, grill to the hot kitchen (as the venue screens do). */
const station = (role: string) => {
  const s = stationFor(role);
  return s === "hookah" ? "bar" : s === "pastry" ? "cold" : s === "grill" ? "hot" : s;
};

const TABLES: Record<string, { hall: number; terrace: number }> = {
  "samarkand-danang": { hall: 8, terrace: 4 },
  "zabey-danang": { hall: 10, terrace: 6 },
};

function venue(menu: Menu): string {
  const v = menu.venue;
  const org = uuid(`org:${v.slug}`);
  const loc = uuid(`loc:${v.slug}`);
  const out: string[] = [];
  out.push(`-- ${v.name} (${v.city})`);
  out.push(
    `insert into public.organizations (id, name, slug, country, currency) values (${q(org)}, ${q(v.name)}, ${q(v.slug.replace(/-danang$/, ""))}, 'VN', ${q(v.currency)}) on conflict (id) do nothing;`,
  );
  out.push(
    `insert into public.locations (id, organization_id, name, slug, kind, city, timezone, languages, service_bp) values (${q(loc)}, ${q(org)}, ${q(v.name)}, ${q(v.slug)}, ${q(v.type)}, ${q(v.city)}, ${q(v.timezone ?? "Asia/Ho_Chi_Minh")}, ${arr(v.languages ?? ["en", "vi"])}, ${Math.round((v.serviceRate ?? 0.05) * 10000)}) on conflict (id) do nothing;`,
  );
  const groups = new Map<string, Menu["categories"][number]["items"][number]["modifierGroups"][number]>();
  menu.categories.forEach((c, ci) => {
    const cid = uuid(`cat:${v.slug}:${c.id}`);
    out.push(
      `insert into public.menu_categories (id, organization_id, location_id, name, role, station, position, age_restricted) values (${q(cid)}, ${q(org)}, ${q(loc)}, ${j(c.name)}, ${q(c.role)}, ${q(station(c.role))}, ${ci}, ${c.ageRestricted ? "true" : "false"}) on conflict (id) do nothing;`,
    );
    c.items.forEach((it, ii) => {
      const iid = uuid(`item:${v.slug}:${it.id}`);
      const photos = it.photo ? [it.photo] : [];
      out.push(
        `insert into public.menu_items (id, organization_id, location_id, category_id, slug, name, description, price, photos, tags, status, position, builder, cover) values (${q(iid)}, ${q(org)}, ${q(loc)}, ${q(cid)}, ${q(it.id)}, ${j(it.name)}, ${j(it.description ?? null)}, ${it.price}, ${arr(photos)}, ${arr(it.tags)}, ${it.status === "hidden" ? "'hidden'" : "'published'"}, ${ii}, ${q(it.builder ?? null)}, ${q(it.cover ?? null)}) on conflict (id) do nothing;`,
      );
      it.variants.forEach((va, vi) =>
        out.push(
          `insert into public.menu_variants (id, organization_id, item_id, name, price, position) values (${q(uuid(`var:${v.slug}:${it.id}:${va.id}`))}, ${q(org)}, ${q(iid)}, ${j(va.name)}, ${va.price}, ${vi}) on conflict (id) do nothing;`,
        ),
      );
      it.modifierGroups.forEach((g, gi) => {
        groups.set(g.id, g);
        out.push(
          `insert into public.item_modifier_groups (organization_id, item_id, group_id, position) values (${q(org)}, ${q(iid)}, ${q(uuid(`grp:${v.slug}:${g.id}`))}, ${gi}) on conflict do nothing;`,
        );
      });
    });
  });
  // The library first in the file order does not matter for Postgres: wrap in deferred insert below.
  const lib: string[] = [];
  for (const g of groups.values()) {
    const gid = uuid(`grp:${v.slug}:${g.id}`);
    lib.push(
      `insert into public.modifier_groups (id, organization_id, location_id, name, required, min_pick, max_pick, display, default_option_id) values (${q(gid)}, ${q(org)}, ${q(loc)}, ${j(g.name)}, ${g.required}, ${g.required ? 1 : 0}, ${Math.max(1, g.max)}, ${q(g.display)}, ${g.defaultOptionId ? q(uuid(`opt:${v.slug}:${g.id}:${g.defaultOptionId}`)) : "null"}) on conflict (id) do nothing;`,
    );
    g.options.forEach((o, oi) =>
      lib.push(
        `insert into public.modifier_options (id, organization_id, group_id, name, price, position, note, logo, color) values (${q(uuid(`opt:${v.slug}:${g.id}:${o.id}`))}, ${q(org)}, ${q(gid)}, ${j(o.name)}, ${o.price}, ${oi}, ${j(o.note ?? null)}, ${q(o.logo ?? null)}, ${q((o as { color?: string }).color ?? null)}) on conflict (id) do nothing;`,
      ),
    );
  }
  // Groups must exist before dishes link to them.
  const firstLink = out.findIndex((l) => l.startsWith("insert into public.item_modifier_groups"));
  if (firstLink >= 0) out.splice(firstLink, 0, ...lib);
  else out.push(...lib);

  const t = TABLES[v.slug] ?? { hall: 8, terrace: 0 };
  const zones = [
    ["Hall", t.hall],
    ["Terrace", t.terrace],
  ] as const;
  let n = 0;
  zones.forEach(([name, count], zi) => {
    if (!count) return;
    const zid = uuid(`zone:${v.slug}:${name}`);
    out.push(`insert into public.zones (id, organization_id, location_id, name, position) values (${q(zid)}, ${q(org)}, ${q(loc)}, ${q(name)}, ${zi}) on conflict (id) do nothing;`);
    for (let i = 0; i < count; i++) {
      n++;
      out.push(
        `insert into public.dining_tables (id, organization_id, location_id, zone_id, number, seats, x, y) values (${q(uuid(`table:${v.slug}:${n}`))}, ${q(org)}, ${q(loc)}, ${q(zid)}, ${n}, ${n % 5 === 0 ? 6 : n % 3 === 0 ? 2 : 4}, ${14 + (i % 4) * 24}, ${18 + Math.floor(i / 4) * 30}) on conflict (id) do nothing;`,
      );
    }
  });
  out.push(
    `insert into public.join_links (id, organization_id, location_id, code) values (${q(uuid(`join:${v.slug}`))}, ${q(org)}, ${q(loc)}, ${q(v.slug.slice(0, 3).toUpperCase() + "TEAM")}) on conflict (id) do nothing;`,
  );
  return out.join("\n");
}

const head = `-- yanyin.crm seed: the pilot venues and their real menus (generated by packages/db/scripts/seed.ts; do not edit by hand).
-- Safe to run more than once.
begin;
`;
console.log(head + venueSlugs().map((s) => venue(getMenu(s)!)).join("\n\n") + "\ncommit;");
