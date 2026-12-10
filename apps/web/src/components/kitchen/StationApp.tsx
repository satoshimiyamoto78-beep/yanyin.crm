"use client";

import { pollWithPoke } from "@/lib/venue-poke";
import { useBackNav } from "@/components/system/BackNav";
import { honest } from "@/components/system/honest";

import { useVenuePull } from "@/lib/venue-sync";
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronDown,
  ClipboardCheck,
  History,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  advanceTicket,
  allItems,
  checklistProgress,
  type ChecklistRun,
  type I18nText,
  type Menu,
  type Station,
} from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { logAction } from "@/lib/demo-settings";
import { kdsLiveStore, stationChanged } from "@/lib/live-sync";
import { deviceToken, fetchStation, forgetDevice, markStation } from "@/lib/live-station";
import { PersonPic } from "@/components/system/PersonPic";
import { deviceStopWriter, saveStopList, useStopList, useStopSync } from "@/lib/stoplist";
import { TEAM } from "@/lib/demo-team";
import {
  BAR_CHECKLIST,
  BAR_RUN,
  demoKitchen,
  KITCHEN_CHECKLIST,
  KITCHEN_RUN,
  VENUE_STATIONS,
  venueStation,
  type KdsLine,
  type KdsOrder,
  live,
} from "@/lib/demo-kitchen";
import {
  Island,
  startLoading,
  Reveal,
  type IslandNotice,
} from "@/components/guest/motion";
import { Sheet } from "@/components/guest/ui";
import { ArtScene, ArtTile } from "@/components/system/Art";
import { DishInfo, Picker } from "./KdsParts";
import { Board } from "./Board";
import { NorthSky } from "@/components/system/NorthSky";
import { BrandQr, OfflineBar, PinPad } from "@/components/system/Kit";
import { ThemeToggle } from "@/components/system/ThemeToggle";
import { ChecklistPage } from "@/components/crew/Checklist";
import {
  CrewPrefsProvider,
  useDish,
  useLocale,
  useTr,
} from "@/components/crew/prefs";

/*
 * yanyin.kitchen: one screen per station on a wall tablet (bar, hot kitchen,
 * cold kitchen). The whole station works one shared queue (ADR-014): orders
 * by table, oldest first, each line tapped through new → making → ready.
 * Age is shown by a live timer, colour and an icon, never colour alone. When
 * a table's lines for this station are ready it moves to "Ready to serve" and
 * its waiter is notified. Dark by default, big type, no typing in the flow.
 */

/* ---------------------------------------------------------------- Demo clock */

/** A tablet paired to a real venue (ADR-032) runs on the real time; the demo starts at 12:45. */
const REAL = (() => {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).has("d") || !!localStorage.getItem("yanyin:device");
  } catch {
    return false;
  }
})();
const START = REAL
  ? (() => {
      const d = new Date();
      return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    })()
  : 12 * 3600 + 45 * 60;
/** The demo pairing code the admin console shows for a new station tablet. */
export const PAIR_CODE = "4827";
const clock = (() => {
  let now = START;
  let t0 = 0;
  const subs = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    get: () => now,
    /** The demo time of a real moment (epoch ms), once the clock runs. */
    at: (ms: number) => (t0 ? START + Math.floor((ms - t0) / 1000) : START),
    subscribe: (f: () => void) => {
      subs.add(f);
      if (!timer) {
        t0 = Date.now() - (now - START) * 1000;
        timer = setInterval(() => {
          now = START + Math.floor((Date.now() - t0) / 1000);
          subs.forEach((s) => s());
        }, 1000);
      }
      return () => {
        subs.delete(f);
        if (!subs.size && timer) {
          clearInterval(timer);
          timer = undefined;
        }
      };
    },
  };
})();
const useClock = () =>
  useSyncExternalStore(clock.subscribe, clock.get, () => START);
