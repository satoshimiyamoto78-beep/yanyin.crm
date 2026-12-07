import { createStore } from "./store";
import { money } from "./currency";

/*
 * The venue's paid orders for Finance and Reports on a live console
 * (ADR-035), read with hq_sales: one row per paid order over the last 400
 * days. Days are counted in the venue's time zone; every total on those
 * screens is a sum over these rows.
 */

export type Sale = {
  /** The order id; a later read replaces the row with the same id. */
  id?: string;
  at: string;
  waiterId: string | null;
  guests: number | null;
  amount: number;
  tip: number;
  method: string | null;
  /** [database dish id, qty, unit price] */
  items: [string | null, number, number][];
};

export const hqSales = createStore<Sale[]>("yanyin:hq-sales", [], { live: [] });

let zone: string | undefined;
export const setSalesZone = (tz: string | undefined) => {
  zone = tz;
};

function parts(iso: string | number) {
  try {
    const f = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
      weekday: "short",
    }).formatToParts(new Date(iso));
    const g = (t: string) => f.find((p) => p.type === t)?.value ?? "";
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
    return { day: `${g("year")}-${g("month")}-${g("day")}`, hour: Number(g("hour")) % 24, wd };
  } catch {
    const d = new Date(iso);
    return { day: d.toISOString().slice(0, 10), hour: d.getHours(), wd: d.getDay() };
  }
}
const dayNo = (key: string) => Math.round(Date.parse(`${key}T00:00:00Z`) / 86_400_000);

/** Days back from today (venue time) of a moment. */
export const backOf = (iso: string) => dayNo(parts(Date.now()).day) - dayNo(parts(iso).day);
/** The hour (0-23) and weekday (0 = Sunday) of a moment, venue time. */
export const hourOf = (iso: string) => parts(iso).hour;
export const weekdayOf = (iso: string) => parts(iso).wd;
/** Today in the venue as y-m-d. */
export const todayKey = () => parts(Date.now()).day;

let cacheOf: Sale[] | null = null;
let byBack = new Map<number, Sale[]>();
function index() {
  const rows = hqSales.get();
  if (rows !== cacheOf) {
    cacheOf = rows;
    byBack = new Map();
    for (const s of rows) {
      const b = backOf(s.at);
      const list = byBack.get(b);
      if (list) list.push(s);
      else byBack.set(b, [s]);
    }
  }
  return byBack;
}

/** Paid orders of one day, by days back. */
export const salesOn = (back: number) => index().get(back) ?? [];
/** Paid orders of len days ending `from` days back. */
export const salesIn = (from: number, len: number) => {
  const out: Sale[] = [];
  for (let b = from; b < from + len; b++) out.push(...salesOn(b));
  return out;
};
export const sum = (rows: Sale[], k: "amount" | "tip" = "amount") => rows.reduce((n, s) => n + s[k], 0);

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * The last days of sales as plain lines for Yan's context (owner only):
 * one line per day with bills, revenue, tips and guests, then the totals.
 * Without it Yan cannot answer "how was the month" (found in the month test).
 */
export function salesByDayText(days = 30) {
  const by = new Map<string, { wd: number; bills: number; amount: number; tip: number; guests: number }>();
  for (const s of hqSales.get()) {
    if (backOf(s.at) >= days) continue;
    const p = parts(s.at);
    const d = by.get(p.day) ?? { wd: p.wd, bills: 0, amount: 0, tip: 0, guests: 0 };
    d.bills += 1;
    d.amount += s.amount;
    d.tip += s.tip;
    d.guests += s.guests ?? 0;
    by.set(p.day, d);
  }
  if (!by.size) return "no paid bills yet";
  const rows = [...by.entries()].sort(([a], [b]) => a.localeCompare(b));
  const t = rows.reduce((x, [, d]) => ({ bills: x.bills + d.bills, amount: x.amount + d.amount, tip: x.tip + d.tip }), { bills: 0, amount: 0, tip: 0 });
  return [
    ...rows.map(([day, d]) => `${day} ${WD[d.wd]}: ${d.bills} bills, ${money(d.amount)}, tips ${money(d.tip)}, guests ${d.guests}`),
    `Total ${rows.length} days: ${t.bills} bills, ${money(t.amount)}, tips ${money(t.tip)}, average bill ${money(Math.round(t.amount / t.bills))}.`,
  ].join("\n");
}

