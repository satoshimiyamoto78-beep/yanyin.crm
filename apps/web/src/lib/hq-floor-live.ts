import { allItems, type Menu } from "@yanyin/domain";
import type { Booking, ClosedOrder, FloorData, FloorTable, LineState, PayMethod, TicketLine } from "./demo-floor";
import type { KdsLine, KdsOrder } from "./demo-kitchen";
import { seedIds, type HqLive, type LiveItem, type LiveOrder } from "./console-live";

/*
 * The hq console's floor and kitchen from the database (ADR-035): the tables
 * from dining_tables, the open orders on them, today's closed orders with
 * their payments, the bookings, and the station queue built from the same
 * open orders. Shaped like the demo floor, so every widget and page works
 * unchanged.
 */

const PAY: PayMethod[] = ["cash", "card", "vietqr", "momo"];

function clock(iso: string, tz?: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}
function dayKey(iso: string, tz?: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** The app's dish id for a database dish (the menu is keyed by its seed ids). */
function dishOf(menu: Menu, it: LiveItem, known: Set<string>) {
  const seed = it.itemId ? seedIds.get(it.itemId) : undefined;
  if (seed && known.has(seed)) return seed;
  if (it.itemId && known.has(it.itemId)) return it.itemId;
  return null;
}

function lineOf(menu: Menu, it: LiveItem, known: Set<string>, tz?: string): TicketLine | null {
  const id = dishOf(menu, it, known);
  if (!id) return null;
  return {
    id: it.id,
    itemId: id,
    qty: it.qty,
    price: it.price,
    state: it.state as LineState,
    at: clock(it.at, tz),
    ...(it.note ? { note: it.note } : {}),
    ...(it.held ? { held: true } : {}),
    ...(it.paid ? { paid: true } : {}),
    ...(it.voided ? { cancelled: { reason: "", at: clock(it.at, tz), by: "" } } : {}),
  };
}

const zoneName = (d: HqLive, id: string | null) => (d.zones.find((z) => z.id === id)?.name ?? "Hall") as FloorTable["zone"];
const tableNo = (d: HqLive, id: string | null) => d.tables.find((t) => t.id === id)?.number ?? 0;

export function liveFloorOf(menu: Menu, d: HqLive | null): FloorData {
  const venue = { name: menu.venue.name, address: "", currency: menu.venue.currency };
  if (!d) return { tables: [], bookings: [], history: [], venue, waiter: "" };
  const tz = d.timezone;
  const known = new Set(allItems(menu).map((i) => i.id));
  const open = new Map<string, LiveOrder>();
  for (const o of d.orders) if ((o.status === "open" || o.status === "bill") && o.tableId) open.set(o.tableId, o);
  const today = dayKey(d.now, tz);
  const upcoming = d.bookings.filter((b) => b.status === "booked" && dayKey(b.startsAt, tz) === today);

  const tables: FloorTable[] = d.tables.map((t) => {
    const o = open.get(t.id);
    const lines = o ? o.items.map((i) => lineOf(menu, i, known, tz)).filter((l): l is TicketLine => !!l) : [];
    const b = upcoming.find((x) => x.tableId === t.id);
    const status: FloorTable["status"] = o
      ? o.status === "bill"
        ? "bill"
        : lines.length
          ? "ordered"
          : "seated"
      : b
        ? "reserved"
        : "free";
    return {
      no: t.number,
      seats: t.seats,
      zone: zoneName(d, t.zoneId),
      status,
      guests: o?.guests ?? 0,
      ...(o ? { since: clock(o.openedAt, tz) } : {}),
      lines,
      ...(b && !o ? { booking: { name: b.name, time: clock(b.startsAt, tz) } } : {}),
    };
  });

  const paidBy = new Map<string, { amount: number; tip: number; method: PayMethod }>();
  for (const p of d.payments) {
    if (p.status !== "confirmed" || !p.orderId) continue;
    const cur = paidBy.get(p.orderId);
    const method = (PAY.includes(p.method as PayMethod) ? p.method : "card") as PayMethod;
    paidBy.set(p.orderId, { amount: (cur?.amount ?? 0) + p.amount, tip: (cur?.tip ?? 0) + p.tip, method });
  }
  const history: ClosedOrder[] = d.orders
    .filter((o) => o.status === "paid" && o.closedAt && dayKey(o.closedAt, tz) === today)
    .map((o) => {
      const lines = o.items.map((i) => lineOf(menu, i, known, tz)).filter((l): l is TicketLine => !!l);
      const pay = paidBy.get(o.id);
      const subtotal = o.items.filter((i) => !i.voided).reduce((s, i) => s + i.price * i.qty, 0);
      return {
        id: o.no,
        table: tableNo(d, o.tableId),
        closedAt: clock(o.closedAt!, tz),
        lines,
        subtotal,
        tip: pay?.tip ?? 0,
        method: pay?.method ?? "card",
        guests: o.guests ?? 0,
      };
    })
    .sort((a, b) => b.closedAt.localeCompare(a.closedAt));

  const dayOf = (iso: string) =>
    Math.round((Date.parse(`${dayKey(iso, tz)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const bookings: Booking[] = d.bookings
    .filter((b) => b.status !== "noshow")
    .map((b) => ({
      id: b.id,
      name: b.name,
      phone: b.phone ?? "",
      guests: b.guests,
      day: dayOf(b.startsAt),
      time: clock(b.startsAt, tz),
      ...(b.tableId ? { table: tableNo(d, b.tableId) } : {}),
      ...(b.note ? { note: b.note } : {}),
      status: b.status === "booked" ? "confirmed" : (b.status as Booking["status"]),
    }));

  return { tables, bookings, history, venue, waiter: "" };
}

const KDS: Record<string, KdsLine["state"]> = { new: "new", cooking: "making", ready: "ready" };

/** The stations' queue: open orders' dishes that are not served yet. */
export function liveKitchenOf(menu: Menu, d: HqLive | null): { orders: KdsOrder[]; nextOrder: (k: number, at: string) => KdsOrder } {
  // Live orders come from the database only: nothing is simulated.
  const none = { orders: [] as KdsOrder[], nextOrder: (k: number, at: string): KdsOrder => ({ id: `none${k}`, table: 0, waiter: "", at, lines: [] }) };
  if (!d) return none;
  const tz = d.timezone;
  const byId = new Map(allItems(menu).map((i) => [i.id, i]));
  const orders: KdsOrder[] = [];
  for (const o of d.orders) {
    if (o.status !== "open" && o.status !== "bill") continue;
    const lines: KdsLine[] = [];
    for (const it of o.items) {
      if (it.state === "served" || it.voided) continue;
      const id = dishOf(menu, it, new Set(byId.keys()));
      const dish = id ? byId.get(id) : undefined;
      lines.push({
        id: it.id,
        itemId: id ?? it.itemId ?? it.id,
        name: dish?.name ?? (typeof it.name === "string" ? { en: it.name } : it.name),
        qty: it.qty,
        station: (it.station ?? "hot") as KdsLine["station"],
        state: KDS[it.state] ?? "new",
        ...(it.note ? { note: it.note } : {}),
        ...(it.held ? { held: true } : {}),
      });
    }
    if (!lines.length) continue;
    const first = o.items.find((i) => i.state !== "served")?.at ?? o.openedAt;
    orders.push({ id: `db-${o.id}`, table: tableNo(d, o.tableId), waiter: "", at: clock(first, tz), lines, sentMs: Date.parse(first) });
  }
  return { ...none, orders };
}