const hhmm = (s: number) =>
  `${String(Math.floor(s / 3600) % 24).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
const secOf = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60;
};
/** Minutes waiting: under 8 fine, 8–15 getting long, 15+ late. */
const ageTone = (min: number) =>
  min >= 15 ? "late" : min >= 8 ? "long" : "ok";

/* ---------------------------------------------------------------- Storage */

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* not saved, still works */
  }
};

/** A short soft chime for a new order (Web Audio, no files). */
function chime() {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.12);
      g.gain.exponentialRampToValueAtTime(
        0.2,
        ctx.currentTime + i * 0.12 + 0.02,
      );
      g.gain.exponentialRampToValueAtTime(
        0.0001,
        ctx.currentTime + i * 0.12 + 0.35,
      );
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.12);
      o.stop(ctx.currentTime + i * 0.12 + 0.4);
    });
    setTimeout(() => ctx.close(), 900);
  } catch {
    /* no audio: the card still flashes */
  }
}

/* ---------------------------------------------------------------- App */

/** Tickets finished earlier in the shift (demo): table, waiter, in, out, dishes. */
const HISTORY = [
  { table: 3, waiter: "linh", at: "10:42", done: "10:51", n: 4, voided: 0 },
  { table: 8, waiter: "minh", at: "11:05", done: "11:22", n: 6, voided: 1 },
  { table: 1, waiter: "linh", at: "11:30", done: "11:38", n: 2, voided: 0 },
  { table: 6, waiter: "an", at: "11:52", done: "12:04", n: 5, voided: 0 },
  { table: 11, waiter: "minh", at: "12:10", done: "12:19", n: 3, voided: 0 },
];
/** The station tablet changes the venue's stop-list with its own pairing. */
const STOP_WRITE = deviceStopWriter(() => deviceToken());

export function StationApp({ menu }: { menu: Menu }) {
  return (
    <CrewPrefsProvider>
      <Screen menu={menu} />
    </CrewPrefsProvider>
  );
}

function Screen({ menu }: { menu: Menu }) {
  useStopSync(menu, STOP_WRITE);
  // Dish names follow the owner's saved menu.
  useVenuePull(menu.venue.slug);
  const tr = useTr();
  const locale = useLocale();
  const dish = useDish();
  // A wall tablet never leaves by one stray back (ADR-045).
  useBackNav({ atHome: true, goHome: () => {}, exitText: tr("Press back again to exit") });
  const [station, setStation] = useState<Station | null>(null);
  // A shared wall tablet signs in with a code from the admin console, not a personal login.
  const [paired, setPaired] = useState<boolean | null>(null);
  const [picking, setPicking] = useState(false);
  const [dark, setDark] = useState(true);
  const [sound, setSound] = useState(true);
  const stop = useStopList();
  const [sheet, setSheet] = useState<"stop" | "checklist" | "history" | null>(
    null,
  );
  const [runs, setRuns] = useState<Record<string, ChecklistRun>>({
    bar: BAR_RUN,
    kitchen: KITCHEN_RUN,
  });
  const demo = useMemo(() => demoKitchen(menu), [menu]);
  // A tablet paired to the venue works the real tickets from the database, not the demo queue.
  const [device, setDevice] = useState<string | null>(null);
  const [dbTickets, setDbTickets] = useState<KdsOrder[]>([]);
  const offlineRef = useRef(false);
  const [orders, setOrders] = useState<KdsOrder[]>(REAL ? [] : demo.orders);
  // Tickets sent by the waiters and the guests (live chain) join the demo queue.
  const liveTickets = kdsLiveStore.use();
  const all = [
    ...orders,
    ...dbTickets,
    ...liveTickets
      .filter((o) => !orders.some((x) => x.id === o.id))
      // Its age on this screen's clock: sent N minutes ago is N minutes old here too.
      .map((o) => (o.sentMs ? { ...o, at: hhmm(clock.at(o.sentMs)) } : o)),
  ];
  const [served, setServed] = useState<string[]>([]);
  // When each ticket reached the pass: the shift history and the average time.
  const [doneAt, setDoneAt] = useState<Record<string, string>>({});
  const [fresh, setFresh] = useState<string | null>(null);
  const [info2, setInfo2] = useState<string | null>(null);
  const [notice, setNotice] = useState<IslandNotice | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const soundRef = useRef(sound);
  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  // Changing the station from the header takes a history entry: back returns to the queue.
  useEffect(() => {
    if (!picking) return;
    try {
      history.pushState({ ...(history.state ?? {}), kdsPick: 1 }, "");
    } catch {}
    const onPop = () => setPicking(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [picking]);

  // Restore this tablet's station, theme, sound and the stop-list once.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- restore saved screen settings once on mount */
    setStation(read<Station | null>("yanyin:kds-station", null));
    // A cook or bartender on their own phone is signed in personally: no tablet pairing (kitchen.html?me=chef_dima).
    const personal = new URLSearchParams(window.location.search).get("me");
    const token = deviceToken();
    setDevice(token);
    setPaired(personal || token ? true : read("yanyin:kds-paired", false));
    if (personal && !read<Station | null>("yanyin:kds-station", null))
      setStation(personal.includes("bar") ? "bar" : "hot");
    setDark(read("yanyin:kds-dark", true));
    setSound(read("yanyin:kds-sound", true));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.dataset.scheme = "dark";
    else delete root.dataset.scheme;
  }, [dark]);

  const showNow = useCallback((n: IslandNotice) => {
    setNotice(n);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), n.transient ? 16_000 : 2800);
  }, []);
  // Honest notices (ADR-038): a tick only after the database confirms the change.
  const notify = useCallback((n: IslandNotice) => honest(showNow, tr)(n), [showNow, tr]);

  // The paired tablet reads the venue's open tickets every 4 seconds and when it wakes.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!device) return;
    let alive = true;
    const pull = async () => {
      if (document.visibilityState === "hidden") return;
      const next = await fetchStation(device, menu, (ms) => hhmm(clock.at(ms)));
      if (!alive) return;
      if (!next) {
        // Said once when the connection drops, not every 4 seconds.
        if (!offlineRef.current) notify({ title: tr("No connection"), text: tr("Tickets will update when the tablet is back online"), tone: "orange" });
        offlineRef.current = true;
        return;
      }
      offlineRef.current = false;
      const seen = known.current;
      const added = seen ? next.filter((o) => !seen.has(o.id)) : [];
      known.current = new Set(next.map((o) => o.id));
      setDbTickets(next);
      if (added.length) {
        setFresh(added[added.length - 1]!.id);
        if (soundRef.current) chime();
        haptic("light");
      }
    };
    void pull();
    // A realtime poke pulls at once; the timer is the fallback (ADR-049).
    const stopPoll = pollWithPoke(() => void pull(), 4000, 30_000);
    document.addEventListener("visibilitychange", pull);
    return () => {
      alive = false;
      stopPoll();
      document.removeEventListener("visibilitychange", pull);
    };
  }, [device, menu, notify, tr]);

  // New orders keep arriving: a chime, a flash, and the card joins the queue.
  useEffect(() => {
    if (REAL) return;
    let k = 0;
    const id = setInterval(() => {
      const o = demo.nextOrder(k++, hhmm(clock.get()));
      setOrders((os) => [...os, o]);
      setFresh(o.id);
      if (soundRef.current) chime();
      haptic("light");
    }, 35_000);
    return () => clearInterval(id);
  }, [demo]);

  const now = useClock();
  const minute = Math.floor(now / 60);
  const mine = (l: KdsLine) => l.station === station && live(l);
  // Orders with work left for this station, oldest first.
  const queue = all
    .filter(
      (o) =>
        !served.includes(o.id) &&
        o.lines.some((l) => mine(l) && l.state !== "ready"),
    )
    .sort((a, b) => a.at.localeCompare(b.at));
  const ready = all.filter(
    (o) =>
      !served.includes(o.id) &&
      o.lines.some(mine) &&
      o.lines.filter(mine).every((l) => l.state === "ready"),
  );
  const count = (st: KdsLine["state"]) =>
    queue.reduce(
      (n, o) =>
        n +
        o.lines
          .filter((l) => mine(l) && l.state === st)
          .reduce((q, l) => q + l.qty, 0),
      0,
    );
  const info = VENUE_STATIONS.find((s) => s.id === station);
  const onShift = TEAM.filter(
    (p) =>
      p.onShift &&
      station &&
      (p.stations.includes(station) ||
        (station === "hot" && p.stations.includes("grill")) ||
        (station === "cold" && p.stations.includes("pastry"))),
  );
  const tpl = station === "bar" ? BAR_CHECKLIST : KITCHEN_CHECKLIST;
  const runKey = station === "bar" ? "bar" : "kitchen";
  const progress = checklistProgress(tpl, runs[runKey]!, hhmm(now));
  const stationItems = useMemo(
    () =>
      allItems(menu).filter(
        (i) => i.price > 0 && venueStation(menu, i) === station,
      ),
    [menu, station],
  );

  const finishIfReady = (o: KdsOrder) => {
    const lines = o.lines.filter(mine);
    if (lines.length && lines.every((l) => l.state === "ready")) {
      haptic("success");
      setDoneAt((d) => ({ ...d, [o.id]: hhmm(now) }));
      notify({
        title: tr("Table {n} is ready", { n: o.table }),
        text: `@${o.waiter}`,
        tone: "green",
        icon: <Check size={16} strokeWidth={2.6} />,
      });
    }
  };
  // A ticket whose last line is done lifts and fades first, then moves to "Ready to serve".
  const [leaving, setLeaving] = useState<string[]>([]);
  const commit = (o: KdsOrder, next: KdsOrder) => {
    // A real ticket: shown at once, then saved; if the database refuses, the next read puts it back.
    if (o.id.startsWith("db-") && device) {
      setDbTickets((ts) => ts.map((x) => (x.id === o.id ? next : x)));
      finishIfReady(next);
      void markStation(device, o, next).then((ok) => {
        if (!ok) notify({ title: tr("Not saved"), text: tr("Check the connection and try again"), tone: "orange" });
      });
      return;
    }
    // A ticket from a waiter or a guest: the change goes back to their table at once.
    if (o.id.startsWith("w-")) {
      stationChanged(menu, next);
      finishIfReady(next);
      return;
    }
    const done = next.lines.filter(mine).every((x) => x.state === "ready");
    if (!done) {
      setOrders((os) => os.map((x) => (x.id === o.id ? next : x)));
      finishIfReady(next);
      return;
    }
    setLeaving((l) => [...l, o.id]);
    setTimeout(() => {
      setOrders((os) => os.map((x) => (x.id === o.id ? next : x)));
      finishIfReady(next);
      setLeaving((l) => l.filter((x) => x !== o.id));
    }, 320);
  };
  const tapLine = (o: KdsOrder, l: KdsLine) => {
    haptic("tick");
    const next = {
      ...o,
      lines: o.lines.map((x) =>
        x.id === l.id
          ? {
              ...x,
              state: advanceTicket({
                id: x.id,
                station: x.station,
                table: o.table,
                state: x.state,
              }).state,
            }
          : x,
      ),
    };
    commit(o, next);
  };
  const allReady = (o: KdsOrder) => {
    const next = {
      ...o,
      lines: o.lines.map((x) =>
        mine(x) ? { ...x, state: "ready" as const } : x,
      ),
    };
    commit(o, next);
  };

  if (paired === null) return <div className="min-h-dvh bg-g-bg" />;
  if (!paired)
    return (
      <PairScreen
        onPaired={() => {
          write("yanyin:kds-paired", true);
          setPaired(true);
        }}
      />
    );
  // Load per station for the picker: dishes waiting, the oldest ticket, what is at the pass.
  const loadOf = (st: Station) => {
    const qs = all.filter(
      (o) =>
        !served.includes(o.id) &&
        o.lines.some((l) => l.station === st && l.state !== "ready"),
    );
    const oldest = qs.map((o) => o.at).sort()[0];
    return {
      queue: qs.reduce(
        (n, o) =>
          n +
          o.lines
            .filter((l) => l.station === st && l.state !== "ready")
            .reduce((q, l) => q + l.qty, 0),
        0,
      ),
      oldest: oldest
        ? Math.max(
            0,
            minute -
              (Number(oldest.slice(0, 2)) * 60 + Number(oldest.slice(3))),
          )
        : 0,
      ready: all.filter(
        (o) =>
          !served.includes(o.id) &&
          o.lines.some((l) => l.station === st) &&
          o.lines
            .filter((l) => l.station === st)
            .every((l) => l.state === "ready"),
      ).length,
    };
  };
  if (!station || picking)
    return (
      <Picker
        current={station}
        load={loadOf}
        onClose={station ? () => history.back() : undefined}
        onUnpair={() => {
          write("yanyin:kds-paired", false);
          write("yanyin:kds-station", null);
          forgetDevice();
          setDevice(null);
          setDbTickets([]);
          setStation(null);
          setPicking(false);
          setPaired(false);
        }}
        onPick={(s) => {
          haptic("success");
          startLoading(420);
          setStation(s);
          write("yanyin:kds-station", s);
          if (picking) history.back();
          setPicking(false);
        }}
      />
    );

  const oldest = queue.map((o) => o.at).sort()[0];
  const oldestMin = oldest
    ? Math.max(0, minute - Math.floor(secOf(oldest) / 60))
    : 0;
  const stats: { label: string; value: string; tone?: string }[] = [
    { label: tr("New"), value: String(count("new")) },
    {
      label: tr("Making"),
      value: String(count("making")),
      tone: count("making") ? "text-[#ffd2a8]" : "",
    },
    {
      label: tr("At the pass"),
      value: String(ready.length),
      tone: ready.length ? "text-[#8ff0bf]" : "",
    },
    {
      label: tr("Longest"),
      value: oldestMin ? tr("{n} min", { n: oldestMin }) : "—",
      tone:
        oldestMin >= 15
          ? "text-[#ffb3b5]"
          : oldestMin >= 8
            ? "text-[#ffd2a8]"
            : "",
    },
    {
      label: tr("Checklist"),
      value: `${progress.done}/${progress.total}`,
      tone: progress.late.length ? "text-[#ffd2a8]" : "",
    },
  ];
  const itemOf = (id: string) => allItems(menu).find((i) => i.id === id);
  const infoLine = info2
    ? all.flatMap((o) => o.lines).find((l) => l.id === info2)
    : undefined;

  return (
    <div className="min-h-dvh bg-white text-g-ink">
      <OfflineBar
        text={tr(
          "No internet · the queue keeps working and syncs when it is back",
        )}
      />
      <Island notice={notice} />
      {/* Header in two calm rows: who and where with the clock and tools; then five figures in glass tiles. */}
      <section className="relative isolate pt-[max(12px,env(safe-area-inset-top))] pb-8 text-white">
        <NorthSky />
        <div className="flex items-center gap-2 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => (haptic("light"), setPicking(true))}
            className="press flex h-11 min-w-0 items-center gap-2 rounded-full bg-white/15 pr-3 pl-1.5"
          >
            <ArtTile name={info?.art ?? "kitchen"} size={32} bare />
            <span className="truncate text-[17px] font-bold">
              {tr(info?.label ?? "")}
            </span>
            <ChevronDown
              size={17}
              strokeWidth={2.4}
              className="shrink-0 text-white/60"
            />
          </button>
          <span className="hidden -space-x-2 sm:flex">
            {onShift.map((p) => (
              <span
                key={p.id}
                title={`@${p.handle}`}
                className="relative grid size-8 place-items-center overflow-hidden rounded-full bg-white/20 text-[12px] font-bold ring-2 ring-white/20"
              >
                <PersonPic p={p} />
              </span>
            ))}
          </span>
          <span className="ml-auto hidden text-[22px] font-bold tracking-[-0.02em] tabular-nums sm:block">
            {hhmm(now)}
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:ml-2">
            <ToolButton
              label={tr("Stop-list")}
              onClick={() => setSheet("stop")}
              badge={
                stationItems.filter((i) => stop.includes(i.id)).length ||
                undefined
              }
            >
              <Ban size={19} strokeWidth={2} />
            </ToolButton>
            <ToolButton
              label={tr("Shift history")}
              onClick={() => setSheet("history")}
            >
              <History size={19} strokeWidth={2} />
            </ToolButton>
            <ToolButton
              label={tr("Checklist")}
              onClick={() => setSheet("checklist")}
              badge={progress.late.length || undefined}
            >
              <ClipboardCheck size={19} strokeWidth={2} />
            </ToolButton>
            <ToolButton
              label={sound ? tr("Sound on") : tr("Sound off")}
              onClick={() => {
                setSound(!sound);
                write("yanyin:kds-sound", !sound);
              }}
            >
              {sound ? (
                <Volume2 size={19} strokeWidth={2} />
              ) : (
                <VolumeX size={19} strokeWidth={2} />
              )}
            </ToolButton>
            <ThemeToggle
              dark={dark}
              onToggle={() => {
                setDark(!dark);
                write("yanyin:kds-dark", !dark);
              }}
              label={tr("Light or dark theme")}
            />
          </div>
        </div>
      </section>

      {/* Above the sky's soft lower edge, so the first rows are never washed out. */}
      {/* Above the sky's soft lower edge: the board, three columns. */}
      <Reveal
        key={station}
        as="main"
        className="relative z-10 px-3 pb-10 sm:px-5"
      >
        {/* A board bar, like the reference: the day and the shift on the left, what to watch on the right. */}
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[22px] border border-g-line bg-g-fill/60 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[17px] leading-tight font-bold">{tr("Today")}</p>
            <p className="text-[12.5px] text-g-muted">
              {(() => {
                const d = (REAL ? new Date() : new Date(2026, 10, 14)).toLocaleDateString(locale, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                });
                return d.charAt(0).toUpperCase() + d.slice(1);
              })()}{" "}
              · {tr("shift is on")}
            </p>
          </div>
          <span className="hidden h-8 w-px bg-g-line sm:block" />
          <p className="flex items-baseline gap-2">
            <span className="live text-[26px] leading-none font-bold tabular-nums">
              {count("new") + count("making")}
            </span>
            <span className="text-[13px] text-g-muted">
              {tr("dish in work|dishes in work", {
                n: count("new") + count("making"),
              })}
            </span>
          </p>
          <div className="ml-auto flex flex-wrap gap-1.5">
            {stats.slice(3).map((st, i) => (
              <button
                key={st.label}
                type="button"
                onClick={i === 1 ? () => setSheet("checklist") : undefined}
                className="flex h-9 items-center gap-1.5 rounded-full bg-g-card px-3 text-[13px] font-semibold"
              >
                <span className="text-g-muted">{st.label}</span>
                <span className={`live tabular-nums ${st.tone ?? ""}`}>
                  {st.value}
                </span>
              </button>
            ))}
          </div>
        </div>
        <Board
          orders={all.filter(
            (o) => !served.includes(o.id) && o.lines.some(mine),
          )}
          station={station}
          minute={minute}
          fresh={fresh}
          leaving={leaving}
          stop={stop}
          elapsed={(o) => (
            <Elapsed
              since={o.at}
              tone={ageTone(Math.max(0, minute - Math.floor(secOf(o.at) / 60)))}
            />
          )}
          onLine={tapLine}
          onAll={allReady}
          onInfo={(l) => setInfo2(l.id)}
          onServed={(id) => (haptic("success"), setServed((s) => [...s, id]))}
          notify={(t) =>
            notify({
              title: t,
              tone: "green",
              icon: <Check size={16} strokeWidth={2.6} />,
            })
          }
          empty={
            <ArtScene
              name={info?.art ?? "kitchen"}
              layout="row"
              focal={64}
              className="rounded-[26px] p-6"
            >
              <p className="text-[24px] leading-tight font-bold tracking-[-0.02em]">
                {tr("All caught up")}
              </p>
              <p className="mt-1 text-[15px] text-g-muted">
                {tr("New orders appear here with a chime")}
              </p>
            </ArtScene>
          }
        />
      </Reveal>

      {infoLine && (
        <DishInfo
          line={infoLine}
          item={itemOf(infoLine.itemId)}
          station={station}
          out={stop.includes(infoLine.itemId)}
          onStop={() => {
            const off = stop.includes(infoLine.itemId);
            saveStopList(
              off
                ? stop.filter((x) => x !== infoLine.itemId)
                : [...stop, infoLine.itemId],
            );
            logAction(
              "kitchen",
              off ? "Back on the menu: {dish}" : "Stop-list: {dish}",
              false,
              "staff-dima",
              { dish: infoLine.name.en ?? "" },
            );
          }}
          onVoid={(reason) => {
            const o = all.find((x) =>
              x.lines.some((l) => l.id === infoLine.id),
            );
            if (!o) return;
            commit(o, {
              ...o,
              lines: o.lines.map((l) =>
                l.id === infoLine.id
                  ? { ...l, voided: { reason, at: hhmm(now) } }
                  : l,
              ),
            });
            logAction(
              "kitchen",
              "Cannot make {dish} · {reason}",
              false,
              "staff-dima",
              {
                dish: `${infoLine.name.en} ×${infoLine.qty} · ${tr("Table {n}", { n: o.table })}`,
                reason,
              },
            );
            notify({
              title: tr("@{h} is told: {dish} cancelled", {
                h: o.waiter,
                dish: dish(infoLine.name),
              }),
              text: tr(reason),
              tone: "orange",
            });
            setInfo2(null);
          }}
          onClose={() => setInfo2(null)}
        />
      )}
      {sheet === "history" && (
        <Sheet
          open
          onClose={() => setSheet(null)}
          label={tr("Shift history")}
          title={false}
        >
          <div className="grid gap-4 px-5 pt-1 pb-10">
            <h2 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">
              {tr("Shift history")}
            </h2>
            {(() => {
              const mins = (a: string, b: string) =>
                Number(b.slice(0, 2)) * 60 +
                Number(b.slice(3)) -
                (Number(a.slice(0, 2)) * 60 + Number(a.slice(3)));
              const past = [
                ...HISTORY,
                ...orders
                  .filter((o) => doneAt[o.id])
                  .map((o) => ({
                    table: o.table,
                    waiter: o.waiter,
                    at: o.at,
                    done: doneAt[o.id]!,
                    n: o.lines.filter(mine).reduce((q, l) => q + l.qty, 0),
                    voided: o.lines.filter(
                      (l) => l.voided && l.station === station,
                    ).length,
                  })),
              ];
              const avg = Math.round(
                past.reduce((a, p) => a + mins(p.at, p.done), 0) /
                  Math.max(1, past.length),
              );
              const late = past.filter(
                (p) =>
                  mins(p.at, p.done) >
                  (station === "bar" ? 5 : station === "cold" ? 8 : 15),
              ).length;
              return (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      [tr("Tickets"), String(past.length)],
                      [tr("Average"), tr("{n} min", { n: avg })],
                      [tr("Over the target"), String(late)],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-[20px] bg-g-fill p-3">
                        <p className="text-[12px] font-semibold text-g-muted">
                          {k}
                        </p>
                        <p className="text-[22px] font-bold tabular-nums">
                          {v}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="overflow-hidden rounded-[22px] bg-g-fill">
                    {[...past].reverse().map((p, i) => {
                      const m = mins(p.at, p.done);
                      return (
                        <div
                          key={i}
                          className={`flex items-center gap-3 px-4 py-3 ${i ? "border-t border-g-line" : ""}`}
                        >
                          <span className="w-16 shrink-0 text-[15px] font-bold tabular-nums">
                            {tr("Table {n}", { n: p.table })}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[13px] text-g-muted">
                            @{p.waiter} · {p.at} → {p.done} ·{" "}
                            {tr("{n} item|{n} items", { n: p.n })}
                            {p.voided
                              ? ` · ${tr("{n} cancelled", { n: p.voided })}`
                              : ""}
                          </span>
                          <span
                            className={`shrink-0 text-[14px] font-semibold tabular-nums ${m > 15 ? "text-[#e5484d]" : m > 8 ? "text-g-orange" : "text-g-green"}`}
                          >
                            {tr("{n} min", { n: m })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        </Sheet>
      )}
      {sheet === "stop" && (
        <Sheet
          open
          onClose={() => setSheet(null)}
          label={tr("Stop-list")}
          title={false}
        >
          <div className="px-5 pt-1 pb-10">
            <h2 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">
              {tr("Stop-list")}
            </h2>
            <p className="mt-0.5 text-[14px] text-g-muted">
              {tr(
                "Tap what ran out: guests and waiters stop seeing it at once",
              )}
            </p>
            <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-2">
              {stationItems.map((it) => {
                const off = stop.includes(it.id);
                return (
                  <button
                    key={it.id}
                    onClick={() => {
                      haptic(off ? "light" : "success");
                      const next = off
                        ? stop.filter((x) => x !== it.id)
                        : [...stop, it.id];
                      saveStopList(next);
                      logAction(
                        "kitchen",
                        off ? "Back on the menu: {dish}" : "Stop-list: {dish}",
                        false,
                        "staff-dima",
                        { dish: it.name.en ?? "" },
                      );
                    }}
                    aria-pressed={off}
                    className="press flex min-w-0 items-center gap-3 rounded-full bg-g-fill p-1.5 pr-1.5 text-left"
                  >
                    <span
                      className={`grid size-11 shrink-0 place-items-center rounded-full ${off ? "chip-red" : "chip-green"}`}
                    >
                      {off ? (
                        <Ban size={19} strokeWidth={2.2} />
                      ) : (
                        <Check size={19} strokeWidth={2.6} />
                      )}
                    </span>
                    <DishName
                      name={it.name}
                      className={`min-w-0 flex-1 truncate text-[16px] ${off ? "text-g-muted line-through" : "font-semibold"}`}
                    />
                    <span
                      className={`h-10 shrink-0 rounded-full px-4 text-[13px] leading-10 font-semibold ${off ? "bg-g-ink text-white" : "bg-g-card text-g-ink-2"}`}
                    >
                      {off ? tr("Back on") : tr("Ran out")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </Sheet>
      )}
      {sheet === "checklist" && (
        <ChecklistPage
          template={tpl}
          run={runs[runKey]!}
          onChange={(r) => setRuns((rs) => ({ ...rs, [runKey]: r }))}
          me={onShift[0]?.id ?? "staff-thao"}
          setBy="staff-huong"
          onClose={() => setSheet(null)}
          onFinish={(xp) =>
            notify({
              title: tr("Checklist closed · +{n} XP", { n: xp }),
              text: tr("{who} sees it in the admin panel", { who: "@huong" }),
              tone: "green",
              icon: <Check size={16} strokeWidth={2.6} />,
            })
          }
        />
      )}
    </div>
  );
}

function DishName({ name, className }: { name: I18nText; className?: string }) {
  const dish = useDish();
  return <span className={className}>{dish(name)}</span>;
}

/** A round frosted button on the sky, like the waiter's header buttons. */
function ToolButton({
  label,
  onClick,
  children,
  badge,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  badge?: number;
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={() => {
        haptic("light");
        onClick();
      }}
      className="press relative grid size-10 shrink-0 place-items-center rounded-full bg-white/15 text-white"
    >
      {children}
      {badge !== undefined && (
        <span className="absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-g-orange px-1 text-[10px] font-bold text-white tabular-nums">
          {badge}
        </span>
      )}
    </button>
  );
}

/** Live minutes:seconds since the order came in, with colour and an icon by age. */
function Elapsed({
  since,
  tone,
}: {
  since: string;
  tone: "ok" | "long" | "late";
}) {
  const now = useClock();
  const s = Math.max(0, now - secOf(since));
  const ink = {
    ok: "text-g-muted",
    long: "text-g-orange",
    late: "text-[#e5484d]",
  }[tone];
  return (
    <span
      className={`flex shrink-0 items-center gap-1 text-[17px] font-semibold tabular-nums ${ink}`}
    >
      {tone === "late" && <AlertTriangle size={15} strokeWidth={2.4} />}
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}

/** First run on a wall tablet: the code from the admin console (Settings → Station tablets), or a scan of the admin's phone. */
function PairScreen({ onPaired }: { onPaired: () => void }) {
  const tr = useTr();
  const [pin, setPin] = useState("");
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (pin.length < 4) return;
    if (pin === PAIR_CODE) {
      haptic("success");
      const t = setTimeout(onPaired, 300);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a wrong code shakes, then clears
    setBad(true);
    const t = setTimeout(() => {
      setBad(false);
      setPin("");
    }, 650);
    return () => clearTimeout(t);
  }, [pin, onPaired]);
  return (
    <div className="min-h-dvh bg-white text-g-ink">
      <section className="relative isolate px-5 pt-[max(28px,env(safe-area-inset-top))] pb-10 text-white sm:px-8">
        <NorthSky />
        <div className="mx-auto max-w-[960px]">
          <p className="flex items-center gap-1.5 text-[14px] text-white/70">
            <span className="size-1.5 shrink-0 rounded-full bg-[#5ce0a0]" />
            <span className="font-semibold text-white">yanyin.kitchen</span>
          </p>
          <h1 className="mt-3 text-[32px] leading-tight font-bold tracking-[-0.025em]">
            {tr("Connect this tablet")}
          </h1>
          <p className="mt-1 max-w-[560px] text-[15px] text-white/75">
            {tr(
              "Enter the code from the admin console: Settings → Station tablets. Nobody signs in on a shared screen.",
            )}
          </p>
        </div>
      </section>
      <div className="relative z-10 px-5 pb-10 sm:px-8">
        <div className="mx-auto grid max-w-[960px] items-start gap-6 md:grid-cols-[1fr_300px]">
          <div className="card rounded-[28px] px-5 py-8">
            <PinPad value={pin} onChange={setPin} error={bad} />
            <p
              className={`mt-6 text-center text-[14px] ${bad ? "font-semibold text-[#e5484d]" : "text-g-muted"}`}
            >
              {bad
                ? tr("Wrong code, try again")
                : tr("Demo code: {code}", { code: PAIR_CODE })}
            </p>
          </div>
          <div className="card flex flex-col items-center rounded-[28px] p-6 text-center">
            <BrandQr
              value="https://yanyin.app/pair/samarkand-4827"
              size={200}
              label={tr("Pairing QR code")}
            />
            <p className="mt-4 text-[16px] font-bold">
              {tr("Or scan with the admin's phone")}
            </p>
            <p className="mt-1 text-[13px] text-g-muted">
              {tr("Waiter app → Scan, or the admin console camera.")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
