"use client";

import { useEffect, useRef } from "react";
import type { Menu } from "@yanyin/domain";
import { fetchLive, lastRefusal, rpc, type LiveOverlay } from "./live-menu";
import { deviceMe } from "./device-live";
import { deviceToken, dishIds, type FeedOrder } from "./live-station";
import type { FloorTable, LineState, PayMethod, TicketLine } from "./demo-floor";

/*
 * The waiter's phone on the venue's real orders (ADR-032). Paired with a link
 * (crew.html?d=<token>), the phone reads every open order every few seconds,
 * puts guest and other waiters' dishes on its tables, and sends its own
 * changes back: new dishes (floor_order), served (floor_serve), a called
 * course (floor_release) and the payment (floor_paid). The screens keep their
 * local store; this hook keeps it in step with the database.
 */

export const FLOOR_KEY = "yanyin:floor-device";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isDb = (id: string) => UUID.test(id);
/** Who works on this phone, so every order, dish and payment carries the waiter (ADR-040). */
const waiter = () => {
  const me = deviceMe.get();
  return me && UUID.test(me) ? me : null;
};

/** The open database order behind each table, for the payment. */
const orderOf = new Map<number, string>();

const hhmmOf = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * The table was paid on this phone: the database counts the bill itself
 * (dishes, the venue's discount by name, service, VAT, rounding), records it
 * and frees the table. `amount` is what the phone showed; a different count
 * is kept in the journal as a mismatch.
 */
export function floorPaid(table: number, method: PayMethod, amount: number, tip: number, discount?: string) {
  const token = deviceToken(FLOOR_KEY);
  const order = orderOf.get(table);
  if (!token || !order) return;
  orderOf.delete(table);
  void rpc("floor_paid", { device_token: token, order_ref: order, method, amount, tip, discount: discount ?? null, waiter: waiter() });
}

export function useFloorSync(
  menu: Menu,
  tables: FloorTable[],
  setTables: (f: (cur: FloorTable[]) => FloorTable[]) => void,
  onError: (text: string, params?: Record<string, string>) => void,
) {
  const token = useRef<string | null>(null);
  const live = useRef<LiveOverlay | null>(null);
  // Lines that were on the phone before pairing (the demo) never go to the database.
  const local = useRef<Set<string> | null>(null);
  const sending = useRef<Set<string>>(new Set());
  const prev = useRef<FloorTable[]>(tables);
  // The screen passes new functions on every render; the timers use the latest ones.
  const set = useRef(setTables);
  const fail = useRef(onError);
  useEffect(() => {
    set.current = setTables;
    fail.current = onError;
  });

  // Pairing: the first visit with a link starts the floor clean.
  useEffect(() => {
    const fresh = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("d");
    token.current = deviceToken(FLOOR_KEY);
    if (!token.current) return;
    if (fresh)
      set.current((ts) => ts.map((t) => ({ ...t, status: t.status === "reserved" ? t.status : "free", guests: 0, since: undefined, lines: [], discount: undefined, joined: undefined })));
    local.current = new Set(fresh ? [] : tables.flatMap((t) => t.lines.map((l) => l.id)).filter((id) => !isDb(id)));
    void fetchLive(menu).then((l) => (live.current = l));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  // Read the open orders every 4 seconds and merge them into the tables.
  useEffect(() => {
    if (!token.current) return;
    let alive = true;
    const pull = async () => {
      if (!token.current || document.visibilityState === "hidden") return;
      const feed = await rpc<FeedOrder[]>("station_feed", { device_token: token.current }, 6000);
      if (!alive || !Array.isArray(feed)) return;
      const ids = await dishIds(menu);
      for (const o of feed) if (o.table) orderOf.set(o.table, o.id);
      set.current((ts) =>
        ts.map((t) => {
          const o = feed.find((x) => x.table === t.no);
          if (!o) return t;
          let lines = t.lines;
          for (const l of o.lines) {
            const state: LineState = l.state;
            const i = lines.findIndex((x) => x.id === l.id);
            if (i >= 0) {
              const cur = lines[i]!;
              const next: TicketLine = {
                ...cur,
                state: cur.state === "served" ? "served" : state,
                held: l.held || undefined,
                cancelled: cur.cancelled ?? (l.voided ? { reason: l.voided, at: hhmmOf(l.at), by: "Kitchen" } : undefined),
              };
              if (next.state !== cur.state || next.held !== cur.held || next.cancelled !== cur.cancelled)
                lines = lines.map((x, k) => (k === i ? next : x));
              continue;
            }
            lines = [
              ...lines,
              {
                id: l.id,
                itemId: (l.itemId && ids.get(l.itemId)) ?? l.itemId ?? l.id,
                qty: l.qty,
                price: l.price ?? 0,
                state,
                by: l.source ?? "guest",
                at: hhmmOf(l.at),
                note: l.note ?? undefined,
                course: l.course > 1 ? l.course : undefined,
                held: l.held || undefined,
                cancelled: l.voided ? { reason: l.voided, at: hhmmOf(l.at), by: "Kitchen" } : undefined,
              },
            ];
          }
          if (lines === t.lines) return t;
          const open = t.status === "free" || t.status === "reserved" || t.status === "seated";
          return { ...t, lines, status: open ? "ordered" : t.status, guests: t.guests || 2, since: t.since ?? hhmmOf(o.sentAt) };
        }),
      );
    };
    void pull();
    const id = setInterval(pull, 4000);
    document.addEventListener("visibilitychange", pull);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", pull);
    };
  }, [menu]);

  // Send this phone's changes: new dishes, served, a called course.
  useEffect(() => {
    const t0 = token.current;
    const before = prev.current;
    prev.current = tables;
    if (!t0 || !local.current) return;
    for (const t of tables) {
      const was = before.find((x) => x.no === t.no);
      // New dishes the waiter added on this phone.
      const fresh = t.lines.filter((l) => !isDb(l.id) && !l.cancelled && !local.current!.has(l.id) && !sending.current.has(l.id));
      if (fresh.length && live.current) {
        const send = fresh.filter((l) => live.current!.has(l.itemId));
        if (send.length < fresh.length) fail.current("Some dishes are not in the venue's menu yet");
        if (send.length) {
          send.forEach((l) => sending.current.add(l.id));
          void rpc<{ order: string; lines: { key: string; id: string }[] }>("floor_order", {
            device_token: t0,
            table_no: t.no,
            lines: send.map((l) => ({ key: l.id, itemId: live.current!.get(l.itemId)!.dbId, qty: l.qty, note: l.note ?? null, course: l.course ?? 1, held: !!l.held, guests: t.guests })),
            waiter: waiter(),
          }).then((r) => {
            if (!r) {
              send.forEach((l) => sending.current.delete(l.id));
              // The database says why ("Plov ran out"); otherwise it was the network.
              const out = lastRefusal?.match(/^(.+) ran out$/);
              const choice = lastRefusal?.match(/^(.+) needs a choice: (.+)$/);
              if (out) fail.current("{dish} ran out, not sent to the kitchen", { dish: out[1]! });
              else if (choice) fail.current("{dish} needs a choice: {group}", { dish: choice[1]!, group: choice[2]! });
              else if (lastRefusal && /paused/.test(lastRefusal)) fail.current("The venue is paused");
              else fail.current("Not sent to the kitchen. Check the connection");
              return;
            }
            orderOf.set(t.no, r.order);
            const to = new Map(r.lines.map((x) => [x.key, x.id]));
            set.current((ts) => ts.map((x) => (x.no !== t.no ? x : { ...x, lines: x.lines.map((l) => (to.has(l.id) ? { ...l, id: to.get(l.id)! } : l)) })));
          });
        }
      }
      if (!was) continue;
      for (const l of t.lines) {
        if (!isDb(l.id)) continue;
        const b = was.lines.find((x) => x.id === l.id);
        if (!b) continue;
        if (l.state === "served" && b.state !== "served") void rpc("floor_serve", { device_token: t0, item: l.id, waiter: waiter() });
        // A dish the waiter cancelled: the kitchen stops it and the bill drops it.
        if (l.cancelled && !b.cancelled)
          void rpc("floor_void", { device_token: t0, item: l.id, reason: l.cancelled.reason || "Cancelled by the waiter", waiter: waiter() });
        if (b.held && !l.held) void rpc("floor_release", { device_token: t0, item: l.id });
      }
    }
  }, [tables]);
}
