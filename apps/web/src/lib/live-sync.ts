import { allItems, type Menu } from "@yanyin/domain";
import { createStore } from "./store";
import { venueStation, type KdsOrder, type KdsState } from "./demo-kitchen";
import { demoFloor, tablesStore, type FloorTable, type LineState, type TicketLine } from "./demo-floor";

/*
 * The live chain between the screens (docs/07 §99). In the demo it runs over
 * this browser's storage, so a waiter tab, a kitchen tab, the guest menu and
 * the admin console show one state; on the backend the same events go
 * through Supabase Realtime (ADR-019 outbox and queue).
 *
 *   guest (QR) ──order──▶ table ticket ──▶ station ticket (kitchen / bar)
 *   waiter ─────order──▶ table ticket ──▶ station ticket
 *   station: start / ready / cannot make it ──▶ the dish on the table
 *   waiter: call course 2 ──▶ held dishes start on the station
 */

/** Station tickets that came from the waiter or the guest (not the demo queue). */
export const kdsLiveStore = createStore<KdsOrder[]>("yanyin:kds-live", []);

const kdsOf: Record<LineState, KdsState> = { new: "new", cooking: "making", ready: "ready", served: "ready" };
const lineOf: Record<KdsState, LineState> = { new: "new", making: "cooking", ready: "ready" };

let tables: ReturnType<typeof tablesStore> | null = null;
/** The waiter's tables, shared (seeded from the demo floor of the menu's venue). */
export const liveTables = (menu: Menu) => (tables ??= tablesStore(demoFloor(menu)));

/** New dishes on a table go to the stations as one ticket, with the same line ids. */
export function sendToStations(menu: Menu, table: number, waiter: string, lines: TicketLine[], guest = false) {
  const items = new Map(allItems(menu).map((i) => [i.id, i]));
  const at = new Date().toTimeString().slice(0, 5);
  const order: KdsOrder = {
    id: `w-${table}-${lines[0]?.id ?? at}`,
    table,
    waiter,
    at,
    guest,
    sentMs: Date.now(),
    lines: lines
      .filter((l) => items.has(l.itemId))
      .map((l) => ({
        id: l.id,
        itemId: l.itemId,
        name: items.get(l.itemId)!.name,
        qty: l.qty,
        station: venueStation(menu, items.get(l.itemId)!),
        state: kdsOf[l.state],
        note: l.note,
        course: l.course,
        held: l.held,
      })),
  };
  if (order.lines.length) kdsLiveStore.set([...kdsLiveStore.get(), order]);
}

/** A station moved a dish on (or could not make it): the dish on the table follows. */
export function stationChanged(menu: Menu, order: KdsOrder) {
  if (!order.id.startsWith("w-")) return;
  kdsLiveStore.set(kdsLiveStore.get().map((o) => (o.id === order.id ? order : o)));
  const s = liveTables(menu);
  const cur = s.get();
  if (!cur.length) return;
  s.set(
    cur.map((t): FloorTable =>
      t.no !== order.table
        ? t
        : {
            ...t,
            lines: t.lines.map((l) => {
              const k = order.lines.find((x) => x.id === l.id);
              if (!k) return l;
              if (k.voided && !l.cancelled) return { ...l, cancelled: { reason: k.voided.reason, at: k.voided.at, by: "Kitchen" } };
              return l.state === "served" ? l : { ...l, state: lineOf[k.state] };
            }),
          },
    ),
  );
}

/** The waiter called a course: its held dishes start on the stations. */
export function courseCalled(table: number, upto: number) {
  kdsLiveStore.set(
    kdsLiveStore.get().map((o) =>
      o.table !== table ? o : { ...o, lines: o.lines.map((l) => (l.held && (l.course ?? 2) <= upto ? { ...l, held: false } : l)) },
    ),
  );
}

/** A table moved: its station tickets show the new number. */
export function tableMoved(from: number, to: number) {
  kdsLiveStore.set(kdsLiveStore.get().map((o) => (o.table === from ? { ...o, table: to } : o)));
}

/** The guest's QR order lands on their table for the waiter, then goes to the stations. */
export function guestOrdered(menu: Menu, table: number, lines: { itemId: string; qty: number; unitPrice: number; note?: string }[]) {
  const s = liveTables(menu);
  const at = new Date().toTimeString().slice(0, 5);
  const add: TicketLine[] = lines.map((l, i) => ({
    id: `g${Date.now().toString(36)}${i}`,
    itemId: l.itemId,
    qty: l.qty,
    price: l.unitPrice,
    state: "new",
    by: "guest",
    at,
    note: l.note || undefined,
  }));
  s.set(
    s.get().map((t) =>
      t.no !== table
        ? t
        : { ...t, status: t.status === "free" || t.status === "reserved" ? "ordered" : t.status === "seated" ? "ordered" : t.status, guests: t.guests || 2, since: t.since ?? at, lines: [...t.lines, ...add] },
    ),
  );
  sendToStations(menu, table, "linh", add, true);
}
