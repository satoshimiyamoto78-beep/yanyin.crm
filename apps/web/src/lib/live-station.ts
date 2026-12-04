import type { I18nText, Menu } from "@yanyin/domain";
import { fetchLive, rpc } from "./live-menu";
import type { KdsLine, KdsOrder, KdsState } from "./demo-kitchen";

/*
 * A station tablet on the venue's real orders (ADR-032). The admin pairs the
 * tablet with a link (kitchen.html?d=<token>); the token stays on the tablet.
 * The tablet reads open dishes every few seconds (station_feed) and sends
 * "cooking", "ready" or "cannot make it" back (station_mark). The database
 * writes the events, so quests, reports and Yan see the real kitchen.
 */

const TOKEN = /^[a-f0-9]{32,64}$/i;

/**
 * This device's token: from the pairing link (then kept), or saved earlier.
 * The station tablet and the waiter's phone keep theirs under different keys.
 */
export function deviceToken(KEY = "yanyin:device"): string | null {
  if (typeof window === "undefined") return null;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("d");
    if (fromUrl && TOKEN.test(fromUrl)) {
      localStorage.setItem(KEY, fromUrl);
      // The secret leaves the address bar, so a screenshot or a shared link does not carry it.
      const u = new URL(window.location.href);
      u.searchParams.delete("d");
      history.replaceState(history.state, "", u.toString());
      return fromUrl;
    }
    const saved = localStorage.getItem(KEY);
    return saved && TOKEN.test(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function forgetDevice(KEY = "yanyin:device") {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

export type FeedLine = {
  id: string;
  itemId: string | null;
  name: I18nText;
  qty: number;
  station: "hot" | "cold" | "bar";
  state: "new" | "cooking" | "ready";
  note: string | null;
  course: number;
  held: boolean;
  voided: string | null;
  at: string;
  price?: number;
  source?: "guest" | "waiter";
};
export type FeedOrder = { id: string; no: number; table: number | null; sentAt: string; guest: boolean; lines: FeedLine[] };

const toKds: Record<FeedLine["state"], KdsState> = { new: "new", cooking: "making", ready: "ready" };
const toDb: Record<KdsState, FeedLine["state"]> = { new: "new", making: "cooking", ready: "ready" };

let reverse: Promise<Map<string, string>> | null = null;
/** Database dish id → the app's dish id, so photos, recipes and printing find the dish. */
export function dishIds(menu: Menu) {
  reverse ??= fetchLive(menu).then((live) => {
    const m = new Map<string, string>();
    live?.forEach((d, seedId) => m.set(d.dbId, seedId));
    if (!live) reverse = null;
    return m;
  });
  return reverse;
}

/** The venue's open station tickets, or null when the tablet is offline or unpaired. */
export async function fetchStation(token: string, menu: Menu, at: (ms: number) => string): Promise<KdsOrder[] | null> {
  const feed = await rpc<FeedOrder[]>("station_feed", { device_token: token }, 6000);
  if (!Array.isArray(feed)) return null;
  const ids = await dishIds(menu);
  return feed.map((o) => {
    const ms = Date.parse(o.sentAt);
    return {
      id: `db-${o.id}`,
      table: o.table ?? 0,
      waiter: o.guest ? "guest" : "",
      at: at(ms),
      sentMs: ms,
      guest: o.guest,
      lines: o.lines.map(
        (l): KdsLine => ({
          id: l.id,
          itemId: (l.itemId && ids.get(l.itemId)) ?? l.itemId ?? l.id,
          name: l.name,
          qty: l.qty,
          station: l.station,
          state: toKds[l.state],
          note: l.note ?? undefined,
          course: l.course > 1 ? l.course : undefined,
          held: l.held || undefined,
          voided: l.voided ? { reason: l.voided, at: at(Date.parse(l.at)) } : undefined,
        }),
      ),
    };
  });
}

/** Sends what changed on a ticket; true when the database took every change. */
export async function markStation(token: string, before: KdsOrder, after: KdsOrder): Promise<boolean> {
  const calls: Promise<boolean | null>[] = [];
  for (const l of after.lines) {
    const b = before.lines.find((x) => x.id === l.id);
    if (!b) continue;
    if (l.voided && !b.voided)
      calls.push(rpc<boolean>("station_mark", { device_token: token, item: l.id, new_state: "void", reason: l.voided.reason }));
    else if (l.state !== b.state)
      calls.push(rpc<boolean>("station_mark", { device_token: token, item: l.id, new_state: toDb[l.state] }));
  }
  const res = await Promise.all(calls);
  return res.every((r) => r === true);
}
