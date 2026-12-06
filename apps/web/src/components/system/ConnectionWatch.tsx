"use client";

import { Check, LoaderCircle, WifiOff } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { netStore, watchNet, WATCH } from "@/lib/connection";
import { peerState, setPeers, usePeers } from "@/lib/pulse";
import { listDevices } from "@/lib/live-ops";
import { haptic } from "@/lib/haptics";
import { CrewPrefsProvider, useTr } from "@/components/crew/prefs";

/*
 * Connection watch on every working site (ADR-039), above every screen:
 * - this device lost the server: an orange pill "No connection ·
 *   reconnecting…" stays until it is back, then a green "Connection
 *   restored" for a moment;
 * - another device of the venue that was awake went silent: a pill with its
 *   name. Phones and tablets show the station tablets (orders may not reach
 *   them); hq shows every device. A device that went to sleep is not an alarm.
 * The demo builds never show it.
 */

const SURFACE = process.env.NEXT_PUBLIC_SURFACE;

const noop = () => () => {};
export function ConnectionWatch() {
  // Rendered only after the page is up, so the server's HTML never differs.
  const ready = useSyncExternalStore(noop, () => true, () => false);
  if (!WATCH || SURFACE === "menu" || !ready) return null;
  return (
    <CrewPrefsProvider>
      <Watch />
    </CrewPrefsProvider>
  );
}

function Watch() {
  const tr = useTr();
  const net = netStore.use();
  const { now, peers } = usePeers();
  const [back, setBack] = useState<string[]>([]);
  const [fading, setFading] = useState(false);
  // A blip shorter than 2.5 s is not news: the orange pill shows only when the loss lasts.
  const [longOff, setLongOff] = useState(false);
  const wasOff = useRef(false);
  const wasLost = useRef(new Map<string, string>());

  useEffect(() => watchNet(), []);

  // hq has no pulse of its own: it reads the venue's devices every 20 s.
  useEffect(() => {
    if (SURFACE !== "hq") return;
    let alive = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void listDevices().then((list) => {
        if (alive && list.length) setPeers(list, list[0].now);
      });
    };
    read();
    const every = setInterval(read, 20_000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, []);

  const offline = net === "offline";
  useEffect(() => {
    if (!offline) {
      queueMicrotask(() => setLongOff(false));
      return;
    }
    const t = setTimeout(() => setLongOff(true), 2500);
    return () => clearTimeout(t);
  }, [offline]);
  const watched = peers.filter((p) => SURFACE === "hq" || p.kind === "station");
  // While this device is offline its picture of the others is old: say nothing about them.
  const lost = offline ? [] : watched.filter((p) => peerState(p, now) === "lost");

  // Transitions: this device back online, a lost device back.
  useEffect(() => {
    const done: string[] = [];
    if (wasOff.current && !offline) done.push(tr("Connection restored"));
    if (longOff && !wasOff.current) haptic("light");
    // Only a loss the person saw gets a "restored".
    wasOff.current = offline && longOff ? true : offline ? wasOff.current : false;
    if (!offline) {
      const nowLost = new Map(lost.map((p) => [p.id, p.name]));
      for (const [id, name] of wasLost.current) if (!nowLost.has(id) && watched.some((p) => p.id === id)) done.push(tr("{name} is back online", { name }));
      if ([...nowLost.keys()].some((id) => !wasLost.current.has(id))) haptic("light");
      wasLost.current = nowLost;
    }
    if (done.length) queueMicrotask(() => setBack(done));
    // The lists are derived from `now`, `peers` and `net`; the effect follows them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, longOff, now, peers]);

  // The green pill fades out on its own timer. (It used to share the effect above,
  // which re-ran every second, so the timer never fired and the pill stayed.)
  useEffect(() => {
    if (!back.length) return;
    queueMicrotask(() => setFading(false));
    const fade = setTimeout(() => setFading(true), 2200);
    const gone = setTimeout(() => setBack([]), 2600);
    return () => {
      clearTimeout(fade);
      clearTimeout(gone);
    };
  }, [back]);

  const showOff = offline && longOff;
  if (!showOff && !lost.length && !back.length) return null;
  const shown = lost.slice(0, 3);
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-[200] flex flex-col items-center gap-1.5 px-4"
      style={{ paddingTop: "max(env(safe-area-inset-top), 8px)" }}
    >
      {showOff && (
        <Pill tone="orange" icon={<LoaderCircle size={15} strokeWidth={2.6} className="animate-spin" />}>
          {tr("No connection · reconnecting…")}
        </Pill>
      )}
      {shown.map((p) => (
        <Pill key={p.id} tone="orange" icon={<WifiOff size={15} strokeWidth={2.6} />}>
          {p.kind === "station" ? tr("{name}: no connection, orders may not get through", { name: p.name }) : tr("{name}: no connection", { name: p.name })}
        </Pill>
      ))}
      {lost.length > shown.length && <Pill tone="orange">{tr("+{n} more without connection", { n: lost.length - shown.length })}</Pill>}
      {back.map((t) => (
        <Pill key={t} tone="green" fading={fading} icon={<Check size={15} strokeWidth={3} />}>
          {t}
        </Pill>
      ))}
    </div>
  );
}

function Pill({ tone, icon, fading, children }: { tone: "orange" | "green"; icon?: React.ReactNode; fading?: boolean; children: React.ReactNode }) {
  return (
    <div
      className={`animate-rise transition-[opacity,translate] duration-300 ${fading ? "-translate-y-2 opacity-0" : ""} flex max-w-[440px] items-center gap-2 rounded-full px-4 py-2 text-[13.5px] leading-tight font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.18)] ${
        tone === "orange" ? "bg-[#ff8a3d]" : "bg-[#22c55e]"
      }`}
    >
      {icon}
      <span className="min-w-0">{children}</span>
    </div>
  );
}
