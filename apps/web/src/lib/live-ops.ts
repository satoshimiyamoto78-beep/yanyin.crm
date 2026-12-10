"use client";

import { allItems, type Menu } from "@yanyin/domain";
import { authRpc, failed } from "./auth";
import { fill, LIVE } from "./live";
import { createStore } from "./store";
import { seedIds } from "./console-live";
import {
  expiryStore,
  movementsStore,
  RECIPES,
  STOCK,
  stockStore,
  type Movement,
  type StockCat,
  type StockItem,
  type Unit,
} from "./demo-stock";
import { techStore, type TechCard } from "./techcards";
import { DONE_SEED, liveStore, type DoneQuest, type LiveQuest } from "./demo-game";

/*
 * Stock, tech cards and quests on a live hq console (ADR-036). The database
 * owns them: hq_stock and hq_quests are read with the rest of the venue, and
 * every change goes to a server command that does the counting (a paid bill
 * writes off the tech cards and adds to the quests on the server). After a
 * change the console reads again, so the screen always shows the database.
 */

type DbItem = {
  id: string;
  name: string;
  cat: string;
  unit: Unit;
  min: number;
  cost: number;
  supplier: string | null;
  shelfDays: number | null;
  qty: number;
  perDay: number;
  expires: string | null;
  batches: { id: string; left: number; in: number; expires: string | null; at: string }[];
};
type DbStock = {
  items: DbItem[];
  moves: { id: number; item: string; kind: Movement["kind"] | "prep"; qty: number; note: string | null; at: string }[];
  cards: { item: string; slug: string | null; portion: number | null; minutes: number | null; steps: string | null; at: string; lines: { item: string; qty: number }[] }[];
};
type DbQuest = {
  id: string;
  title: string;
  text: string;
  icon: string;
  mode: LiveQuest["mode"];
  metric: NonNullable<LiveQuest["metric"]>;
  item: string | null;
  itemSlug: string | null;
  target: number;
  unit: string;
  xp: number;
  bonus: number;
  prize: string | null;
  open: NonNullable<LiveQuest["open"]>;
  repeat: "once" | "day" | "week";
  startsAt: string;
  endsAt: string | null;
  status: "active" | "done" | "cancelled";
  source: "owner" | "yan";
  createdAt: string;
  endedAt: string | null;
  team: number;
  players: { id: string; value: number; doneAt: string | null }[];
  feed: { at: string; who: string | null; text: string; delta: number }[];
  winners: string[];
};

/** Raw rows, for the analysis (lib/yan-insights.ts). */
export const dbStock = createStore<DbStock | null>("yanyin:db-stock", null, { live: null });
export const dbQuests = createStore<DbQuest[]>("yanyin:db-quests", [], { live: [] });

let location = "";
let menuRef: Menu | null = null;

