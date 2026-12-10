"use client";

import { compactMoney as compactCur, setCurrency } from "./currency";

import type { Menu } from "@yanyin/domain";
import { applyHq, seedIds, type HqLive } from "./console-live";
import type { CrewData, CrewQuest } from "./demo-crew";
import { BASE, KEY } from "./live-menu";
import { dishIds } from "./live-station";
import { createStore } from "./store";
import { markNet } from "./connection";
import { pollWithPoke, setPokeVenue } from "./venue-poke";

/*
 * A paired device on its working site (ADR-037). The waiter's phone and the
 * station tablet read the venue with device_live (team, floor, today's
 * orders and payments, bookings, active quests, XP) every 10 seconds and
 * when they wake. The rows go into the same stores the hq console fills, so
 * the floor, the kitchen and the team screens show the database, not a demo.
 */

export type DeviceQuest = {
  id: string;
  title: string;
  text: string | null;
  icon: string | null;
  mode: "solo" | "team" | "race";
  metric: string;
  item: string | null;
  target: number;
  unit: string | null;
  xp: number;
  bonus: number;
  prize: string | null;
  open: string;
  repeat: string;
  startsAt: string;
  endsAt: string | null;
  team: number;
  players: { id: string; value: number; doneAt: string | null }[];
};
export type DeviceLive = HqLive & {
  /** True when only the orders and payments changed since the last read came back. */
  delta?: boolean;
  device: { id: string; kind: "floor" | "station"; name: string; userId?: string | null; stations?: string[] | null };
  venue: { id: string; name: string; slug: string; currency: string; bank?: { bin: string; account: string; name?: string } | null };
  quests: DeviceQuest[];
  xp: Record<string, { xp: number; bonus: number }>;
};

export const deviceLive = createStore<DeviceLive | null>("yanyin:device-live", null, { live: null });
/** Who works on this phone: picked from the venue's team once, kept on the phone. */
export const deviceMe = createStore<string | null>("yanyin:device-me", null);

/*
 * Delta reads (ADR-049). By the end of a busy day the whole day is 0.5–1 MB, so
 * between full reads the phone asks only for what changed since its last answer
 * (open bills, touched orders, new payments) and merges it by id. A full read
 * every 10 minutes, or after a gap, keeps the merged copy honest.
 */
const FULL_EVERY = 10 * 60_000;
let lastFull = 0;
let lastToken = "";

const byId = <T extends { id: string }>(old: T[], fresh: T[]) => {
  const m = new Map(old.map((x) => [x.id, x]));
  fresh.forEach((x) => m.set(x.id, x));
  return [...m.values()];
};

/** Merge a delta answer into the copy the phone holds. */
export function mergeDevice(prev: DeviceLive, d: DeviceLive): DeviceLive {
  const orders = byId(prev.orders, d.orders).sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  const payments = byId(prev.payments, d.payments).sort((a, b) => a.at.localeCompare(b.at));
  return { ...d, orders, payments };
}

/** Read the venue once; "unpaired" when the token was revoked, "paused" while the venue is paused, null when offline. */
export async function loadDevice(token: string, menu: Menu): Promise<DeviceLive | "unpaired" | "paused" | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  let d: DeviceLive;
  try {
    const res = await fetch(`${BASE}/device_live`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: KEY },
      body: JSON.stringify(sinceFor(token) ? { device_token: token, since: sinceFor(token) } : { device_token: token }),
      signal: ctl.signal,
    });
    markNet(true);
    // The database refuses a revoked or unknown token by name; any other failure is the network.
    if (!res.ok) {
      const why = await res.text();
      // Paused is not unpaired: the device keeps its link and opens again when the venue is back.
      return /paused/.test(why) ? "paused" : /not paired/.test(why) ? "unpaired" : null;
    }
    d = (await res.json()) as DeviceLive;
    const prev = deviceLive.get();
    if (d.delta && prev && lastToken === token) d = mergeDevice(prev, d);
    else {
      lastFull = Date.now();
      lastToken = token;
    }
  } catch {
    markNet(false);
    return null;
  } finally {
    clearTimeout(t);
  }
  if (!seedIds.size) {
    const ids = await dishIds(menu);
    ids.forEach((app, db) => seedIds.set(db, app));
  }
  setCurrency(d.venue.currency);
  setPokeVenue(d.venue.id);
  applyHq(d);
  deviceLive.set(d);
  return d;
}

