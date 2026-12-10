import type { CartLine, Menu, VietQrAccount } from "@yanyin/domain";
import { beginWrite } from "./writes";
import { markNet } from "./connection";

/*
 * The live layer for the guest menu (ADR-030). The menu ships static, so it
 * opens instantly from a QR code; once on screen it asks Supabase for the
 * venue's live menu (prices, sold-out dishes) and lays that over the static
 * one. A table QR with a token (?t=…) sends the order to the database, where
 * the stations and the waiter pick it up. Any failure keeps the static menu.
 */

export const BASE = "https://jsakozxrtxoekbyuufcv.supabase.co/rest/v1/rpc";
export const KEY = "sb_publishable_E16DoK8cDJZVDR8EvYZLUQ_oePz2uoj";

/** Venues already in the database; the slug is the same as the app's. */
const IN_DB = new Set(["samarkand-danang", "zabey-danang"]);

/** True when the venue's menu lives in the database (prices, orders, bank details). */
export const inDb = (slug: string) => IN_DB.has(slug);

type Named = { id: string; name: { en?: string }; price: number };
type LiveItem = Named & { soldOut: boolean; variants: Named[]; modifierGroups: { options: Named[] }[] };
type LiveMenu = {
  venue?: { bank?: VietQrAccount | null };
  categories: { name: { en?: string }; items: LiveItem[] }[];
};

/** The venue's bank details for VietQR, by slug, as the database last gave them. */
const banks = new Map<string, VietQrAccount | null>();

/** One static dish matched to its database row. */
export type LiveDish = {
  dbId: string;
  price: number;
  soldOut: boolean;
  variants: Map<string, { dbId: string; price: number }>;
  options: Map<string, string>;
};
export type LiveOverlay = Map<string, LiveDish>;

