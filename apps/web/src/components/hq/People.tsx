"use client";

import { rolesStore } from "@/lib/demo-hr";

import { ChevronRight } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  type Permission,
  type Person,
  type StaffRole,
  type Station,
} from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { LIVE } from "@/lib/live";
import { hqLive } from "@/lib/console-live";
import { clockStore } from "@/lib/demo-shifts";
import { PeekCard, useLongPress } from "@/components/guest/motion";
import { PeekActions } from "@/components/system/PeekParts";
import { PersonPic } from "@/components/system/PersonPic";
import { ArtScene, type ArtName } from "@/components/system/Art";
import { Sheet } from "@/components/guest/ui";
import { useTr } from "@/components/crew/prefs";
import { compactMoney } from "@/components/crew/CrewApp";

/*
 * People in the admin console: the on-shift grid on the overview (after the
 * founder's reference: rounded-square portraits on a soft grid of empty
 * slots, two pointer labels), a person's page with level, today's numbers,
 * quests and badges, and the edit page (roles, stations, access, remove).
 * Numbers are demo, steady per person; the backend fills them from events.
 */

export const ROLE_NAMES: Record<StaffRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  waiter: "Waiter",
  bartender: "Bartender",
  cook: "Cook",
  hookah: "Hookah master",
  host: "Host",
  runner: "Runner",
  accountant: "Accountant",
};
/** A role's name: built-in roles by their fixed name, custom ones from the venue's roles. */
export function roleName(r: string, defs: { id: string; name: string }[] = []): string {
  return ROLE_NAMES[r as StaffRole] ?? defs.find((d) => d.id === r)?.name ?? r;
}
export const STATION_NAMES: Record<Station, string> = {
  hall: "Hall",
  bar: "Bar",
  hot: "Hot kitchen",
  cold: "Cold kitchen",
  grill: "Grill",
  pastry: "Pastry",
  hookah: "Hookah",
};
export const PERM_NAMES: Record<Permission, string> = {
  "orders.take": "Take orders",
  "orders.void": "Cancel dishes",
  "orders.discount": "Give discounts",
  "payments.take": "Take payments",
  "kds.bump": "Work the station screen",
  "menu.edit": "Edit the menu",
  "stoplist.edit": "Edit the stop-list",
  "staff.manage": "Manage the team",
  "news.post": "Post news to groups",
  "reports.view": "See reports",
  "checklists.manage": "Set up checklists",
  "billing.manage": "Billing and plan",
};
export const LEAD_ROLES: StaffRole[] = [
  "owner",
  "admin",
  "manager",
  "accountant",
];
export type Group = "hall" | "bar" | "kitchen" | "lead";
export const GROUP_NAMES: Record<Group, string> = {
  hall: "Hall",
  bar: "Bar",
  kitchen: "Kitchen",
  lead: "Management",
};
/** Where a person sits in the team list: management first by role, the rest by their first station. */
export const groupOf = (p: Person): Group =>
  p.roles.some((r) => LEAD_ROLES.includes(r))
    ? "lead"
    : p.stations.some((s) => s === "bar" || s === "hookah")
      ? "bar"
      : p.stations.some((s) => s !== "hall")
        ? "kitchen"
        : "hall";

