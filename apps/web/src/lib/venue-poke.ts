"use client";

import { KEY } from "./live-menu";

/*
 * Realtime poke (ADR-049). The database broadcasts an empty "poke" on topic
 * venue:<location id> whenever the venue's orders, dishes or payments change.
 * One socket per device listens; a poke makes every reader pull at once
 * (a delta read), and while the socket is up the timers slow down to a
 * fallback every 30–60 s. Without the socket the timers keep their old pace.
 */

const WS = `wss://jsakozxrtxoekbyuufcv.supabase.co/realtime/v1/websocket?apikey=${KEY}&vsn=1.0.0`;

let venue: string | null = null;
let ws: WebSocket | null = null;
let up = false;
let ref = 0;
let beat: ReturnType<typeof setInterval> | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let wait = 1000;
const subs = new Set<() => void>();

const topic = () => `realtime:venue:${venue}`;
const send = (event: string, payload: object, t = topic()) => {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref) }));
};

function close() {
  up = false;
  clearInterval(beat);
  clearTimeout(retry);
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  ws = null;
}

function open() {
  if (!venue || !subs.size || typeof WebSocket === "undefined") return;
  close();
  const s = new WebSocket(WS);
  ws = s;
  s.onopen = () => {
    send("phx_join", { config: { broadcast: { self: false }, presence: { key: "" }, private: false } });
    beat = setInterval(() => send("heartbeat", {}, "phoenix"), 25_000);
  };
  s.onmessage = (m) => {
    let msg: { event?: string; payload?: { status?: string; event?: string } };
    try {
      msg = JSON.parse(String(m.data));
    } catch {
      return;
    }
    if (msg.event === "phx_reply" && msg.payload?.status === "ok") {
      if (!up) {
        up = true;
        wait = 1000;
        // Joined (or back after a drop): catch up on anything missed.
        subs.forEach((f) => f());
      }
    } else if (msg.event === "broadcast" && msg.payload?.event === "poke") subs.forEach((f) => f());
  };
  s.onclose = () => {
    up = false;
    clearInterval(beat);
    retry = setTimeout(open, wait);
    wait = Math.min(wait * 2, 30_000);
  };
}

/** The venue this device belongs to; set by the first device read. */
export function setPokeVenue(id: string) {
  if (id === venue) return;
  venue = id;
  open();
}

/** Whether pokes are arriving now. */
export const pokeUp = () => up;

/** Call `f` on every poke; returns the unsubscribe. */
export function onPoke(f: () => void) {
  subs.add(f);
  if (subs.size === 1) open();
  return () => {
    subs.delete(f);
    if (!subs.size) close();
  };
}

/**
 * Run `pull` on pokes (debounced) and on a timer: every `fast` ms without the
 * socket, at most every `slow` ms while pokes arrive. Returns the stop function.
 */
export function pollWithPoke(pull: () => void, fast: number, slow: number) {
  let last = Date.now();
  let soon: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    last = Date.now();
    pull();
  };
  const tick = setInterval(() => {
    if (!up || Date.now() - last >= slow) run();
  }, fast);
  const off = onPoke(() => {
    clearTimeout(soon);
    soon = setTimeout(run, 300);
  });
  return () => {
    clearInterval(tick);
    clearTimeout(soon);
    off();
  };
}