/** The app's dish id for a database dish, and back. */
const appId = (dbId: string, slug?: string | null) => seedIds.get(dbId) ?? slug ?? dbId;
export function dbDishId(app: string) {
  for (const [db, a] of seedIds) if (a === app) return db;
  return /^[0-9a-f-]{36}$/.test(app) ? app : null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const hm = (iso: string) => new Date(iso).toTimeString().slice(0, 5);
const when = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? `Today ${hm(iso)}` : `${day(iso)} ${hm(iso)}`;
};
function left(endsAt: string | null) {
  if (!endsAt) return "";
  const h = Math.round((Date.parse(endsAt) - Date.now()) / 3_600_000);
  if (h <= 0) return "0 h";
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

function applyStock(d: DbStock) {
  const CATS: StockCat[] = ["Meat", "Vegetables", "Dry goods", "Dairy", "Drinks"];
  fill(
    STOCK,
    d.items.map<StockItem>((x) => ({
      id: x.id,
      name: x.name,
      cat: (CATS.includes(x.cat as StockCat) ? x.cat : "Dry goods") as StockCat,
      unit: x.unit,
      min: Number(x.min),
      perDay: Math.round(Number(x.perDay) * 100) / 100,
      cost: Number(x.cost),
      supplier: x.supplier ?? "",
    })),
  );
  stockStore.set(Object.fromEntries(d.items.map((x) => [x.id, Math.round(Number(x.qty) * 1000) / 1000])));
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  expiryStore.set(
    Object.fromEntries(
      d.items.filter((x) => x.expires).map((x) => [x.id, Math.round((Date.parse(x.expires!) - today) / 86_400_000)]),
    ),
  );
  const moves: Record<string, Movement[]> = {};
  for (const m of d.moves)
    (moves[m.item] ??= []).push({
      at: when(m.at),
      kind: m.kind === "prep" ? "writeoff" : m.kind,
      qty: Number(m.qty),
      note: m.note ?? "",
    });
  movementsStore.set(moves);
  const cards: Record<string, TechCard> = {};
  for (const c of d.cards)
    cards[appId(c.item, c.slug)] = {
      lines: c.lines.map((l) => ({ item: l.item, qty: Number(l.qty) })),
      portion: c.portion ?? 0,
      steps: c.steps ?? "",
      minutes: c.minutes ?? 10,
      stepsAt: day(c.at),
    };
  techStore.set(cards);
  // The recipes the stock screens show ("used in"), from the same cards.
  const names = new Map(menuRef ? allItems(menuRef).map((i) => [i.id, i.name.en ?? Object.values(i.name)[0] ?? ""]) : []);
  fill(
    RECIPES,
    Object.entries(cards).map(([id, c]) => ({ dish: names.get(id) ?? id, uses: c.lines.map((l) => [l.item, l.qty] as [string, number]) })),
  );
  dbStock.set(d);
}

const REPEAT = { once: "once", day: "every shift", week: "every week" } as const;
function applyQuests(rows: DbQuest[]) {
  const live: LiveQuest[] = rows
    .filter((q) => q.status === "active")
    .map((q) => ({
      id: q.id,
      title: q.title,
      text: q.text,
      icon: q.icon,
      mode: q.mode,
      target: Number(q.target),
      unit: q.unit,
      ends: q.endsAt ? day(q.endsAt) : q.repeat === "day" ? "End of shift" : q.repeat === "week" ? "End of week" : "",
      left: left(q.endsAt),
      xp: q.xp,
      ...(q.bonus ? { bonus: Number(q.bonus) } : {}),
      players: q.players.map((p) => ({ id: p.id, value: Number(p.value) })),
      feed: q.feed.map((f) => ({ at: hm(f.at), who: f.who ?? "", text: f.text })),
      open: q.open,
      ...(q.prize ? { prize: q.prize } : {}),
      starts: "now",
      repeat: REPEAT[q.repeat],
      metric: q.metric,
      ...(q.item ? { item: appId(q.item, q.itemSlug) } : {}),
      total: Number(q.team),
      source: q.source,
      ...(q.endsAt ? { endsAt: q.endsAt } : {}),
    }));
  liveStore.set(live);
  fill(
    DONE_SEED,
    rows
      .filter((q) => q.status !== "active")
      .map<DoneQuest>((q) => ({
        id: q.id,
        title: q.title,
        icon: q.icon,
        mode: q.mode,
        dates: `${day(q.startsAt)}${q.endedAt ? ` – ${day(q.endedAt)}` : ""}`,
        result: `${Number(q.team)} / ${Number(q.target)} ${q.unit}`,
        winners: q.winners,
        xp: q.xp,
        bonus: Number(q.bonus),
        done: q.status === "done",
      })),
  );
  dbQuests.set(rows);
}

/** Read stock, tech cards and quests; called by the boot loader with the rest. */
export async function loadOps(loc: string) {
  location = loc;
  const [s, q] = await Promise.all([
    authRpc<DbStock>("hq_stock", { location: loc }),
    authRpc<DbQuest[]>("hq_quests", { location: loc }),
  ]);
  if (!failed(s)) applyStock(s);
  if (!failed(q)) applyQuests(q);
}
/** The menu, for dish names in the stock screens; re-applies the cards it names. */
export function opsMenu(menu: Menu) {
  menuRef = menu;
  const d = dbStock.get();
  if (d) applyStock(d);
}
const reload = () => (location ? loadOps(location) : Promise.resolve());

async function run<T>(fn: string, args: Record<string, unknown>) {
  const r = await authRpc<T>(fn, { location, ...args });
  await reload();
  if (failed(r)) throw new Error(r.error);
  return r;
}

/* ------------------------------------------------------------- commands */

/** Create a product (or find the one with that name); returns its id. */
export async function saveStockItem(item: { id?: string; name: string; unit?: Unit; cat?: string; cost?: number; min?: number; supplier?: string; shelfDays?: number }) {
  if (!LIVE) return null;
  return run<string>("hq_stock_item_save", { item });
}
export async function receiveStock(lines: { item: string; qty: number; cost?: number; expiresInDays?: number }[], note?: string) {
  if (!LIVE) return;
  const at = (n?: number) => (n ? new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10) : undefined);
  await run("hq_stock_receive", { lines: lines.map((l) => ({ item: l.item, qty: l.qty, cost: l.cost, expires: at(l.expiresInDays) })), note: note ?? null });
}
export async function adjustStock(item: string, kind: "writeoff" | "count", qty: number, note?: string) {
  if (!LIVE) return;
  await run("hq_stock_adjust", { item, kind, qty, note: note ?? null });
}
/** Save a dish's card; lines name products by their id. */
export async function saveTechCard(dish: string, card: TechCard) {
  if (!LIVE) return;
  const id = dbDishId(dish);
  if (!id) throw new Error("This dish is not in the database yet: save the menu first.");
  await run("hq_techcard_save", {
    item: id,
    card: { lines: card.lines.map((l) => ({ item: l.item, qty: l.qty })), portion: card.portion || null, minutes: card.minutes || null, steps: card.steps },
  });
}
export type QuestDraft = {
  title: string;
  text?: string;
  icon?: string;
  mode: LiveQuest["mode"];
  metric: NonNullable<LiveQuest["metric"]>;
  /** The app's dish id, for a dish quest. */
  dish?: string;
  target: number;
  unit: string;
  xp: number;
  bonus?: number;
  prize?: string;
  open?: LiveQuest["open"];
  repeat?: "once" | "day" | "week";
  endsInHours?: number;
  /** Exact times win over endsInHours. */
  endsAt?: string;
  startsAt?: string;
  source?: "owner" | "yan";
};
export async function saveQuest(q: QuestDraft) {
  if (!LIVE) return null;
  const item = q.dish ? dbDishId(q.dish) : null;
  if (q.metric === "dish" && !item) throw new Error("This dish is not in the database yet: save the menu first.");
  return run<string>("hq_quest_save", {
    quest: {
      ...q,
      item,
      endsAt: q.endsAt ?? (q.endsInHours ? new Date(Date.now() + q.endsInHours * 3_600_000).toISOString() : null),
    },
  });
}
export async function endQuest(id: string, status: "done" | "cancelled" = "cancelled") {
  if (!LIVE) return;
  await run("hq_quest_save", { quest: { id, status } });
}

