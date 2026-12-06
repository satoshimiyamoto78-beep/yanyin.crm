"use client";

import { createStore } from "./store";

/*
 * Connection watch (ADR-039). Every working site knows at every moment
 * whether it reaches the server:
 * - the browser's own online/offline events;
 * - every call to the server reports how it went (lib/auth.ts, lib/live-menu.ts);
 * - when nothing was heard for 20 s, a tiny check asks the server;
 * - while the connection is lost, the check repeats every 4 s, so the
 *   screen says "reconnecting" and recovers on its own the moment it can.
 * The demo builds (artifacts) never watch: they have no server to reach.
 */

export type Net = "online" | "offline";
export const netStore = createStore<Net>("yanyin:net", "online");

const SB = "https://jsakozxrtxoekbyuufcv.supabase.co";
const KEY = "sb_publishable_E16DoK8cDJZVDR8EvYZLUQ_oePz2uoj";
export const WATCH = process.env.NEXT_PUBLIC_SPLIT === "1";

let lastOk = Date.now();
let fails = 0;

/** A call reached the server (true) or could not (false). Two misses in a row mean offline. */
export function markNet(ok: boolean) {
  if (!WATCH) return;
  if (ok) {
    lastOk = Date.now();
    fails = 0;
    if (netStore.get() !== "online") netStore.set("online");
  } else if (++fails >= 2 || navigator.onLine === false) {
    if (netStore.get() !== "offline") netStore.set("offline");
  }
}

async function ping() {
  if (navigator.onLine === false) return markNet(false), markNet(false);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(`${SB}/auth/v1/health`, { headers: { apikey: KEY }, signal: ctl.signal, cache: "no-store" });
    markNet(r.status > 0);
  } catch {
    markNet(false);
  } finally {
    clearTimeout(t);
  }
}

let started = false;
/** Start watching (once per page). */
export function watchNet() {
  if (!WATCH || started) return;
  started = true;
  if (netStore.get() !== "online") netStore.set("online");
  window.addEventListener("offline", () => {
    fails = 2;
    netStore.set("offline");
  });
  window.addEventListener("online", () => void ping());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void ping();
  });
  const tick = () => {
    const off = netStore.get() === "offline";
    if (document.visibilityState === "visible" && (off || Date.now() - lastOk > 20_000)) void ping();
    setTimeout(tick, off ? 4000 : 5000);
  };
  setTimeout(tick, 4000);
}
