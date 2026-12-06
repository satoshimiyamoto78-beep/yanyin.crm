import type { QuestDraft } from "./live-ops";
import type { Promo } from "./demo-settings";

/*
 * Yan's analysis of a live venue (ADR-036). Everything is computed from the
 * database rows the console already holds: paid bills (hq_sales), the shelf
 * with its batches and expiry dates, and the tech cards (hq_stock).
 *
 * - ABC: dishes by takings over 30 days. A makes the first 80 %, B the next
 *   15 %, C the rest. Trend: the last 14 days against the 14 before.
 * - Spoilage: a product whose batches expire within 3 days, with more on the
 *   shelf than the venue uses by then. The dishes that use it are known from
 *   the tech cards, so Yan can say which dish to push and how many portions.
 *
 * From these Yan proposes quests and promotions as cards. Nothing starts by
 * itself: the owner confirms each card (ADR-026).
 */

export type InSale = { at: string; back: number; items: [string | null, number, number][]; amount: number };
export type InItem = {
  id: string;
  name: string;
  unit: string;
  qty: number;
  perDay: number;
  batches: { left: number; expires: string | null }[];
};
export type InCard = { item: string; lines: { item: string; qty: number }[] };

export type DishStat = {
  /** Database dish id. */
  id: string;
  name: string;
  qty30: number;
  rev30: number;
  share: number;
  cls: "A" | "B" | "C";
  last14: number;
  prev14: number;
  /** Change of the last 14 days against the 14 before, in %; null when too few sales to say. */
  trend: number | null;
};

export type Spoil = {
  item: InItem;
  days: number;
  surplus: number;
  dish: DishStat | null;
  perPortion: number;
  portions: number;
  expires: string;
};

/** A text to translate: the English key and its values (tr(key, values)). */
export type Said = [string, Record<string, string | number>];
export type Idea =
  | { id: string; kind: "quest"; title: Said; why: Said; name: Said; quest: QuestDraft }
  | { id: string; kind: "promo"; title: Said; why: Said; name: Said; text: Said; promo: Omit<Promo, "id" | "name" | "text"> };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function abc(sales: InSale[], nameOf: (id: string) => string | null): DishStat[] {
  const m = new Map<string, { qty30: number; rev30: number; last14: number; prev14: number }>();
  for (const s of sales) {
    if (s.back >= 30) continue;
    for (const [id, qty, price] of s.items) {
      if (!id) continue;
      const x = m.get(id) ?? { qty30: 0, rev30: 0, last14: 0, prev14: 0 };
      x.qty30 += qty;
      x.rev30 += qty * price;
      if (s.back < 14) x.last14 += qty;
      else if (s.back < 28) x.prev14 += qty;
      m.set(id, x);
    }
  }
  const total = [...m.values()].reduce((n, x) => n + x.rev30, 0) || 1;
  let run = 0;
  return [...m.entries()]
    .map(([id, x]) => ({ id, name: nameOf(id) ?? "", ...x }))
    .filter((x) => x.name)
    .sort((a, b) => b.rev30 - a.rev30)
    .map((x) => {
      const share = x.rev30 / total;
      // The class is set by where the dish starts on the running total.
      const cls: DishStat["cls"] = run < 0.8 ? "A" : run < 0.95 ? "B" : "C";
      run += share;
      const trend = x.prev14 >= 5 ? Math.round(((x.last14 - x.prev14) / x.prev14) * 100) : null;
      return { ...x, share, cls, trend };
    });
}

export function spoilage(items: InItem[], cards: InCard[], stats: DishStat[], today = Date.now()): Spoil[] {
  const day0 = Date.parse(new Date(today).toISOString().slice(0, 10));
  const out: Spoil[] = [];
  for (const it of items) {
    const soon = it.batches.filter((b) => b.expires && b.left > 0 && (Date.parse(b.expires) - day0) / 86_400_000 <= 3);
    if (!soon.length) continue;
    const expires = soon.map((b) => b.expires!).sort()[0]!;
    const days = Math.max(0, Math.round((Date.parse(expires) - day0) / 86_400_000));
    const left = soon.reduce((n, b) => n + b.left, 0);
    const surplus = r1(left - it.perDay * Math.max(1, days));
    if (surplus <= 0) continue;
    // The dish that sells best among those that use this product.
    const users = cards
      .map((c) => ({ c, per: c.lines.find((l) => l.item === it.id)?.qty ?? 0 }))
      .filter((u) => u.per > 0)
      .map((u) => ({ ...u, s: stats.find((x) => x.id === u.c.item) ?? null }))
      .sort((a, b) => (b.s?.qty30 ?? 0) - (a.s?.qty30 ?? 0));
    const best = users[0];
    out.push({
      item: it,
      days,
      surplus,
      dish: best?.s ?? null,
      perPortion: best?.per ?? 0,
      portions: best ? Math.ceil(surplus / best.per) : 0,
      expires,
    });
  }
  return out.sort((a, b) => a.days - b.days);
}

const endOf = (iso: string) => `${iso.slice(0, 10)}T23:59:00`;
const units: Record<string, string> = { kg: "kg", l: "l", pcs: "pcs" };