const norm = (s?: string) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Why the database refused the last call ("Plov ran out", "this venue is
 * paused"), or null when it was the network. Screens show it instead of a
 * vague "not saved".
 */
export let lastRefusal: string | null = null;

const DEVICE_WRITES = /^(floor_|station_mark|guest_place_order|device_)/;
// staff_put reports its own writes (lib/staff-sync.ts); staff_sync and staff_note_read only read or mark.

/** An anonymous call (guest, paired device); a call that changes something is a write (lib/writes.ts). */
export async function rpc<T>(fn: string, body: unknown, timeoutMs = 8000): Promise<T | null> {
  if (!DEVICE_WRITES.test(fn) || fn === "device_live") return anonCall<T>(fn, body, timeoutMs);
  const end = beginWrite();
  const r = await anonCall<T>(fn, body, timeoutMs);
  end(r === null ? (lastRefusal ? `Not saved: ${lastRefusal}` : "Not saved. Check the connection") : null);
  return r;
}

async function anonCall<T>(fn: string, body: unknown, timeoutMs: number): Promise<T | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/${fn}`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: KEY },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    markNet(true);
    if (!res.ok) {
      lastRefusal = await res
        .json()
        .then((e: { message?: string }) => (typeof e?.message === "string" ? e.message : null))
        .catch(() => null);
      return null;
    }
    lastRefusal = null;
    return (await res.json()) as T;
  } catch {
    markNet(false);
    lastRefusal = null;
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Matches the database menu to the static one by English names (category + dish). */
export function matchLive(seed: Menu, live: LiveMenu): LiveOverlay {
  const byName = new Map<string, LiveItem>();
  for (const c of live.categories) for (const i of c.items) byName.set(`${norm(c.name.en)}|${norm(i.name.en)}`, i);
  const loose = new Map<string, LiveItem>();
  for (const c of live.categories) for (const i of c.items) if (!loose.has(norm(i.name.en))) loose.set(norm(i.name.en), i);
  const out: LiveOverlay = new Map();
  for (const c of seed.categories)
    for (const i of c.items) {
      const l = byName.get(`${norm(c.name.en)}|${norm(i.name.en)}`) ?? loose.get(norm(i.name.en));
      if (!l) continue;
      const lv = new Map(l.variants.map((v) => [norm(v.name.en), v]));
      const variants = new Map<string, { dbId: string; price: number }>();
      for (const v of i.variants) {
        const m = lv.get(norm(v.name.en));
        if (m) variants.set(v.id, { dbId: m.id, price: m.price });
      }
      const lo = new Map(l.modifierGroups.flatMap((g) => g.options).map((o) => [norm(o.name.en), o.id]));
      const options = new Map<string, string>();
      for (const g of i.modifierGroups)
        for (const o of g.options) {
          const m = lo.get(norm(o.name.en));
          if (m) options.set(o.id, m);
        }
      out.set(i.id, { dbId: l.id, price: l.price, soldOut: l.soldOut, variants, options });
    }
  return out;
}

/** The live overlay for a venue, or null when it has no database menu or the network fails. */
export async function fetchLive(seed: Menu): Promise<LiveOverlay | null> {
  if (!IN_DB.has(seed.venue.slug)) return null;
  const live = await rpc<LiveMenu | null>("guest_menu", { venue_slug: seed.venue.slug });
  if (!live?.categories?.length) return null;
  banks.set(seed.venue.slug, live.venue?.bank ?? null);
  return matchLive(seed, live);
}

/** The static menu with live prices. Sold-out dishes are returned separately for the stop-list. */
export function applyLive(menu: Menu, live: LiveOverlay | null): { menu: Menu; soldOut: string[] } {
  if (banks.has(menu.venue.slug)) menu = { ...menu, venue: { ...menu.venue, bank: banks.get(menu.venue.slug) ?? undefined } };
  if (!live?.size) return { menu, soldOut: [] };
  const soldOut: string[] = [];
  const categories = menu.categories.map((c) => ({
    ...c,
    items: c.items.map((i) => {
      const l = live.get(i.id);
      if (!l) return i;
      if (l.soldOut) soldOut.push(i.id);
      const variants = i.variants.map((v) => {
        const lv = l.variants.get(v.id);
        return lv && lv.price !== v.price ? { ...v, price: lv.price } : v;
      });
      const price = l.price;
      return price === i.price && variants.every((v, k) => v === i.variants[k]) ? i : { ...i, price, variants };
    }),
  }));
  return { menu: { ...menu, categories }, soldOut };
}

/**
 * Sends the cart to the database for the table behind `token`. Returns the
 * order id, or null when a line has no database match or the call fails.
 */
export async function sendLiveOrder(token: string, lines: CartLine[], live: LiveOverlay | null): Promise<string | null> {
  if (!live?.size || !/^[a-f0-9]{16,64}$/i.test(token)) return null;
  const out = [];
  for (const l of lines) {
    const d = live.get(l.itemId);
    if (!d) return null;
    const variantId = l.variantId ? d.variants.get(l.variantId)?.dbId : undefined;
    if (l.variantId && !variantId) return null;
    const optionIds = l.optionIds.map((o) => d.options.get(o)).filter((x): x is string => !!x);
    out.push({ itemId: d.dbId, variantId: variantId ?? null, optionIds, qty: l.qty, note: l.note ?? null });
  }
  return rpc<string>("guest_place_order", { table_token: token, lines: out });
}

/** The kitchen's state of what the guest ordered since `since` (guest_order_status). */
export type GuestOrderStatus = {
  orderId: string;
  stage: number;
  /** The table's first QR order waits until a waiter confirms the guest is there (Q9). */
  waiting?: boolean;
  total: number;
  done: number;
  started: number;
  readyAt: string | null;
  items: { id: string; name: Record<string, string>; qty: number; state: string; cancelled: boolean; reason: string | null; at: string }[];
};

/** Reads the progress of the guest's order; null when offline or the QR stopped working. */
export function guestOrderStatus(token: string, since: number): Promise<GuestOrderStatus | null> {
  return rpc<GuestOrderStatus>("guest_order_status", { table_token: token, since: new Date(since).toISOString() }, 6000);
}

/**
 * The guest asks for a VAT e-invoice for their company (guest_request_invoice).
 * It waits as a draft until the bill is paid, then joins the e-invoice queue.
 * Without a table token (demo, menu opened by link) nothing is sent.
 */
export async function requestInvoice(buyer: { name: string; taxCode: string; email: string }): Promise<boolean> {
  const token = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("t");
  if (!token || !/^[a-f0-9]{16,64}$/i.test(token)) return false;
  const r = await rpc<{ ok: boolean }>("guest_request_invoice", { table_token: token, buyer });
  return !!r?.ok;
}
