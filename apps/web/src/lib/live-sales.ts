import { createStore } from "./store";

/*
 * The venue's paid orders for Finance and Reports on a live console
 * (ADR-035), read with hq_sales: one row per paid order over the last 400
 * days. Days are counted in the venue's time zone; every total on those
 * screens is a sum over these rows.
 */

export type Sale = {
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
