"use client";

import type { Menu } from "@yanyin/domain";
import { useEffect, useRef } from "react";
import { authRpc, failed, type VenueAccess } from "./auth";
import { gamesStore, normGames, type Games } from "./games";
import { rpc } from "./live-menu";
import { menuEdits, type MenuEdits } from "./menu-edits";
import { createStore } from "./store";
import { beginWrite } from "./writes";

/*
 * One venue, every screen (ADR-033). The owner's console saves the menu edits
 * and the games to the database; the guest menu, the waiter's phone and the
 * station screens pull them (on open, every 30 s and when the screen comes
 * back) into the same local stores they already read. So a price, a photo, a
 * hidden dish or a turned-off game reaches every phone within half a minute,
 * and the screens keep working from the last copy when the network drops.
 */

export type VenueStatus = "open" | "paused" | "closed";
type Remote = { locationId: string; status: VenueStatus; menu: { version: number; edits: MenuEdits } | null; games: unknown };

const statusStores = new Map<string, ReturnType<typeof createStore<VenueStatus>>>();
export const venueStatus = (slug: string) => {
  let s = statusStores.get(slug);
  if (!s) {
    s = createStore<VenueStatus>(`yanyin:venue-status:${slug}`, "open");
    statusStores.set(slug, s);
  }
  return s;
};
const versionStore = (slug: string) => createStore<number>(`yanyin:menu-ver:${slug}`, 0);

const EMPTY: MenuEdits = { items: {}, added: [], order: {} };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Pulls the venue's saved menu, games and status into this phone. `replace`: also clear what the server does not have (the console). */
export async function pullVenue(slug: string, replace = false): Promise<Remote | null> {
  const r = await rpc<Remote | null>("guest_venue", { venue_slug: slug });
  if (!r) return null;
  if (venueStatus(slug).get() !== r.status) venueStatus(slug).set(r.status);
  const ver = versionStore(slug);
  const edits = menuEdits(slug);
  if (r.menu) {
    if ((replace || r.menu.version !== ver.get()) && !same(edits.get(), r.menu.edits)) edits.set({ ...EMPTY, ...r.menu.edits });
    ver.set(r.menu.version);
  } else if (replace && r.status === "open") {
    if (!same(edits.get(), EMPTY)) edits.set(EMPTY);
    ver.set(0);
  }
  const games = normGames(r.games);
  if (!same(gamesStore(slug).get(), games) && (replace || r.games)) gamesStore(slug).set(games);
  return r;
}

/** Guest, waiter and station screens: keep this venue's menu, games and status fresh. */
export function useVenuePull(slug: string, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const pull = () => alive && void pullVenue(slug);
    pull();
    const t = setInterval(pull, 30_000);
    const onShow = () => document.visibilityState === "visible" && pull();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", pull);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", pull);
    };
  }, [slug, enabled]);
}

