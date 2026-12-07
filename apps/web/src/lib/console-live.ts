"use client";

import type { Person, StaffRole, Station } from "@yanyin/domain";
import { authRpc, failed } from "./auth";
import { fill } from "./live";
import { createStore } from "./store";
import { TEAM } from "./demo-team";
import { applySales, REFUNDS } from "./demo-money";
import { loadFinance } from "./live-finance";
import { hqSales, setSalesZone, type Sale } from "./live-sales";
import { PLANS, VENUES, type AuditArea, type AuditRow, type Plan, type Venue } from "./platform";

/*
 * The boot loader of the live consoles (ADR-035). Before the full hq or core
 * console renders, it reads the venue (hq_live) or the platform
 * (platform_live) and fills the module lists the screens are built on: the
 * team, the venues. It reads again every 30 seconds and when the tab comes
 * back, so the widgets follow the database.
 */

export type LiveItem = {
  id: string;
  itemId: string | null;
  name: Record<string, string> | string;
  price: number;
  qty: number;
  station: string | null;
  state: "new" | "cooking" | "ready" | "served";
  held: boolean;
  note: string | null;
  voided: boolean;
  paid: boolean;
  at: string;
};
export type LiveOrder = {
  id: string;
  no: number;
  tableId: string | null;
  status: "open" | "bill" | "paid" | "void";
  guests: number | null;
  waiterId: string | null;
  discount: unknown;
  openedAt: string;
  closedAt: string | null;
  items: LiveItem[];
};
export type LivePayment = {
  id: string;
  orderId: string | null;
  amount: number;
  tip: number;
  currency: string;
  method: string;
  status: string;
  at: string;
};
export type HqLive = {
  now: string;
  timezone: string;
  team: { userId: string; name: string; handle: string | null; avatar: string | null; roles: string[]; stations: string[] }[];
  zones: { id: string; name: string }[];
  tables: { id: string; zoneId: string | null; number: number; seats: number; shape: string; x: number; y: number }[];
  orders: LiveOrder[];
  payments: LivePayment[];
  bookings: { id: string; tableId: string | null; name: string; phone: string | null; guests: number; startsAt: string; note: string | null; status: string }[];
  devices: { id: string; name: string; lastSeenAt: string | null; createdAt: string }[];
  journal: { id: number; area: string; text: string; at: string; who: string }[];
};
export type PlatformLive = {
  now: string;
  venues: {
    locationId: string;
    orgId: string;
    slug: string;
    name: string;
    city: string | null;
    plan: string;
    createdAt: string;
    status: "open" | "paused" | "deleted";
    members: number;
    devices: number;
    lastSeen: string | null;
    orders30: number;
    ordersToday: number;
    gmv30: number;
    currency: string | null;
    tables: number;
    /** Orders per day, the last 14 days, oldest first. */
    orders14: number[];
  }[];
  daily: { day: string; orders: number; gmv: number }[];
  events: { id: number; area: string; text: string; at: string; venue: string | null; who: string }[];
  people: number;
};

/** The signed-in person on a live console: their id, as in TEAM. */
export const liveSelf = { id: "", name: "", roles: [] as string[] };

/** Database dish id -> the app's dish id, filled once the console has the menu (lib/live-station.ts dishIds). */
export const seedIds = new Map<string, string>();

export const hqLive = createStore<HqLive | null>("yanyin:hq-live", null, { live: null });
export const platformLive = createStore<PlatformLive | null>("yanyin:platform-live", null, { live: null });

const ROLES: StaffRole[] = ["owner", "admin", "manager", "waiter", "bartender", "cook", "hookah", "host", "runner", "accountant"];
const STATIONS: Station[] = ["hall", "bar", "hot", "cold", "grill", "pastry", "hookah"];

