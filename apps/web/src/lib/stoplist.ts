"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Menu } from "@yanyin/domain";
import { fetchLive, rpc } from "./live-menu";

/*
 * The stop-list: dishes that ran out. One list per venue in the database
 * (ADR-040): the station, the waiter, hq and the stock itself (an ingredient
 * at zero) write it, and every screen reads it every few seconds, the guest
 * menu too. This module keeps a copy on the device so the screens hide those
 * dishes at once, even in another tab (the storage event), and works the same
 * in the demo builds, where there is no database.
 */
const KEY = "yanyin:stoplist";
const EVENT = "yanyin:stoplist";
const EMPTY: string[] = [];
let cache: { raw: string | null; ids: string[] } = { raw: null, ids: EMPTY };

function read(): string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== cache.raw) {
    let ids = EMPTY;
    try {
      ids = raw ? (JSON.parse(raw) as string[]) : EMPTY;
    } catch {
      /* broken value: treat as empty */
    }
    cache = { raw, ids };
  }
  return cache.ids;
}

function subscribe(f: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) f();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, f);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, f);
  };
}

/** Ids of dishes that ran out right now. */
export function useStopList(): string[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

function keep(ids: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* not saved */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Writes one dish to the venue's list in the database; set by the screen that may change it. */
type Writer = (dbId: string, stopped: boolean) => Promise<unknown>;
const link: { toDb: Map<string, string>; fromDb: Map<string, string>; write: Writer | null } = {
  toDb: new Map(),
  fromDb: new Map(),
  write: null,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A paired phone or tablet writes with its token, and names the person working on it when it knows. */
export function deviceStopWriter(token: () => string | null, person?: () => string | null): Writer {
  return (item, stopped) => {
    const t = token();
    if (!t) return Promise.resolve(null);
    const who = person?.() ?? null;
    return rpc("device_stop", { device_token: t, item, stopped, waiter: who && UUID.test(who) ? who : null });
  };
}

/** Saves the stop-list, tells this tab's listeners and sends what changed to the venue's list. */
export function saveStopList(ids: string[]) {
  const before = read();
  keep(ids);
  if (!link.write) return;
  for (const id of ids) if (!before.includes(id) && link.toDb.has(id)) void link.write(link.toDb.get(id)!, true);
  for (const id of before) if (!ids.includes(id) && link.toDb.has(id)) void link.write(link.toDb.get(id)!, false);
}

/**
 * Keeps this device's stop-list in step with the venue's list in the
 * database: reads it every 8 s while the screen is on and when it comes back.
 * `write` is how this screen changes it (a device token, or hq's session);
 * without it the screen only reads (the guest menu). Venues without a
 * database menu (the demo) keep the local list only.
 */
export function useStopSync(menu: Menu, write?: Writer | null) {
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const pull = async () => {
      if (!alive || document.visibilityState === "hidden" || !link.fromDb.size) return;
      const db = await rpc<string[]>("venue_stop", { venue_slug: menu.venue.slug }, 6000);
      if (!alive || !Array.isArray(db)) return;
      const cur = read();
      // Dishes the database knows follow the database; others (demo-only) stay as they are.
      const next = [...cur.filter((id) => !link.toDb.has(id)), ...db.map((d) => link.fromDb.get(d)).filter((x): x is string => !!x)];
      if (next.length !== cur.length || next.some((id) => !cur.includes(id))) keep([...new Set(next)]);
    };
    void fetchLive(menu).then((live) => {
      if (!alive || !live?.size) return;
      link.toDb = new Map([...live].map(([seed, d]) => [seed, d.dbId]));
      link.fromDb = new Map([...live].map(([seed, d]) => [d.dbId, seed]));
      link.write = write ?? null;
      void pull();
      timer = setInterval(pull, 8000);
    });
    document.addEventListener("visibilitychange", pull);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", pull);
      if (link.write === write) link.write = null;
    };
  }, [menu, write]);
}

/** The menu without dishes that ran out; empty categories drop out too. */
export function withoutStopped(menu: Menu, stop: string[]): Menu {
  if (!stop.length) return menu;
  const categories = menu.categories.map((c) => ({ ...c, items: c.items.filter((i) => !stop.includes(i.id)) })).filter((c) => c.items.length);
  return { ...menu, categories };
}