/** The server time of the last answer, minus a little overlap; null asks for the whole day. */
function sinceFor(token: string): string | null {
  const prev = deviceLive.get();
  if (!prev || lastToken !== token || Date.now() - lastFull > FULL_EVERY) return null;
  return new Date(Date.parse(prev.now) - 5_000).toISOString();
}

/** Keep reading on every realtime poke, every 10 s without it (60 s with it), and when the screen comes back. */
export function keepDevice(load: () => Promise<unknown>) {
  const stopPoll = pollWithPoke(() => {
    if (document.visibilityState === "visible") void load();
  }, 10_000, 60_000);
  const onFocus = () => {
    if (document.visibilityState === "visible") void load();
  };
  document.addEventListener("visibilitychange", onFocus);
  return () => {
    stopPoll();
    document.removeEventListener("visibilitychange", onFocus);
  };
}

const short = (iso: string | null, tz: string) => {
  if (!iso) return "No end date";
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  return `Ends ${day} ${time}`;
};

/** The waiter's board from the database: their name and XP, today's takings, the active quests. */
export function liveCrew(menu: Menu, d: DeviceLive, meId: string): CrewData {
  const me = d.team.find((p) => p.userId === meId);
  const xpOf = (id: string) => d.xp[id]?.xp ?? 0;
  const paid = d.payments.filter((p) => p.status !== "refunded");
  const sales = paid.reduce((n, p) => n + p.amount, 0);
  const tips = paid.reduce((n, p) => n + p.tip, 0);
  const bills = new Set(paid.map((p) => p.orderId)).size;
  const quests: CrewQuest[] = d.quests.map((q) => {
    const mine = q.mode === "team" ? q.team : (q.players.find((p) => p.id === meId)?.value ?? 0);
    const progress = Math.round(Number(mine));
    const target = Math.max(1, Math.round(Number(q.target)));
    return {
      id: q.id,
      title: q.title,
      description: q.text ?? "",
      metric: q.metric === "dish" ? "items_sold" : q.metric === "revenue" ? "revenue" : "orders_served",
      filterIds: q.item ? [seedIds.get(q.item) ?? q.item] : undefined,
      target,
      mode: q.mode,
      reward: { xp: q.xp, ...(q.bonus ? { bonus: q.bonus } : {}), ...(q.prize ? { perk: q.prize } : {}) },
      endsAt: short(q.endsAt, d.timezone),
      icon: q.icon ?? "target",
      progress,
      state: progress >= target ? "done" : "active",
    } as CrewQuest;
  });
  const team = d.quests.find((q) => q.mode === "team");
  return {
    staff: {
      id: meId,
      name: me?.name ?? "Staff",
      role: me?.roles[0] ? me.roles[0][0]!.toUpperCase() + me.roles[0].slice(1) : "Waiter",
      venue: d.venue.name || menu.venue.name,
      avatar: "",
      xp: xpOf(meId),
      streakDays: 0,
      week: [false, false, false, false, false, false, false],
    },
    today: { sales, tips, avgCheck: bills ? Math.round(sales / bills) : 0, tables: bills },
    quests,
    boss: team
      ? {
          title: team.title,
          progress: Math.round(Number(team.team)),
          target: Math.max(1, Math.round(Number(team.target))),
          reward: team.bonus ? `+${compactCur(team.bonus)}` : `+${team.xp} XP`,
          endsIn: short(team.endsAt, d.timezone),
        }
      : { title: "No team goal yet", progress: 0, target: 0, reward: "", endsIn: "" },
    badges: [],
    leaderboard: d.team
      .map((p) => ({ name: p.name.split(" ")[0] ?? p.name, xp: xpOf(p.userId), ...(p.userId === meId ? { me: true } : {}) }))
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 6),
    currency: (d.venue.currency || menu.venue.currency) as CrewData["currency"],
  };
}