/** A person's face: a circle; initials until photos come. */
export function Face({
  p,
  size = 48,
  off = false,
  dot = true,
  className = "",
  style,
}: {
  p: Person;
  size?: number;
  off?: boolean;
  dot?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const lead = groupOf(p) === "lead";
  const on = p.onShift && !off;
  return (
    <span
      className={`relative grid shrink-0 place-items-center font-semibold ${on ? (lead ? "bg-[#17181c] text-white [[data-scheme=dark]_&]:bg-[#3a3c44]" : "blue-grad") : "bg-g-fill text-g-muted"} ${on ? "shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_18px_-10px_rgba(11,11,15,0.55)]" : ""} ${off ? "opacity-50" : ""} ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        fontSize: Math.round(size * 0.38),
        ...style,
      }}
    >
      <PersonPic p={p} />
      {dot && on && (
        <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-[var(--g-bg)] bg-[#22c55e]" />
      )}
    </span>
  );
}

/* ------------------------------------------------------------ Demo numbers */

export type StaffStats = {
  level: number;
  xp: number;
  next: number;
  since?: string;
  rating: number;
  hoursWeek: number;
  shiftsWeek: number;
  late: number;
  checklist: [number, number];
  today: { label: string; value: string }[];
  quests: { title: string; progress: number; goal: number; reward: string }[];
  badges: string[];
};

const seed = (id: string) =>
  [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);

/** Live (ADR-035): this person's real day from the venue's orders and payments; no game yet. */
function liveStats(p: Person): StaffStats {
  const d = hqLive.get();
  const today = new Date().toDateString();
  const mine = (d?.orders ?? []).filter((o) => o.waiterId === p.id && new Date(o.openedAt).toDateString() === today);
  const ids = new Set(mine.map((o) => o.id));
  const pays = (d?.payments ?? []).filter((x) => x.status === "confirmed" && x.orderId && ids.has(x.orderId));
  const sales = pays.reduce((n, x) => n + x.amount, 0);
  const tips = pays.reduce((n, x) => n + x.tip, 0);
  const clock = clockStore.get()[p.id];
  return {
    level: 1,
    xp: 0,
    next: 750,
    since: clock?.in && !clock.out ? clock.in : undefined,
    rating: 0,
    hoursWeek: 0,
    shiftsWeek: 0,
    late: 0,
    checklist: [0, 0],
    today: [
      { label: "Orders", value: String(mine.length) },
      { label: "Sales", value: compactMoney(sales) },
      { label: "Tips", value: compactMoney(tips) },
      { label: "Average check", value: compactMoney(mine.length ? Math.round(sales / mine.length) : 0) },
    ],
    quests: [],
    badges: [],
  };
}

/** Steady demo numbers per person and kind of work. */
export function staffStats(p: Person): StaffStats {
  if (LIVE) return liveStats(p);
  const s = seed(p.id);
  const g = groupOf(p);
  const level = 3 + (s % 7);
  const next = 500 + level * 250;
  const base = {
    level,
    xp: Math.round(next * (0.35 + (s % 50) / 100)),
    next,
    since: p.onShift ? ["09:52", "10:05", "10:30", "11:00"][s % 4] : undefined,
    rating: 4.5 + (s % 5) / 10,
    hoursWeek: 28 + (s % 14),
    shiftsWeek: 4 + (s % 2),
    late: s % 3 === 0 ? 1 : 0,
    checklist: [4 + (s % 5), 10] as [number, number],
  };
  if (g === "hall")
    return {
      ...base,
      today: [
        { label: "Orders", value: String(6 + (s % 9)) },
        { label: "Sales", value: compactMoney(3_200_000 + (s % 40) * 95_000) },
        { label: "Tips", value: compactMoney(120_000 + (s % 30) * 9_000) },
        {
          label: "Average check",
          value: compactMoney(380_000 + (s % 20) * 21_000),
        },
      ],
      quests: [
        { title: "Plov master", progress: 3, goal: 5, reward: "+150 XP" },
        { title: "Sweet finale", progress: 6, goal: 8, reward: "+120 XP" },
      ],
      badges: ["Upsell king", "Lightning"],
    };
  if (g === "lead")
    return {
      ...base,
      today: [
        { label: "Checklists checked", value: "11/23" },
        { label: "Tasks set", value: String(2 + (s % 4)) },
        { label: "Refunds approved", value: String(s % 3) },
        { label: "Team on shift", value: "7/9" },
      ],
      quests: [
        {
          title: "Team goal of the week",
          progress: 69,
          goal: 100,
          reward: "+300 thousand ₫ each",
        },
      ],
      badges: ["Mentor"],
    };
  return {
    ...base,
    today: [
      { label: "Dishes made", value: String(18 + (s % 25)) },
      { label: "Average time, min", value: String(7 + (s % 6)) },
      { label: "Late tickets", value: String(s % 3) },
      { label: "Stop-list marks", value: String(s % 4) },
    ],
    quests: [
      {
        title: g === "bar" ? "Lemonade week" : "Shashlik Sunday",
        progress: 4 + (s % 5),
        goal: 10,
        reward: "+200 XP",
      },
    ],
    badges: g === "bar" ? ["Mixologist"] : ["Clean station", "No returns"],
  };
}

/* --------------------------------------------------------- On-shift field */

/** Hex positions in rings around the middle (axial coordinates), nearest first. */
function hexRings(n: number) {
  const out: { q: number; r: number }[] = [{ q: 0, r: 0 }];
  const dirs = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ];
  for (let k = 1; out.length < n; k++) {
    let q = -k,
      r = k;
    for (const [dq, dr] of dirs)
      for (let i = 0; i < k && out.length < n; i++) {
        out.push({ q, r });
        q += dq!;
        r += dr!;
      }
  }
  return out;
}

/**
 * The team as round faces on a honeycomb, like the Apple Watch home screen:
 * drag it any way, it glides on and settles; faces shrink and fade towards
 * the edges, the one in the middle is named under the field. Tap a face to
 * open the person. Only transform and opacity change, set straight on the
 * nodes in one animation frame, so it stays smooth.
 */
export function OnShiftGrid({
  team,
  onOpen,
}: {
  team: Person[];
  onOpen: (id: string) => void;
}) {
  const tr = useTr();
  const people = useMemo(() => {
    const on = team.filter((p) => p.onShift);
    const lead = on.filter((p) => groupOf(p) === "lead");
    return [
      ...lead,
      ...on.filter((p) => !lead.includes(p)),
      ...team.filter((p) => !p.onShift),
    ];
  }, [team]);
  const B = 46; // face size
  const S = 56; // distance between neighbours
  const spots = useMemo(
    () =>
      hexRings(people.length).map(({ q, r }) => ({
        x: S * (q + r / 2),
        y: S * r * 0.866,
      })),
    [people.length],
  );
  const field = useRef<HTMLDivElement>(null);
  const nodes = useRef<(HTMLButtonElement | null)[]>([]);
  const caption = useRef<HTMLSpanElement>(null);
  const st = useRef({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    drag: false,
    moved: 0,
    px: 0,
    py: 0,
    t: 0,
    raf: 0,
  });
  const reach = useMemo(
    () => Math.max(S, ...spots.map((p) => Math.hypot(p.x, p.y))),
    [spots],
  );

  const paint = useCallback(() => {
    const el = field.current;
    if (!el) return;
    const w = el.clientWidth / 2,
      h = el.clientHeight / 2;
    const s = st.current;
    let best = -1,
      bestD = Infinity;
    spots.forEach((p, i) => {
      const n = nodes.current[i];
      if (!n) return;
      const x = p.x + s.x,
        y = p.y + s.y;
      // Fisheye: full size in the middle, smaller and fainter towards the edges.
      const d = Math.hypot(x / w, y / h);
      const k = Math.max(0.35, Math.min(1, 1.18 - d * 0.62));
      n.style.transform = `translate(${x - B / 2}px, ${y - B / 2}px) scale(${k.toFixed(3)})`;
      n.style.opacity = String(Math.max(0, Math.min(1, 1.6 - d)).toFixed(3));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const p = people[best];
    if (caption.current && p)
      caption.current.textContent = `${p.name} · ${p.onShift ? tr(GROUP_NAMES[groupOf(p)]) : tr("Day off")}`;
  }, [spots, people, tr]);

  // Glide after release, then settle back inside the honeycomb.
  const glide = useCallback(() => {
    const s = st.current;
    cancelAnimationFrame(s.raf);
    const step = () => {
      s.vx *= 0.92;
      s.vy *= 0.92;
      s.x += s.vx;
      s.y += s.vy;
      const lim = reach * 0.4;
      const r = Math.hypot(s.x, s.y);
      if (r > lim) {
        const pull = ((r - lim) / r) * 0.18;
        s.x -= s.x * pull;
        s.y -= s.y * pull;
      }
      paint();
      if (Math.abs(s.vx) + Math.abs(s.vy) > 0.05 || r > lim + 0.5)
        s.raf = requestAnimationFrame(step);
    };
    s.raf = requestAnimationFrame(step);
  }, [paint, reach]);

  useEffect(() => {
    paint();
    const el = field.current;
    if (!el) return;
    const ro = new ResizeObserver(() => paint());
    ro.observe(el);
    const s = st.current;
    return () => {
      ro.disconnect();
      cancelAnimationFrame(s.raf);
    };
  }, [paint]);

  const down = (e: React.PointerEvent) => {
    const s = st.current;
    cancelAnimationFrame(s.raf);
    Object.assign(s, {
      drag: true,
      moved: 0,
      px: e.clientX,
      py: e.clientY,
      t: e.timeStamp,
      vx: 0,
      vy: 0,
    });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s.drag) return;
    const dx = e.clientX - s.px,
      dy = e.clientY - s.py;
    const dt = Math.max(1, e.timeStamp - s.t);
    s.moved += Math.abs(dx) + Math.abs(dy);
    // Past the edge it follows the finger at half speed (rubber band).
    const r = Math.hypot(s.x, s.y);
    const f = r > reach * 0.4 ? 0.45 : 1;
    s.x += dx * f;
    s.y += dy * f;
    s.vx = (dx / dt) * 16 * f;
    s.vy = (dy / dt) * 16 * f;
    s.px = e.clientX;
    s.py = e.clientY;
    s.t = e.timeStamp;
    paint();
  };
  const up = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s.drag) return;
    s.drag = false;
    if (s.moved < 6) {
      // A tap: open the face under the finger.
      const hit = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((n) => (n as HTMLElement).dataset?.person);
      const id = (hit as HTMLElement | undefined)?.dataset.person;
      if (id) {
        haptic("light");
        onOpen(id);
      }
      return;
    }
    glide();
  };

  return (
    <div>
      <div
        ref={field}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className="relative h-[196px] cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing [mask-image:radial-gradient(ellipse_at_center,#000_55%,transparent_96%)]"
      >
        <div className="absolute top-1/2 left-1/2">
          {people.map((p, i) => (
            <button
              key={p.id}
              ref={(n) => {
                nodes.current[i] = n;
              }}
              type="button"
              data-person={p.id}
              aria-label={`${p.name} @${p.handle}`}
              onKeyDown={(e) => e.key === "Enter" && onOpen(p.id)}
              onClick={(e) => e.detail === 0 && onOpen(p.id)}
              className="absolute top-0 left-0 will-change-transform"
              style={{ width: B, height: B }}
            >
              <span
                className="block size-full animate-[bubble-in_0.6s_cubic-bezier(0.22,1,0.36,1)_both]"
                style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
              >
                <Face
                  p={p}
                  size={B}
                  off={!p.onShift}
                  className="pointer-events-none"
                />
              </span>
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-center text-[13px] text-g-muted">
        <span ref={caption} className="font-medium text-g-ink-2" />
      </p>
    </div>
  );
}

/* ------------------------------------------------------------ Person page */

/** Small grey caption over a group, like iOS settings. */
export function Caption({
  children,
  aside,
}: {
  children: string;
  aside?: React.ReactNode;
}) {
  return (
    <p className="mt-6 mb-2 flex items-baseline justify-between px-1 text-[12.5px] font-semibold tracking-[0.04em] text-g-muted uppercase">
      {children}
      {aside}
    </p>
  );
}

/** One row in the team list: face, name and @ID, roles, and where they are now. */
export function PersonRow({
  p,
  disabled,
  onOpen,
}: {
  p: Person;
  disabled: boolean;
  onOpen: () => void;
}) {
  const tr = useTr();
  const st = staffStats(p);
  const [peek, setPeek] = useState(false);
  const press = useLongPress(() => setPeek(true), onOpen);
  const status = disabled
    ? tr("Access off")
    : st.since
      ? tr("since {t}", { t: st.since })
      : tr("Day off");
  return (
    <>
      <button
        type="button"
        data-hold
        {...press}
        style={{ WebkitTouchCallout: "none" }}
        className="press flex w-full items-center gap-3 rounded-full py-2 pr-3 pl-2 text-left select-none"
      >
        <Face p={p} size={44} off={disabled} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="shrink-0 text-[15px] font-semibold">{p.name}</span>
            <span className="truncate text-[13px] text-g-blue">
              @{p.handle}
            </span>
          </span>
          <span className="live mt-0.5 block truncate text-[12.5px] text-g-muted">
            <span
              className={`font-medium ${disabled ? "text-[#e5484d]" : p.onShift ? "text-g-green" : ""}`}
            >
              {status}
            </span>
            {" · "}
            {[
              ...p.roles.map((r) => tr(roleName(r, rolesStore.get()))),
              ...p.stations.map((s) => tr(STATION_NAMES[s])),
            ].join(" · ")}
          </span>
        </span>
        <span className="live shrink-0 text-[12px] font-medium text-g-faint tabular-nums">
          {tr("Lv {n}", { n: st.level })}
        </span>
        <ChevronRight size={17} className="shrink-0 text-g-faint" />
      </button>
      {/* Hold for a quick look: level, today's numbers, open the card. */}
      {peek && (
        <PeekCard onClose={() => setPeek(false)} label={p.name}>
          <div className="flex items-center gap-3">
            <Face p={p} size={52} off={disabled} />
            <div className="min-w-0">
              <p className="truncate text-[20px] leading-tight font-bold">
                {p.name}
              </p>
              <p className="truncate text-[13px] text-g-muted">
                @{p.handle} · {tr("Level {n}", { n: st.level })} · {status}
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[18px] bg-g-line">
            {st.today.map((x) => (
              <div key={x.label} className="bg-g-fill px-3 py-2.5">
                <p className="text-[17px] leading-tight font-bold tabular-nums">
                  {x.value}
                </p>
                <p className="truncate text-[11.5px] text-g-muted">
                  {tr(x.label)}
                </p>
              </div>
            ))}
          </div>
          <PeekActions
            items={[
              {
                icon: ChevronRight,
                label: tr("Open the card"),
                onClick: () => (setPeek(false), onOpen()),
              },
            ]}
          />
        </PeekCard>
      )}
    </>
  );
}

/* ------------------------------------------------------------ Team groups */

const GROUP_ART: Record<Group, ArtName> = {
  lead: "badge",
  hall: "tray",
  bar: "drink",
  kitchen: "kitchen",
};
export const GROUPS: Group[] = ["lead", "hall", "bar", "kitchen"];

/** The team page: one scene card per department (management, hall, bar, kitchen); a tap opens its people. */
export function TeamGroups({
  team,
  offIds,
  onGroup,
  onOpen,
}: {
  team: Person[];
  offIds: string[];
  onGroup: (g: Group) => void;
  /** Desktop only: the whole team as a table under the departments. */
  onOpen?: (id: string) => void;
}) {
  const tr = useTr();
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {GROUPS.map((g) => {
          const people = team.filter((p) => groupOf(p) === g);
          const on = people.filter(
            (p) => p.onShift && !offIds.includes(p.id),
          ).length;
          return (
            <button
              key={g}
              type="button"
              onClick={() => onGroup(g)}
              className="press block text-left"
            >
              <ArtScene
                name={GROUP_ART[g]}
                focal={40}
                className="h-[164px] rounded-[24px] p-4"
              >
                <span className="mt-auto block">
                  <span className="block text-[18px] leading-tight font-bold tracking-[-0.01em]">
                    {tr(GROUP_NAMES[g])}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] text-g-muted tabular-nums">
                    {tr("{a} on shift of {b}", { a: on, b: people.length })}
                  </span>
                  <span className="mt-2.5 flex -space-x-1.5">
                    {people.slice(0, 5).map((p) => (
                      <span
                        key={p.id}
                        className={`relative grid size-7 place-items-center rounded-full text-[11px] font-bold ring-2 ring-[var(--g-bg)] ${p.onShift ? "blue-grad" : "bg-g-card text-g-muted"} ${p.onShift ? "" : "opacity-60"}`}
                      >
                        <PersonPic p={p} />
                      </span>
                    ))}
                  </span>
                </span>
              </ArtScene>
            </button>
          );
        })}
      </div>
      {onOpen && <TeamTable team={team} offIds={offIds} onOpen={onOpen} />}
    </>
  );
}

/** Desktop roster: everyone in one sortable-looking table, on-shift people first. */
function TeamTable({
  team,
  offIds,
  onOpen,
}: {
  team: Person[];
  offIds: string[];
  onOpen: (id: string) => void;
}) {
  const tr = useTr();
  const rows = [...team].sort(
    (a, b) =>
      Number(b.onShift) - Number(a.onShift) ||
      GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b)),
  );
  const head =
    "px-3 py-2.5 text-left text-[11.5px] font-semibold tracking-[0.06em] text-g-muted uppercase";
  return (
    <div className="mt-6 hidden overflow-hidden rounded-[24px] bg-g-fill lg:block">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr>
            <th className={`${head} pl-5`}>{tr("Person")}</th>
            <th className={head}>{tr("Department")}</th>
            <th className={head}>{tr("Roles")}</th>
            <th className={head}>{tr("Status")}</th>
            <th className={`${head} text-right`}>{tr("Level")}</th>
            <th className={`${head} text-right`}>{tr("Rating")}</th>
            <th className={`${head} text-right`}>{tr("Hours this week")}</th>
            <th className={`${head} pr-5 text-right`}>{tr("Late")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const st = staffStats(p);
            const off = offIds.includes(p.id);
            return (
              <tr
                key={p.id}
                onClick={() => onOpen(p.id)}
                className="cursor-pointer border-t border-g-line transition-colors hover:bg-g-card"
              >
                <td className="py-2 pr-3 pl-4">
                  <span className="flex items-center gap-3">
                    <Face p={p} size={36} off={off} />
                    <span className="min-w-0">
                      <span className="block font-semibold">{p.name}</span>
                      <span className="block text-[12.5px] text-g-blue">
                        @{p.handle}
                      </span>
                    </span>
                  </span>
                </td>
                <td className="px-3 text-g-ink-2">
                  {tr(GROUP_NAMES[groupOf(p)])}
                </td>
                <td className="max-w-[260px] truncate px-3 text-g-muted">
                  {[
                    ...p.roles.map((r) => tr(roleName(r, rolesStore.get()))),
                    ...p.stations.map((s) => tr(STATION_NAMES[s])),
                  ].join(" · ")}
                </td>
                <td className="px-3">
                  <span
                    className={`text-[13px] font-medium ${off ? "text-[#e5484d]" : p.onShift ? "text-g-green" : "text-g-muted"}`}
                  >
                    {off
                      ? tr("Access off")
                      : st.since
                        ? tr("since {t}", { t: st.since })
                        : tr("Day off")}
                  </span>
                </td>
                <td className="px-3 text-right tabular-nums">{st.level}</td>
                <td className="px-3 text-right tabular-nums">
                  {st.rating.toFixed(1)}
                </td>
                <td className="px-3 text-right tabular-nums">{st.hoursWeek}</td>
                <td
                  className={`pr-5 pl-3 text-right tabular-nums ${st.late ? "text-[#e5484d]" : "text-g-faint"}`}
                >
                  {st.late}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One department: who is in it, filtered by on shift or not; a tap opens the person. */
export function TeamGroupPage({
  group,
  team,
  offIds,
  onClose,
  onOpen,
}: {
  group: Group;
  team: Person[];
  offIds: string[];
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const tr = useTr();
  const [view, setView] = useState<"all" | "on" | "off">("all");
  const people = team.filter((p) => groupOf(p) === group);
  const shown = people.filter(
    (p) => view === "all" || (view === "on" ? p.onShift : !p.onShift),
  );
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr(GROUP_NAMES[group])}
      title={false}
    >
      <div className="mx-auto max-w-[620px] px-5 pt-1 pb-10">
        <h2 className="text-[28px] leading-tight font-bold tracking-[-0.025em]">
          {tr(GROUP_NAMES[group])}
        </h2>
        <p className="mt-0.5 text-[14px] text-g-muted">
          {tr("{a} on shift of {b}", {
            a: people.filter((p) => p.onShift).length,
            b: people.length,
          })}
        </p>
        <div className="no-scrollbar -mx-5 mt-5 flex gap-1.5 overflow-x-auto px-5">
          {(
            [
              ["all", tr("Everyone"), people.length],
              ["on", tr("On shift"), people.filter((p) => p.onShift).length],
              [
                "off",
                tr("Not on shift"),
                people.filter((p) => !p.onShift).length,
              ],
            ] as const
          ).map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => (haptic("tick"), setView(id))}
              className={`press flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold whitespace-nowrap transition-colors ${view === id ? "bg-g-ink text-white [[data-scheme=dark]_&]:bg-[#fff] [[data-scheme=dark]_&]:text-[#0b0b0f]" : "bg-g-fill text-g-ink-2"}`}
            >
              {label}
              <span
                className={`tabular-nums ${view === id ? "text-white/60" : "text-g-faint"}`}
              >
                {n}
              </span>
            </button>
          ))}
        </div>
        {shown.length ? (
          <div
            key={view}
            className="animate-rise mt-4 rounded-[24px] bg-g-fill p-1"
          >
            {shown.map((p) => (
              <PersonRow
                key={p.id}
                p={p}
                disabled={offIds.includes(p.id)}
                onOpen={() => onOpen(p.id)}
              />
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-full bg-g-fill px-5 py-3.5 text-[14px] text-g-muted">
            {tr("Nobody here right now")}
          </p>
        )}
      </div>
    </Sheet>
  );
}