/* -------------------------------------------------------------- devices (ADR-037) */

export type DbDevice = {
  id: string;
  name: string;
  kind: "floor" | "station";
  userId: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  awake: boolean;
  pulseAt: string | null;
  /** A station tablet's stations (hot, cold, bar); empty means every station (ADR-049). */
  stations?: string[];
  /** The server's clock at the read, so "silent for N s" does not depend on this device's clock. */
  now: string;
};

/** The venue's paired phones and tablets. */
export async function listDevices(): Promise<DbDevice[]> {
  if (!LIVE || !location) return [];
  const r = await authRpc<DbDevice[]>("hq_devices", { location });
  return failed(r) ? [] : r;
}

/** Pair a new device; returns its secret token for the link. */
export async function pairDevice(name: string, kind: "floor" | "station") {
  const r = await authRpc<string>("hq_device_pair", { location, device_name: name, device_kind: kind });
  if (failed(r)) throw new Error(r.error);
  return r;
}

/** Bind a station tablet to its stations; an empty list shows every station. */
export async function setDeviceStations(id: string, stations: string[]) {
  const r = await authRpc<boolean>("hq_device_stations", { location, device: id, stations });
  if (failed(r)) throw new Error(r.error);
  return r;
}

/** Unpair: the device stops reading at its next request. */
export async function forgetDeviceDb(id: string) {
  const r = await authRpc<boolean>("hq_device_forget", { location, device: id });
  if (failed(r)) throw new Error(r.error);
  return r;
}

/** The venue's bank for VietQR (locations.settings.bank). Without `bank`, reads it. */
export async function venueBank(bank?: { bin: string; account: string; name: string } | null) {
  const r = await authRpc<{ bin: string; account: string; name?: string } | null>(
    "hq_venue_bank",
    bank === null ? { location, clear: true } : bank ? { location, bank } : { location },
  );
  if (failed(r)) throw new Error(r.error);
  return r;
}
