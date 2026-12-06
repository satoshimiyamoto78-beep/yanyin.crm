"use client";

import { useSyncExternalStore } from "react";
import { BASE, KEY } from "./live-menu";
import { markNet } from "./connection";

/*
 * Device pulse (ADR-039). A paired phone or tablet tells the server "I am
 * here" every 12 s while its screen is on, and "asleep" when the screen goes
 * off. Each answer lists the other devices of the venue, so every device
 * (and hq) sees at once which one went silent. A device that said "asleep"
 * is not an alarm: a waiter's phone in a pocket is normal. Only a device
 * that was awake and then stopped answering is "lost".
 */

export type Peer = { id: string; name: string; kind: "floor" | "station"; userId: string | null; awake: boolean; pulseAt: string | null };
export type PeerState = "online" | "asleep" | "lost";

/** Silent for this long while awake = lost (three missed pulses and a margin). */
export const LOST_AFTER = 40_000;

export function peerState(p: { awake: boolean; pulseAt: string | null }, now: number): PeerState {
  if (!p.awake || !p.pulseAt) return "asleep";
  return now - Date.parse(p.pulseAt) > LOST_AFTER ? "lost" : "online";
}

/* A tiny in-memory store: who is around, as of the server's clock. */
type Snap = { now: number; peers: Peer[] };
let snap: Snap = { now: 0, peers: [] };
const subs = new Set<() => void>();
export function setPeers(peers: Peer[], serverNow: string | number) {
  snap = { now: typeof serverNow === "number" ? serverNow : Date.parse(serverNow), peers };
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const usePeers = () => useSyncExternalStore(subscribe, () => snap, () => snap);

function send(token: string, state: "awake" | "asleep") {
  return fetch(`${BASE}/device_pulse`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: KEY },
    body: JSON.stringify({ device_token: token, state }),
    // "asleep" is sent while the page hides: keepalive lets it leave anyway.
    keepalive: state === "asleep",
  });
}

/** Start pulsing for this device; returns the stop function. */
export function startPulse(token: string) {
  let stopped = false;
  const beat = async () => {
    if (stopped || document.visibilityState !== "visible") return;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(`${BASE}/device_pulse`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: KEY },
        body: JSON.stringify({ device_token: token, state: "awake" }),
        signal: ctl.signal,
      });
      markNet(true);
      if (res.ok) {
        const r = (await res.json()) as { now: string; peers: Peer[] };
        if (!stopped) setPeers(r.peers, r.now);
      }
    } catch {
      markNet(false);
    } finally {
      clearTimeout(t);
    }
  };
  const sleep = () => void send(token, "asleep").catch(() => {});
  const onVis = () => (document.visibilityState === "visible" ? void beat() : sleep());
  void beat();
  const every = setInterval(() => void beat(), 12_000);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pagehide", sleep);
  return () => {
    stopped = true;
    clearInterval(every);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pagehide", sleep);
  };
}