/** Cards for the owner: at most four, the most urgent first, none for a dish that already has a quest. */
export function ideas(
  stats: DishStat[],
  spoils: Spoil[],
  sales: InSale[],
  appOf: (dbId: string) => string,
  busy: Set<string>,
): Idea[] {
  const out: Idea[] = [];
  const taken = new Set(busy);
  for (const s of spoils) {
    if (!s.dish || taken.has(s.dish.id) || s.portions < 2) continue;
    taken.add(s.dish.id);
    const target = Math.min(200, s.portions);
    out.push({
      id: `spoil-${s.item.id}-${s.expires}`,
      kind: "quest",
      title: ["Save the {p}: {n} × {dish}", { p: s.item.name, n: target, dish: s.dish.name }],
      why: ["{p}: {q} {u} more than you use before it expires in {d} d. {dish} takes {per} per portion.", { p: s.item.name, q: s.surplus, u: units[s.item.unit] ?? s.item.unit, d: s.days, dish: s.dish.name, per: s.perPortion }],
      name: ["Save the {p}", { p: s.item.name }],
      quest: {
        title: "",
        mode: "team",
        metric: "dish",
        dish: appOf(s.dish.id),
        target,
        unit: "dishes",
        xp: Math.min(500, Math.max(100, target * 10)),
        bonus: 50_000,
        open: "all",
        repeat: "once",
        endsAt: new Date(endOf(s.expires)).toISOString(),
        icon: "users",
        source: "yan",
      },
    });
    out.push({
      id: `promo-${s.item.id}-${s.expires}`,
      kind: "promo",
      title: ["−15% on {dish} until it is used up", { dish: s.dish.name }],
      why: ["The guests see it on the menu, so the {p} goes before it spoils.", { p: s.item.name }],
      name: ["{dish} −15%", { dish: s.dish.name }],
      text: ["−{n}% on {dish}", { n: 15, dish: s.dish.name }],
      promo: { days: [0, 1, 2, 3, 4, 5, 6], from: "11:00", to: "22:00", on: true },
    });
  }
  // A dish people loved that is slipping: bring it back with a race.
  for (const d of stats) {
    if (out.length >= 4) break;
    if (d.cls === "C" || d.trend === null || d.trend > -25 || taken.has(d.id)) continue;
    taken.add(d.id);
    const target = Math.max(5, Math.round((d.prev14 / 14) * 7 * 1.1));
    out.push({
      id: `fall-${d.id}`,
      kind: "quest",
      title: ["Bring back {dish}: {n} in a week", { dish: d.name, n: target }],
      why: ["{dish} is a class {c} dish ({s}% of takings) and sold {t}% less in the last 14 days.", { dish: d.name, c: d.cls, s: Math.round(d.share * 100), t: Math.abs(d.trend) }],
      name: ["Bring back {dish}", { dish: d.name }],
      quest: {
        title: "",
        mode: "race",
        metric: "dish",
        dish: appOf(d.id),
        target,
        unit: "dishes",
        xp: 200,
        bonus: 0,
        open: "hall",
        repeat: "once",
        endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        icon: "target",
        source: "yan",
      },
    });
  }
  // Takings down week on week: a team goal to get last week back.
  const week = (from: number) => sales.filter((s) => s.back >= from && s.back < from + 7).reduce((n, s) => n + s.amount, 0);
  const now7 = week(0);
  const prev7 = week(7);
  if (out.length < 4 && prev7 > 0 && now7 < prev7 * 0.85 && !busy.has("revenue")) {
    out.push({
      id: `rev-${Math.round(prev7)}`,
      kind: "quest",
      title: ["Get last week's takings back", {}],
      why: ["The last 7 days took {n}% less than the 7 before.", { n: Math.round((1 - now7 / prev7) * 100) }],
      name: ["Big week", {}],
      quest: {
        title: "",
        mode: "team",
        metric: "revenue",
        target: Math.round(prev7),
        unit: "₫",
        xp: 300,
        bonus: 100_000,
        open: "all",
        repeat: "once",
        endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        icon: "users",
        source: "yan",
      },
    });
  }
  // A C dish that hardly sells: a time promotion before taking it off.
  const tail = stats.filter((d) => d.cls === "C" && !taken.has(d.id)).slice(-1)[0];
  if (out.length < 4 && tail && stats.length >= 6) {
    out.push({
      id: `tail-${tail.id}`,
      kind: "promo",
      title: ["Happy hour for {dish}", { dish: tail.name }],
      why: ["{dish} made {s}% of takings in 30 days. Try −20% in the quiet hours, or take it off the menu.", { dish: tail.name, s: (tail.share * 100).toFixed(1) }],
      name: ["{dish} happy hour", { dish: tail.name }],
      text: ["−{n}% on {dish}", { n: 20, dish: tail.name }],
      promo: { days: [0, 1, 2, 3, 4], from: "15:00", to: "17:00", on: true },
    });
  }
  return out.slice(0, 4);
}

/** A short text of the analysis, for the cloud brain's context. */
export function insightText(stats: DishStat[], spoils: Spoil[]) {
  const a = stats.filter((d) => d.cls === "A");
  const lines = [
    `ABC over 30 days: A ${a.length} dishes (${a.map((d) => d.name).slice(0, 8).join(", ")}), B ${stats.filter((d) => d.cls === "B").length}, C ${stats.filter((d) => d.cls === "C").length}.`,
    ...stats
      .filter((d) => d.trend !== null && Math.abs(d.trend) >= 25)
      .slice(0, 6)
      .map((d) => `${d.name}: ${d.trend! > 0 ? "+" : ""}${d.trend}% in 14 days (class ${d.cls}).`),
    ...spoils.slice(0, 5).map((s) => `${s.item.name}: ${s.surplus} ${s.item.unit} surplus expires in ${s.days} d${s.dish ? `; push ${s.dish.name} (${s.portions} portions)` : ""}.`),
  ];
  return lines.join("\n");
}
