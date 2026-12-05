"use client";

import { useSyncExternalStore } from "react";
import { LIVE } from "./live";

/*
 * A small shared store: one value in this browser's storage, read with
 * useSyncExternalStore, so every open screen sees a change at once, in this
 * tab and in the others. In a demo build that is all. On a live console site
 * (ADR-035) a store created with `sync` starts empty (or from `live`), keeps
 * its value under a "live:" key and is a copy of a document in the database:
 * lib/cloud-docs.ts pulls the documents in and pushes every local change out.
 */
export type SyncScope = "venue" | "platform";
type Opts<T> = { sync?: SyncScope; live?: T };
type Doc = { scope: SyncScope; apply: (v: unknown) => void };

/** Synced stores by document key ("venue-settings", "stock"...). */
export const syncedDocs = new Map<string, Doc>();
/** The last values pulled from the database, for stores created after the pull. */
export const pulledDocs = new Map<string, unknown>();
let pushHook: ((key: string, scope: SyncScope, value: unknown) => void) | null =
  null;
export const onLocalChange = (f: typeof pushHook) => {
  pushHook = f;
};
export const docKey = (key: string) => key.replace(/^yanyin:/, "");

export function createStore<T>(
  baseKey: string,
  demoSeed: T,
  opts: Opts<T> = {},
) {
  const synced = LIVE && !!opts.sync;
  const liveSeed = LIVE && (synced || opts.live !== undefined);
  const key = liveSeed ? `live:${baseKey}` : baseKey;
  const seed: T = !liveSeed
    ? demoSeed
    : opts.live !== undefined
      ? opts.live
      : Array.isArray(demoSeed)
        ? ([] as T)
        : demoSeed;
  const event = `store:${baseKey}`;
  let cache: { raw: string | null; value: T } = { raw: null, value: seed };
  const get = (): T => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return seed;
    }
    if (raw !== cache.raw) {
      let value = seed;
      try {
        if (raw) value = JSON.parse(raw) as T;
      } catch {
        /* a broken value falls back to the seed */
      }
      cache = { raw, value };
    }
    return cache.value;
  };
  const subscribe = (f: () => void) => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) f();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(event, f);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(event, f);
    };
  };
  const write = (value: T) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* not saved; this screen still shows it */
    }
    window.dispatchEvent(new Event(event));
  };
  const set = (next: T | ((cur: T) => T)) => {
    const value =
      typeof next === "function" ? (next as (cur: T) => T)(get()) : next;
    write(value);
    if (synced) pushHook?.(docKey(baseKey), opts.sync!, value);
  };
  if (synced) {
    const doc = docKey(baseKey);
    syncedDocs.set(doc, { scope: opts.sync!, apply: (v) => write(v as T) });
    if (pulledDocs.has(doc) && typeof window !== "undefined")
      write(pulledDocs.get(doc) as T);
  }
  const use = () => useSyncExternalStore(subscribe, get, () => seed);
  return { use, get, set };
}

/*
 * A store that follows a value read from the database (the live floor,
 * lib/hq-floor-live.ts): a change made on this screen holds until the next
 * read brings the database's state. Kept in memory only.
 */
type Store<T> = { use: () => T; get: () => T; set: (next: T | ((cur: T) => T)) => void };
const follows: Record<string, { base: unknown; value: unknown; subs: Set<() => void> }> = {};
export function follow<T>(key: string, base: T): Store<T> {
  const f = (follows[key] ??= { base, value: base, subs: new Set() });
  if (f.base !== base) {
    f.base = base;
    f.value = base;
    queueMicrotask(() => f.subs.forEach((s) => s()));
  }
  const get = () => f.value as T;
  const subscribe = (cb: () => void) => {
    f.subs.add(cb);
    return () => void f.subs.delete(cb);
  };
  const set = (next: T | ((cur: T) => T)) => {
    f.value = typeof next === "function" ? (next as (c: T) => T)(get()) : next;
    f.subs.forEach((s) => s());
  };
  return { get, set, use: () => useSyncExternalStore(subscribe, get, get) };
}