/** Photos that live only in this browser (a file just picked) cannot be published. */
function publishable(e: MenuEdits): MenuEdits {
  const web = (p?: string) => (p && /^https:\/\//.test(p) ? p : undefined);
  const items = Object.fromEntries(
    Object.entries(e.items).map(([id, x]) => {
      if (!x.photo && !x.photos) return [id, x];
      const photos = x.photos?.map(web).filter((p): p is string => !!p);
      const rest = { ...x };
      delete rest.photo;
      delete rest.photos;
      return [id, { ...rest, ...(web(x.photo) ? { photo: x.photo } : {}), ...(photos?.length ? { photos } : {}) }];
    }),
  );
  const added = e.added.map((n) => {
    const photos = n.photos?.map(web).filter((p): p is string => !!p);
    const rest = { ...n };
    delete rest.photo;
    delete rest.photos;
    return { ...rest, ...(web(n.photo) ? { photo: n.photo } : {}), ...(photos?.length ? { photos } : {}) };
  });
  return { ...e, items, added };
}

/** English names and roles of the app's categories, so the server files new dishes in the right one. */
function catNames(menu: Menu, e: MenuEdits) {
  const out: Record<string, { en: string; ru?: string; role: string }> = {};
  for (const c of menu.categories) out[c.id] = { en: c.name.en ?? "", ru: c.name.ru, role: c.role };
  for (const c of e.addedCats ?? []) out[c.id] = { en: c.name.en ?? c.name.ru ?? "", ru: c.name.ru, role: c.role };
  return out;
}

export type SyncState = "idle" | "saving" | "saved" | "error";
export const menuSyncState = createStore<SyncState>("yanyin:menu-sync", "idle");

/**
 * The console: on sign-in it loads the venue's saved menu and games, then
 * saves every change (a second after the last edit). Only for people who may
 * edit the menu; without a session nothing leaves this browser (the demo).
 */
export function useMenuPublish(menu: Menu, venue: VenueAccess | null, onError: (text: string) => void) {
  const slug = menu.venue.slug;
  const ready = useRef(false);
  const lastSent = useRef<string>("");
  const lastGames = useRef<string>("");
  const fail = useRef(onError);
  useEffect(() => {
    fail.current = onError;
  });
  const canEdit = !!venue && venue.slug === slug && (venue.roles.includes("owner") || (venue.perms ?? []).includes("menu.edit"));

  useEffect(() => {
    if (!canEdit || !venue) return;
    let alive = true;
    ready.current = false;
    void pullVenue(slug, true).then((r) => {
      if (!alive) return;
      lastSent.current = JSON.stringify(publishable(menuEdits(slug).get()));
      lastGames.current = JSON.stringify(gamesStore(slug).get());
      ready.current = true;
      if (!r) fail.current("Not loaded from the server. Check the connection");
    });
    let t: ReturnType<typeof setTimeout> | undefined;
    let g: ReturnType<typeof setTimeout> | undefined;
    // Each change is a write (lib/writes.ts) from the moment it is made: the
    // notice on screen waits for the database before it shows a tick.
    let menuEnds: ((e: string | null) => void)[] = [];
    let gameEnds: ((e: string | null) => void)[] = [];
    const settle = (ends: ((e: string | null) => void)[], e: string | null) =>
      ends.forEach((f) => f(e && e === "No connection" ? "Not saved. Check the connection" : e));
    const saveMenu = () => {
      if (!ready.current) return;
      menuEnds.push(beginWrite());
      clearTimeout(t);
      t = setTimeout(async () => {
        const ends = menuEnds;
        menuEnds = [];
        const doc = publishable(menuEdits(slug).get());
        const raw = JSON.stringify(doc);
        if (raw === lastSent.current) return settle(ends, null);
        menuSyncState.set("saving");
        const r = await authRpc<number>("hq_save_menu", { location: venue.locationId, edits: doc, cats: catNames(menu, doc) });
        if (failed(r)) {
          menuSyncState.set("error");
          return settle(ends, r.error);
        }
        lastSent.current = raw;
        versionStore(slug).set(r);
        menuSyncState.set("saved");
        settle(ends, null);
      }, 1000);
    };
    const saveGames = () => {
      if (!ready.current) return;
      gameEnds.push(beginWrite());
      clearTimeout(g);
      g = setTimeout(async () => {
        const ends = gameEnds;
        gameEnds = [];
        const doc = normGames(gamesStore(slug).get());
        const raw = JSON.stringify(doc);
        if (raw === lastGames.current) return settle(ends, null);
        const r = await authRpc<Games>("hq_save_games", { location: venue.locationId, games: doc });
        if (failed(r)) return settle(ends, r.error);
        lastGames.current = raw;
        settle(ends, null);
      }, 700);
    };
    const mk = `store:yanyin:menu-edits:${slug}`;
    const gk = `store:yanyin:games:${slug}`;
    window.addEventListener(mk, saveMenu);
    window.addEventListener(gk, saveGames);
    return () => {
      alive = false;
      clearTimeout(t);
      clearTimeout(g);
      settle([...menuEnds, ...gameEnds], "Not saved: the page changed before saving");
      window.removeEventListener(mk, saveMenu);
      window.removeEventListener(gk, saveGames);
    };
  }, [canEdit, venue, slug, menu]);
  return canEdit;
}


/** The real venue the console is signed in to (null in the demo); the dish editor uploads photos there. */
export const cloudVenue = createStore<VenueAccess | null>("yanyin:cloud-venue", null);