/** "12 min ago" from a time, or "never". */
export function ago(at: string | null, now = Date.now()) {
  if (!at) return "never";
  const m = Math.round((now - new Date(at).getTime()) / 60000);
  if (m < 2) return "now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

export function applyHq(d: HqLive) {
  const people: Person[] = d.team.map((m) => {
    // Custom roles stay as they are: their names and rights come from the venue's roles (ADR-038).
    const roles = m.roles.filter((r) => /^[a-z0-9_-]{1,40}$/.test(r)) as StaffRole[];
    const stations = m.stations.filter((s): s is Station => STATIONS.includes(s as Station));
    return {
      id: m.userId,
      handle: m.handle ?? m.name.toLowerCase().replace(/[^a-z0-9_]/g, ""),
      name: m.name,
      roles: roles.length ? roles : ["waiter"],
      stations: stations.length ? stations : roles.includes("cook") ? ["hot"] : roles.includes("bartender") ? ["bar"] : ["hall"],
      ...(m.avatar ? { avatar: m.avatar } : {}),
    };
  });
  // The founder opening a venue is not on its team: they still appear as its owner here.
  if (liveSelf.id && !people.some((p) => p.id === liveSelf.id))
    people.push({
      id: liveSelf.id,
      handle: liveSelf.name.toLowerCase().replace(/[^a-z0-9_]/g, "") || "owner",
      name: liveSelf.name || "Owner",
      roles: (liveSelf.roles.filter((r) => ROLES.includes(r as StaffRole)) as StaffRole[]).concat(liveSelf.roles.length ? [] : ["owner"]),
      stations: ["hall"],
    });
  fill(TEAM, people);
  hqLive.set(d);
}

function applyPlatform(d: PlatformLive) {
  const rows: Venue[] = d.venues
    .filter((v) => v.status !== "deleted")
    .map((v) => {
      const plan = (PLANS.find((p) => p.toLowerCase() === v.plan) ?? "Free") as Plan;
      return {
        id: v.slug,
        name: v.name,
        city: v.city ?? "",
        country: "VN",
        plan,
        status: v.status === "paused" ? "paused" : v.orders30 > 0 ? "live" : "setup",
        mrr: 0,
        gmv: v.gmv30,
        ai: 0,
        active: ago(v.lastSeen),
        staff: v.members,
        owner: "",
      };
    });
  fill(VENUES, rows);
  platformLive.set(d);
}

const SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Discounts and cancelled dishes into the Reports table, with the person's @ID. */
function applyFinance(r: Awaited<ReturnType<typeof loadFinance>>) {
  if (failed(r)) return;
  // A station tablet that cancelled a dish comes as "device:<its name>".
  const handle = (id: string) =>
    id.startsWith("device:") ? id.slice(7) : (TEAM.find((p) => p.id === id)?.handle ?? (id ? "staff" : "station"));
  fill(
    REFUNDS,
    r.refunds.map((x) => {
      const d = new Date(x.at);
      return { date: `${d.getDate()} ${SHORT_MONTH[d.getMonth()]}`, bill: x.bill, who: handle(x.who), reason: x.reason, amount: x.amount, kind: x.kind };
    }),
  );
}

// Sales are read in full once (and every 10 minutes, for refunds on older bills), then only what closed since.
const salesRead = { location: "", full: 0, since: null as string | null };

export async function loadHq(location: string, self?: { id: string; name: string; roles: string[] }) {
  if (self) Object.assign(liveSelf, self);
  const full = salesRead.location !== location || Date.now() - salesRead.full > 600_000 || !salesRead.since;
  const asked = new Date().toISOString();
  const [d, sales] = await Promise.all([
    authRpc<HqLive>("hq_live", { location }),
    authRpc<Sale[]>("hq_sales", full ? { location } : { location, since: salesRead.since }),
    // The owner's books (an admin is refused and keeps none).
    loadFinance(location).then(applyFinance),
  ]);
  if (failed(d)) return d;
  setSalesZone(d.timezone);
  // Sales feed Finance and Reports; a failed read keeps the last one.
  if (!failed(sales)) {
    // The next delta starts a minute back so a bill closing during this read is not missed.
    salesRead.since = new Date(Date.parse(asked) - 60_000).toISOString();
    if (full) {
      Object.assign(salesRead, { location, full: Date.now() });
      applySales(sales);
      hqSales.set(sales);
    } else if (sales.length) {
      const fresh = new Set(sales.map((x) => x.id));
      const next = [...hqSales.get().filter((x) => !x.id || !fresh.has(x.id)), ...sales];
      applySales(next);
      hqSales.set(next);
    }
  }
  applyHq(d);
  return d;
}

export async function loadPlatform(self?: { id: string; name: string }) {
  if (self) Object.assign(liveSelf, self);
  const d = await authRpc<PlatformLive>("platform_live");
  if (failed(d)) return d;
  applyPlatform(d);
  return d;
}

/** Keep reading every 30 s and on focus; returns the stop function. */
export function keepLoading(load: () => Promise<unknown>) {
  const every = setInterval(() => void load(), 30_000);
  const onFocus = () => {
    if (document.visibilityState === "visible") void load();
  };
  document.addEventListener("visibilitychange", onFocus);
  return () => {
    clearInterval(every);
    document.removeEventListener("visibilitychange", onFocus);
  };
}

/** The platform journal from the database's audit log, newest first, shaped like the console's rows. */
export function dbJournal(d: PlatformLive | null): AuditRow[] {
  const AREA: Record<string, AuditArea> = { money: "money", team: "team", settings: "settings" };
  const today = new Date().toDateString();
  return (d?.events ?? []).map((e) => ({
    id: `db${e.id}`,
    at: new Date(e.at).toTimeString().slice(0, 5),
    day: new Date(e.at).toDateString() === today ? "today" : new Date(e.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
    who: e.who || "—",
    ...(e.venue ? { venue: e.venue } : {}),
    area: AREA[e.area] ?? "venues",
    text: e.text,
  }));
}
