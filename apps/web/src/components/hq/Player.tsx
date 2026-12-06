"use client";

import { rolesStore } from "@/lib/demo-hr";

import {
  ListTodo,
  AlarmClock,
  Award,
  BriefcaseBusiness,
  CalendarDays,
  Clock,
  Coins,
  Pencil,
  Receipt,
  Cake,
  ChevronRight,
  Crown,
  Flame,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Timer,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { Person } from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { LIVE } from "@/lib/live";
import { hqLive } from "@/lib/console-live";
import { dbQuests } from "@/lib/live-ops";
import { badgeStore, ICONS } from "@/lib/demo-game";
import { clockStore } from "@/lib/demo-shifts";
import { createStore } from "@/lib/store";
import { nowHM, tasksStore } from "@/lib/team-stores";
import { Sheet } from "@/components/guest/ui";
import { type ArtName } from "@/components/system/Art";
import { BarsWidget, IconStat } from "@/components/system/Widgets";
import { BadgeEmblem, QuestMedal, type Tier } from "@/components/crew/Emblems";
import { compactMoney } from "@/components/crew/CrewApp";
import { useTr } from "@/components/crew/prefs";
import {
  Caption,
  Face,
  groupOf,
  roleName,
  STATION_NAMES,
  staffStats,
  type StaffStats,
} from "./People";

/*
 * A person's page in the admin console, built like a player card in a game:
 * the face in its level ring, today's numbers (each opens its list), the
 * week, skills with how they are counted, quests and badges (each opens its
 * story), the full history (orders, tips, shifts, XP), and what the admin can
 * do: give XP, give a task, award a badge. Demo numbers are steady per person;
 * the backend fills them from domain events.
 */

/* ---------------------------------------------------------------- Data */

type Row = {
  at: string;
  title: string;
  sub?: string;
  value?: string;
  tone?: string;
};
type Skill = {
  id: string;
  name: string;
  value: number;
  how: string;
  raise: string;
};
type Quest = {
  id: string;
  title: string;
  text: string;
  progress: number;
  goal: number;
  reward: string;
  due: string;
  icon: LucideIcon;
};
type Badge = {
  id: string;
  name: string;
  text: string;
  tier: Tier;
  icon: LucideIcon;
};
type Extra = { xp: number; quests: string[]; badges: string[]; log: Row[] };

const extras = createStore<Record<string, Extra>>("yanyin:staff-extra", {}, { sync: "venue" });
const none: Extra = { xp: 0, quests: [], badges: [], log: [] };

const QUESTS: Quest[] = [
  {
    id: "plov",
    title: "Plov master",
    text: "Sell 5 plovs in one shift. Counted from closed bills.",
    progress: 3,
    goal: 5,
    reward: "+150 XP",
    due: "today 23:00",
    icon: Flame,
  },
  {
    id: "sweet",
    title: "Sweet finale",
    text: "Sell 8 desserts today. Any dessert from the menu counts.",
    progress: 6,
    goal: 8,
    reward: "+120 XP",
    due: "end of the day",
    icon: Cake,
  },
  {
    id: "roulette",
    title: "Roulette host",
    text: "Help 5 tables order through Food Roulette this week.",
    progress: 1,
    goal: 5,
    reward: "+150 XP",
    due: "this week",
    icon: Target,
  },
  {
    id: "speed",
    title: "Fast hands",
    text: "Close 10 tickets under 12 minutes in one shift.",
    progress: 4,
    goal: 10,
    reward: "+200 XP",
    due: "today",
    icon: Timer,
  },
  {
    id: "team",
    title: "Team goal of the week",
    text: "The whole team reaches 60M ₫ of sales this week.",
    progress: 69,
    goal: 100,
    reward: "+300 thousand ₫ each",
    due: "Sunday",
    icon: Users,
  },
];
const BADGES: Badge[] = [
  {
    id: "upsell",
    name: "Upsell king",
    text: "Added a drink or a dessert to 30 bills.",
    tier: "gold",
    icon: Crown,
  },
  {
    id: "lightning",
    name: "Lightning",
    text: "Ten orders sent to the kitchen within a minute of the guest choosing.",
    tier: "sapphire",
    icon: Zap,
  },
  {
    id: "mentor",
    name: "Mentor",
    text: "Trained two new people through their first shifts.",
    tier: "silver",
    icon: Users,
  },
  {
    id: "clean",
    name: "Clean station",
    text: "Every closing checklist done for two weeks in a row.",
    tier: "bronze",
    icon: ShieldCheck,
  },
  {
    id: "star",
    name: "Guest star",
    text: "Twenty five-star reviews that name this person.",
    tier: "diamond",
    icon: Star,
  },
];

const seed = (id: string) =>
  [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);

/** Quests from the database: the ones running now that this person plays or the whole team plays. */
function liveQuests(p: Person): Quest[] {
  return dbQuests
    .get()
    .filter((q) => q.status === "active" && (q.mode === "team" || q.players.some((x) => x.id === p.id)))
    .map((q) => ({
      id: q.id,
      title: q.title,
      text: q.text,
      progress: Math.round(q.mode === "team" ? q.team : (q.players.find((x) => x.id === p.id)?.value ?? 0)),
      goal: Math.max(1, Math.round(Number(q.target))),
      reward: q.bonus ? `+${compactMoney(q.bonus)}` : `+${q.xp} XP`,
      due: q.endsAt ? new Date(q.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "",
      icon: ICONS[q.icon] ?? Target,
    }));
}
/** The venue's badges as the hq quests screen keeps them. */
function liveBadgeCatalog(): (Badge & { earned: string[] })[] {
  return badgeStore.get().map((b) => ({
    id: b.id,
    name: b.name,
    text: b.text,
    tier: b.tier,
    icon: ICONS[b.icon] ?? Star,
    earned: b.earned.map((e) => e.id),
  }));
}

/** A real person on a live console: only what the database knows, nothing made up (ADR-045). */
function livePlayer(p: Person, tr: (en: string, v?: Record<string, string | number>) => string) {
  const d = hqLive.get();
  const tz = d?.timezone;
  const today = new Date().toDateString();
  const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const mine = (d?.orders ?? [])
    .filter((o) => o.waiterId === p.id && new Date(o.openedAt).toDateString() === today)
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const pays = (d?.payments ?? []).filter((x) => x.status === "confirmed");
  const table = (id: string | null) => d?.tables.find((t) => t.id === id)?.number;
  const orders: Row[] = mine.map((o) => {
    const items = o.items.filter((i) => !i.voided);
    const paid = pays.filter((x) => x.orderId === o.id).reduce((n, x) => n + x.amount, 0);
    const sum = paid || items.reduce((n, i) => n + i.price * i.qty, 0);
    const t = table(o.tableId);
    return {
      at: hm(o.openedAt),
      title: t ? tr("Table {n}", { n: t }) : tr("Takeaway"),
      sub: tr("{n} dish|{n} dishes", { n: items.reduce((n, i) => n + i.qty, 0) }),
      value: compactMoney(sum),
    };
  });
  const ids = new Set(mine.map((o) => o.id));
  const tips: Row[] = pays
    .filter((x) => x.tip > 0 && x.orderId && ids.has(x.orderId))
    .map((x) => ({ at: hm(x.at), title: tr(x.method === "cash" ? "Cash" : x.method === "card" ? "Card" : "VietQR"), value: compactMoney(x.tip) }));
  const clock = clockStore.get()[p.id];
  const shifts: Row[] = clock?.in ? [{ at: tr("Today"), title: `${clock.in}–${clock.out ?? "…"}`, value: "" }] : [];
  const badgeCat = liveBadgeCatalog();
  return {
    skills: [] as Skill[],
    quests: liveQuests(p),
    badges: badgeCat.filter((b) => b.earned.includes(p.id)) as Badge[],
    week: [0, 0, 0, 0, 0, 0, 0],
    day: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    orders,
    tips,
    shifts,
    shiftDays: [] as {
      day: string; date: number; plan: string; fact: string; late: number; hours: number; rating: number; bills: number; tips: number; live: boolean;
    }[],
    xp: [] as Row[],
  };
}

function player(
  p: Person,
  st: StaffStats,
  tr: (en: string, v?: Record<string, string | number>) => string,
) {
  if (LIVE) return livePlayer(p, tr);
  const s = seed(p.id);
  const g = groupOf(p);
  const hall = g === "hall";
  const station = g === "bar" || g === "kitchen";
  const skill = (
    id: string,
    name: string,
    k: number,
    how: string,
    raise: string,
  ): Skill => ({ id, name, value: LIVE ? 0 : 48 + ((s * k) % 47), how, raise });
  const skills: Skill[] = [
    hall
      ? skill(
          "speed",
          "Service speed",
          3,
          "Minutes from a guest sitting down to the first order reaching the kitchen.",
          "Greet the table in the first two minutes; use the QR menu to let guests order themselves.",
        )
      : station
        ? skill(
            "speed",
            "Ticket speed",
            3,
            "Minutes from a ticket coming in to it being ready, against the dish's target time.",
            "Start tickets as soon as they come in; prep before the rush.",
          )
        : skill(
            "control",
            "Control",
            3,
            "Checklists checked on time and items out of range closed.",
            "Check the opening checklists before 11:00.",
          ),
    hall
      ? skill(
          "upsell",
          "Upsell",
          5,
          "Share of bills with a drink or a dessert added by this waiter.",
          "Offer a drink with the main and a dessert with the bill.",
        )
      : station
        ? skill(
            "accuracy",
            "Accuracy",
            5,
            "Share of dishes sent back or remade.",
            "Read the notes on the ticket before starting.",
          )
        : skill(
            "team",
            "Team",
            5,
            "How the team rates the shifts this person leads.",
            "Brief the team before the shift; answer questions in the chat.",
          ),
    skill(
      "guests",
      hall ? "Hospitality" : "Quality",
      7,
      hall
        ? "Average guest rating on bills this person served."
        : "Guest ratings on dishes from this station.",
      hall
        ? "Ask how everything is at the second visit to the table."
        : "Taste before sending; keep portions to the photo.",
    ),
    skill(
      "time",
      "Punctuality",
      11,
      "Shifts started on time by the door QR, out of all shifts this month.",
      "Clock in by the door QR before the shift starts.",
    ),
    skill(
      "lists",
      "Checklists",
      13,
      "Items done on time, with photos and readings where needed.",
      "Do the opening part before the first guests.",
    ),
  ];
  const quests = (
    hall
      ? ["plov", "sweet", "roulette"]
      : station
        ? ["speed", "team"]
        : ["team"]
  ).map((id) => QUESTS.find((q) => q.id === id)!);
  const badges = (
    hall ? ["upsell", "lightning"] : station ? ["clean"] : ["mentor"]
  ).map((id) => BADGES.find((b) => b.id === id)!);
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const week = day.map((_, i) =>
    i > 4 ? 0 : i === 4 ? 3 : 6 + ((s + i * 3) % 4),
  );
  const times = ["12:05", "12:18", "12:31", "12:44", "11:52", "11:30", "11:12"];
  const orders: Row[] = Array.from({ length: hall ? 7 : 6 }, (_, i) => {
    const sum = 280_000 + ((s * (i + 3)) % 9) * 95_000;
    return hall
      ? {
          at: times[i]!,
          title: tr("Table {n}", { n: 1 + ((s + i * 5) % 12) }),
          sub: tr("{n} dish|{n} dishes", { n: 2 + ((s + i) % 4) }),
          value: compactMoney(sum),
        }
      : {
          at: times[i]!,
          title: tr("Table {n}", { n: 1 + ((s + i * 5) % 12) }),
          sub: tr("{n} dish|{n} dishes", { n: 1 + ((s + i) % 3) }),
          value: tr("{n} min", { n: 6 + ((s + i) % 8) }),
        };
  });
  const tips: Row[] = orders.slice(0, 5).map((o, i) => ({
    at: o.at,
    title: o.title,
    sub: tr(["VietQR", "Card", "Cash"][i % 3]!),
    value: compactMoney(40_000 + ((s * (i + 2)) % 6) * 20_000),
  }));
  const shifts: Row[] = day.slice(0, 5).map((d, i) => ({
    at: tr(d),
    title: `${["09:52", "10:00", "10:05", "09:58", "10:30"][i]}–${["18:10", "18:00", "22:05", "18:02", "—"][i]}`,
    sub: i === 2 && st.late ? tr("Late {n} min", { n: 12 }) : undefined,
    value: week[i] ? `${week[i]} ${tr("h")}` : "",
    tone: i === 2 && st.late ? "text-g-orange" : undefined,
  }));
  // The week's shifts in full: plan against fact, lateness, the shift's rating, what it brought.
  const shiftDays = day.slice(0, 5).map((d, i) => ({
    day: tr(d),
    date: 9 + i,
    plan: [
      "10:00–18:00",
      "10:00–18:00",
      "10:00–22:00",
      "10:00–18:00",
      "10:30–22:00",
    ][i]!,
    fact: `${["09:52", "10:00", "10:12", "09:58", "10:30"][i]}–${["18:10", "18:00", "22:05", "18:02", "…"][i]}`,
    late: i === 2 && st.late ? 12 : 0,
    hours: week[i] ?? 0,
    rating: [4.9, 4.7, 4.6, 5, 4.8][(s + i) % 5]!,
    bills: hall ? 9 + ((s + i) % 7) : 0,
    tips: hall ? 180_000 + ((s * (i + 1)) % 5) * 60_000 : 0,
    live: i === 4,
  }));
  const xp: Row[] = [
    { at: "12:40", title: `${tr("Plov master")} · 3/5`, value: "+30 XP" },
    { at: "11:06", title: tr("Checklist: opening done"), value: "+60 XP" },
    { at: tr("Yesterday"), title: tr("Five-star review"), value: "+50 XP" },
    { at: tr("Yesterday"), title: tr("Sweet finale done"), value: "+120 XP" },
  ];
  return {
    skills,
    quests,
    badges,
    week,
    day,
    orders,
    tips,
    shifts,
    shiftDays,
    xp,
  };
}

/* ---------------------------------------------------------------- Page */

type Open =
  | { kind: "list"; title: string; sub: string; rows: Row[] }
  | { kind: "shifts" }
  | { kind: "skill"; skill: Skill }
  | { kind: "quest"; quest: Quest }
  | { kind: "badge"; badge: Badge }
  | { kind: "give-xp" }
  | { kind: "give-task" }
  | { kind: "give-badge" };

export function PersonPage({
  p,
  disabled,
  onClose,
  onEdit,
  onWrite,
  onHR,
  self,
  me,
}: {
  /** Who is giving tasks from this page (the signed-in admin or owner). */
  me: string;
  p: Person;
  disabled: boolean;
  onClose: () => void;
  onEdit: () => void;
  /** Pay, documents, time off, notes, letting go (owner and admin). */
  onHR: () => void;
  onWrite: () => void;
  self: boolean;
}) {
  const tr = useTr();
  const base = staffStats(p);
  const all = extras.use();
  const ex = all[p.id] ?? none;
  const st = { ...base, xp: base.xp + ex.xp };
  const level =
    st.xp >= st.next ? { ...st, level: st.level + 1, xp: st.xp - st.next } : st;
  const data = useMemo(() => player(p, base, tr), [p, base, tr]);
  const questCat = LIVE ? data.quests : QUESTS;
  const badgeCat: Badge[] = LIVE ? liveBadgeCatalog() : BADGES;
  const quests = [
    ...data.quests,
    ...ex.quests
      .map((id) => questCat.find((q) => q.id === id))
      .filter((q): q is Quest => !!q)
      .filter((q) => !data.quests.includes(q)),
  ].map((q) =>
    ex.quests.includes(q.id) && !data.quests.includes(q)
      ? { ...q, progress: 0 }
      : q,
  );
  const badges = [
    ...data.badges,
    ...badgeCat.filter(
      (b) => ex.badges.includes(b.id) && !data.badges.some((x) => x.id === b.id),
    ),
  ];
  const [open, setOpen] = useState<Open | null>(null);
  const [tab, setTab] = useState<"all" | "orders" | "tips" | "shifts" | "xp">(
    groupOf(p) === "hall" ? "orders" : "shifts",
  );
  const g = groupOf(p);
  const save = (fn: (e: Extra) => Extra) =>
    extras.set({ ...all, [p.id]: fn(ex) });
  const roles = [
    ...p.roles.map((r) => tr(roleName(r, rolesStore.get()))),
    ...p.stations.map((s) => tr(STATION_NAMES[s])),
  ].join(" · ");
  const trRow = (r: Row): Row => r;
  const history: Record<"orders" | "tips" | "shifts" | "xp", Row[]> = {
    orders: data.orders,
    tips: data.tips,
    shifts: data.shifts,
    xp: [...ex.log, ...data.xp],
  };
  const list = (title: string, sub: string, rows: Row[]) => () => (
    haptic("light"),
    setOpen({ kind: "list", title, sub, rows })
  );
  const todayArt: ArtName[] =
    g === "hall"
      ? ["orders", "sales", "tips", "check"]
      : g === "lead"
        ? ["checklist", "orders", "check", "guests"]
        : ["kitchen", "shifts", "bell", "checklist"];
  const todayList = [data.orders, data.orders, data.tips, data.orders];

  return (
    <Sheet
      open
      onClose={onClose}
      label={p.name}
      title={false}
      footer={
        <div className="mx-auto flex max-w-[560px] justify-center gap-2">
          {!self && (
            <ActionChip
              icon={Send}
              label={tr("Write")}
              onClick={onWrite}
              primary
            />
          )}
          <ActionChip
            icon={BriefcaseBusiness}
            label={tr("Employment")}
            onClick={onHR}
          />
          <ActionChip icon={Pencil} label={tr("Edit")} onClick={onEdit} />
        </div>
      }
    >
      <div className="mx-auto max-w-[560px] px-5 pt-1 pb-10">
        {/* The player: face in the level ring, name, work, where now; what the admin can give. */}
        <div className="flex flex-col items-center text-center">
          <LevelRing p={p} st={level} off={disabled} />
          <h2 className="mt-3 text-[24px] leading-tight font-bold tracking-[-0.02em]">
            {p.name}
          </h2>
          <p className="mt-0.5 text-[13.5px] text-g-muted">
            <span className="font-semibold text-g-blue">@{p.handle}</span> ·{" "}
            {roles}
          </p>
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 text-[13px] text-g-ink-2">
            <span
              className={`size-1.5 rounded-full ${disabled ? "bg-[#e5484d]" : p.onShift ? "bg-[#22c55e]" : "bg-g-faint"}`}
            />
            {disabled
              ? tr("Access is off")
              : st.since
                ? tr("On shift since {t}", { t: st.since })
                : tr("Off today")}
            <span className="text-g-faint">·</span>
            <span className="text-g-muted tabular-nums">
              {level.xp.toLocaleString("ru-RU")} /{" "}
              {level.next.toLocaleString("ru-RU")} XP
            </span>
          </p>
          <div className="mt-4 flex gap-1.5">
            {(
              [
                ["give-xp", "XP", Plus],
                ["give-task", tr("Task"), ListTodo],
                ["give-badge", tr("Badge"), Award],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => (haptic("light"), setOpen({ kind: k }))}
                className="press flex h-9 items-center gap-1.5 rounded-full bg-g-fill px-3.5 text-[13px] font-semibold"
              >
                <Icon size={15} strokeWidth={2.2} className="text-g-blue" />{" "}
                {label}
              </button>
            ))}
          </div>
        </div>

        <Caption>{tr("Today")}</Caption>
        <div className="grid grid-cols-2 gap-2.5">
          {base.today.map((x, i) => (
            <button
              key={x.label}
              type="button"
              onClick={list(tr(x.label), tr("Today"), todayList[i]!.map(trRow))}
              className="press relative block text-left"
            >
              <IconStat
                title={tr(x.label)}
                art={todayArt[i]!}
                value={x.value}
                sub={tr("Tap for the list")}
              />
            </button>
          ))}
        </div>

        <Caption>{tr("This week")}</Caption>
        {!LIVE && <BarsWidget
          title={tr("Hours by day")}
          labels={data.day.map((d) => tr(d))}
          values={data.week}
          unit={tr("h")}
          now={4}
          initial={4}
        />}
        {/* The week in four tiles; any of them opens the shifts in full. */}
        <div className="mt-2.5 grid grid-cols-4 gap-2">
          {(
            [
              [Clock, `${base.hoursWeek}`, tr("hours"), ""],
              [CalendarDays, `${base.shiftsWeek}`, tr("shifts"), ""],
              [
                AlarmClock,
                `${base.late}`,
                tr("late"),
                base.late ? "text-g-orange" : "",
              ],
              [Star, base.rating.toFixed(1), tr("rating"), ""],
            ] as const
          ).map(([I, v, l, c], i) => (
            <button
              key={i}
              type="button"
              onClick={() => (haptic("light"), setOpen({ kind: "shifts" }))}
              className="press flex flex-col items-center gap-1 rounded-[20px] bg-g-fill px-1 py-3"
            >
              <I
                size={16}
                className={
                  i === 3
                    ? "fill-[#f5a524] text-[#f5a524]"
                    : i === 2 && base.late
                      ? "text-g-orange"
                      : "text-g-blue"
                }
              />
              <span
                className={`live text-[19px] leading-none font-bold tabular-nums ${c}`}
              >
                {v}
              </span>
              <span className="text-[11.5px] text-g-muted">{l}</span>
            </button>
          ))}
        </div>

        {data.skills.length > 0 && <Caption>{tr("Skills")}</Caption>}
        {data.skills.length > 0 && <div className="divide-y divide-g-line rounded-[24px] bg-g-fill px-4">
          {data.skills.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => (
                haptic("light"),
                setOpen({ kind: "skill", skill: k })
              )}
              className="press flex w-full items-center gap-3 py-3 text-left"
            >
              <span className="w-[42%] shrink-0 truncate text-[14px] font-semibold">
                {tr(k.name)}
              </span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-g-card">
                <span
                  className="blue-grad block h-full rounded-full"
                  style={{ width: `${k.value}%` }}
                />
              </span>
              <span className="w-7 shrink-0 text-right text-[13px] font-bold tabular-nums">
                {k.value}
              </span>
              <ChevronRight size={15} className="shrink-0 text-g-faint" />
            </button>
          ))}
        </div>}

        <Caption
          aside={
            <span className="normal-case tracking-normal">
              {tr("Checklist")} {base.checklist[0]}/{base.checklist[1]}
            </span>
          }
        >
          {tr("Quests")}
        </Caption>
        <div className="divide-y divide-g-line rounded-[24px] bg-g-fill px-3">
          {!quests.length && (
            <p className="py-4 text-center text-[14px] text-g-muted">{tr("No quests yet. A quest started in Quests shows here with its progress.")}</p>
          )}
          {quests.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => (
                haptic("light"),
                setOpen({ kind: "quest", quest: q })
              )}
              className="press flex w-full items-center gap-3 py-2.5 text-left"
            >
              <QuestMedal
                state={q.progress >= q.goal ? "done" : "active"}
                icon={q.icon}
                size={42}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[14.5px] font-semibold">
                    {tr(q.title)}
                  </span>
                  <span className="shrink-0 text-[12.5px] text-g-muted tabular-nums">
                    {q.progress}/{q.goal}
                  </span>
                </span>
                <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-g-card">
                  <span
                    className="block h-full rounded-full bg-g-blue"
                    style={{ width: `${(q.progress / q.goal) * 100}%` }}
                  />
                </span>
                <span className="mt-1 block text-[12px] font-medium text-g-blue">
                  {tr(q.reward)}
                </span>
              </span>
            </button>
          ))}
        </div>

        <Caption>{tr("Badges")}</Caption>
        <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5">
          {badges.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => (
                haptic("light"),
                setOpen({ kind: "badge", badge: b })
              )}
              className="press flex w-[84px] shrink-0 flex-col items-center gap-1 text-center"
            >
              <BadgeEmblem tier={b.tier} icon={b.icon} earned size={72} />
              <span className="line-clamp-2 text-[12px] leading-tight font-semibold">
                {tr(b.name)}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => (haptic("light"), setOpen({ kind: "give-badge" }))}
            className="press flex w-[84px] shrink-0 flex-col items-center gap-1 text-center"
          >
            <span className="grid size-[72px] place-items-center rounded-full border border-dashed border-g-faint/60 text-g-muted">
              <Plus size={22} strokeWidth={2} />
            </span>
            <span className="text-[12px] font-semibold text-g-muted">
              {tr("Award")}
            </span>
          </button>
        </div>

        <Caption>{tr("History")}</Caption>
        <div className="no-scrollbar -mx-5 flex gap-1.5 overflow-x-auto px-5">
          {(
            [
              ["all", tr("All")],
              ["orders", g === "hall" ? tr("Orders") : tr("Tickets")],
              ["tips", tr("Tips")],
              ["shifts", tr("Shifts")],
              ["xp", "XP"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => (haptic("tick"), setTab(id))}
              className={`press h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${tab === id ? "bg-g-ink text-white [[data-scheme=dark]_&]:bg-[#fff] [[data-scheme=dark]_&]:text-[#0b0b0f]" : "bg-g-fill text-g-ink-2"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <Journal
          key={tab}
          kinds={tab === "all" ? ["orders", "tips", "shifts", "xp"] : [tab]}
          history={history}
          hall={g === "hall"}
        />
      </div>

      {open?.kind === "list" && (
        <Sheet
          open
          onClose={() => setOpen(null)}
          label={open.title}
          title={false}
        >
          <div className="px-5 pt-1 pb-10">
            <h2 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">
              {open.title}
            </h2>
            <p className="mt-0.5 text-[14px] text-g-muted">
              {p.name} · {open.sub}
            </p>
            <Rows rows={open.rows} className="mt-5" />
          </div>
        </Sheet>
      )}
      {open?.kind === "shifts" && (
        <Sheet
          open
          onClose={() => setOpen(null)}
          label={tr("Shifts")}
          title={false}
        >
          <div className="px-5 pt-1 pb-10">
            <h2 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">
              {tr("Shifts")}
            </h2>
            <p className="mt-0.5 text-[14px] text-g-muted">
              {p.name} · {tr("9–15 November")}
            </p>
            <div className="mt-4 grid grid-cols-4 gap-2">
              {[
                [tr("hours"), String(base.hoursWeek)],
                [tr("shifts"), String(base.shiftsWeek)],
                [tr("late"), base.late ? tr("{n} min", { n: 12 }) : "0"],
                [tr("rating"), base.rating.toFixed(1)],
              ].map(([k, v]) => (
                <div
                  key={k}
                  className="rounded-[18px] bg-g-fill p-2.5 text-center"
                >
                  <p className="text-[17px] font-bold tabular-nums">{v}</p>
                  <p className="text-[11.5px] text-g-muted">{k}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-2">
              {data.shiftDays.map((d) => (
                <div key={d.date} className="rounded-[20px] bg-g-fill p-3.5">
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-g-card leading-none">
                      <span className="text-center">
                        <span className="block text-[15px] font-bold tabular-nums">
                          {d.date}
                        </span>
                        <span className="text-[10.5px] text-g-muted capitalize">
                          {d.day}
                        </span>
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14.5px] font-semibold tabular-nums">
                        {d.fact}
                      </span>
                      <span className="block text-[12.5px] text-g-muted tabular-nums">
                        {tr("planned {t}", { t: d.plan })}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[14.5px] font-bold tabular-nums">
                        {d.live ? tr("now") : `${d.hours} ${tr("h")}`}
                      </span>
                      <span className="flex items-center justify-end gap-0.5 text-[12.5px] text-g-muted">
                        <Star
                          size={11}
                          className="fill-[#f5a524] text-[#f5a524]"
                          strokeWidth={0}
                        />{" "}
                        {d.rating.toFixed(1)}
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${d.late ? "chip-orange" : "chip-green"}`}
                    >
                      {d.late
                        ? tr("Late {n} min", { n: d.late })
                        : tr("on time")}
                    </span>
                    {d.bills > 0 && (
                      <span className="rounded-full bg-g-card px-2.5 py-1 text-[12px] font-semibold">
                        {tr("{n} bills", { n: d.bills })}
                      </span>
                    )}
                    {d.tips > 0 && (
                      <span className="rounded-full bg-g-card px-2.5 py-1 text-[12px] font-semibold">
                        {tr("tips {sum}", { sum: compactMoney(d.tips) })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Sheet>
      )}
      {open?.kind === "skill" && (
        <Info
          onClose={() => setOpen(null)}
          label={tr(open.skill.name)}
          head={<SkillDial value={open.skill.value} />}
        >
          <Para title={tr("How it is counted")}>{tr(open.skill.how)}</Para>
          <Para title={tr("How to raise it")}>{tr(open.skill.raise)}</Para>
          <p className="mt-4 text-[12.5px] text-g-muted">
            {tr(
              "Skills come from the last 30 days of work and update after every shift.",
            )}
          </p>
        </Info>
      )}
      {open?.kind === "quest" && (
        <Info
          onClose={() => setOpen(null)}
          label={tr(open.quest.title)}
          head={
            <QuestMedal
              state={open.quest.progress >= open.quest.goal ? "done" : "active"}
              icon={open.quest.icon}
              size={120}
            />
          }
        >
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-g-fill">
            <div
              className="blue-grad h-full rounded-full"
              style={{
                width: `${(open.quest.progress / open.quest.goal) * 100}%`,
              }}
            />
          </div>
          <p className="mt-2 flex justify-between text-[13px] text-g-muted tabular-nums">
            <span>
              {open.quest.progress}/{open.quest.goal}
            </span>
            <span>
              {tr("Until")} {tr(open.quest.due)}
            </span>
          </p>
          <Para title={tr("What to do")}>{tr(open.quest.text)}</Para>
          <Para title={tr("Reward")}>{tr(open.quest.reward)}</Para>
        </Info>
      )}
      {open?.kind === "badge" && (
        <Info
          onClose={() => setOpen(null)}
          label={tr(open.badge.name)}
          head={
            <BadgeEmblem
              tier={open.badge.tier}
              icon={open.badge.icon}
              earned
              size={132}
            />
          }
        >
          <Para title={tr("Earned for")}>{tr(open.badge.text)}</Para>
          <p className="mt-4 text-[12.5px] text-g-muted">
            {tr(
              "Shown on the profile and in the team list; everyone on the team sees it.",
            )}
          </p>
        </Info>
      )}
      {open?.kind === "give-xp" && (
        <GiveXp
          name={p.name}
          onClose={() => setOpen(null)}
          onGive={(n, why) => {
            save((e) => ({
              ...e,
              xp: e.xp + n,
              log: [{ at: tr("Now"), title: why, value: `+${n} XP` }, ...e.log],
            }));
            setTab("xp");
            setOpen(null);
          }}
        />
      )}
      {open?.kind === "give-task" && (
        <GiveTask
          name={p.name}
          onClose={() => setOpen(null)}
          onGive={(text, due) => {
            tasksStore.set([
              { id: `t${Date.now()}`, title: `@${p.handle} ${text}`, to: p.id, by: me, due, at: nowHM() },
              ...tasksStore.get(),
            ]);
            setOpen(null);
          }}
        />
      )}
      {open?.kind === "give-badge" && (
        <Pick
          title={tr("Award a badge")}
          items={badgeCat.filter((b) => !badges.some((x) => x.id === b.id)).map(
            (b) => ({
              id: b.id,
              title: tr(b.name),
              sub: tr(b.text),
              icon: (
                <BadgeEmblem tier={b.tier} icon={b.icon} earned size={40} />
              ),
            }),
          )}
          empty={tr("All badges are already earned")}
          onClose={() => setOpen(null)}
          onPick={(id) => {
            save((e) => ({
              ...e,
              badges: [...e.badges, id],
              log: [
                {
                  at: tr("Now"),
                  title: `${tr("Badge")}: ${tr(badgeCat.find((b) => b.id === id)?.name ?? "")}`,
                  value: "+100 XP",
                },
                ...e.log,
              ],
              xp: e.xp + 100,
            }));
            setOpen(null);
          }}
        />
      )}
    </Sheet>
  );
}

/* ---------------------------------------------------------------- Parts */

/** The face inside a thin ring that fills with XP towards the next level. */
function LevelRing({
  p,
  st,
  off,
}: {
  p: Person;
  st: StaffStats;
  off: boolean;
}) {
  const R = 44;
  const C = 2 * Math.PI * R;
  return (
    <span className="relative grid size-[100px] place-items-center">
      <svg
        viewBox="0 0 100 100"
        className="absolute inset-0 -rotate-90"
        aria-hidden
      >
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          stroke="var(--g-line)"
          strokeWidth="3.5"
        />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          stroke="var(--g-blue)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - Math.min(1, st.xp / st.next))}
          className="transition-[stroke-dashoffset] duration-1000 ease-out"
        />
      </svg>
      <Face p={p} size={78} off={off} dot={false} />
      <span className="blue-grad absolute -bottom-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ring-2 ring-[var(--g-bg)]">
        {st.level}
      </span>
    </span>
  );
}

function Rows({ rows, className = "" }: { rows: Row[]; className?: string }) {
  return (
    <div
      className={`divide-y divide-g-line rounded-[24px] bg-g-fill px-4 ${className}`}
    >
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-3 py-3">
          <span className="w-[52px] shrink-0 text-[12.5px] text-g-muted tabular-nums">
            {r.at}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-semibold">
              {r.title}
            </span>
            {r.sub && (
              <span
                className={`block truncate text-[12.5px] ${r.tone ?? "text-g-muted"}`}
              >
                {r.sub}
              </span>
            )}
          </span>
          {r.value && (
            <span className="shrink-0 text-[14px] font-semibold tabular-nums">
              {r.value}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** A story page: a big picture, the title, then a few short paragraphs. */
function Info({
  label,
  head,
  children,
  onClose,
}: {
  label: string;
  head: ReactNode;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <Sheet open onClose={onClose} label={label} title={false}>
      <div className="px-5 pt-1 pb-10">
        <div className="animate-pop flex justify-center">{head}</div>
        <h2 className="mt-3 text-center text-[24px] leading-tight font-bold tracking-[-0.02em]">
          {label}
        </h2>
        <div className="mt-5">{children}</div>
      </div>
    </Sheet>
  );
}

function Para({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-3 rounded-[22px] bg-g-fill px-4 py-3.5">
      <p className="text-[12.5px] font-semibold text-g-muted">{title}</p>
      <p className="mt-1 text-[14.5px] leading-snug">{children}</p>
    </div>
  );
}

/** A skill as a dial from 0 to 100. */
function SkillDial({ value }: { value: number }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  return (
    <span className="relative grid size-[128px] place-items-center">
      <svg
        viewBox="0 0 128 128"
        className="absolute inset-0 -rotate-90"
        aria-hidden
      >
        <circle
          cx="64"
          cy="64"
          r={R}
          fill="none"
          stroke="var(--g-line)"
          strokeWidth="8"
        />
        <circle
          cx="64"
          cy="64"
          r={R}
          fill="none"
          stroke="var(--g-blue)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - value / 100)}
        />
      </svg>
      <span className="text-[34px] font-bold tracking-[-0.03em] tabular-nums">
        {value}
      </span>
    </span>
  );
}

function GiveXp({
  name,
  onClose,
  onGive,
}: {
  name: string;
  onClose: () => void;
  onGive: (n: number, why: string) => void;
}) {
  const tr = useTr();
  const [n, setN] = useState(100);
  const [why, setWhy] = useState("Great shift");
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr("Give XP")}
      title={false}
      footer={
        <button
          type="button"
          onClick={() => (haptic("success"), onGive(n, tr(why)))}
          className="blue-grad press flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold"
        >
          <Sparkles size={16} strokeWidth={2.2} />{" "}
          {tr("Give {n} XP to {name}", { n, name })}
        </button>
      }
    >
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">
          {tr("Give XP")}
        </h2>
        <p className="mt-0.5 text-[14px] text-g-muted">
          {tr("It shows in their history with the reason")}
        </p>
        <Caption>{tr("How much")}</Caption>
        <div className="grid grid-cols-4 gap-1.5">
          {[50, 100, 250, 500].map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={n === v}
              onClick={() => (haptic("tick"), setN(v))}
              className={`press h-11 rounded-full text-[14px] font-semibold tabular-nums transition-colors ${n === v ? "blue-grad" : "bg-g-fill"}`}
            >
              +{v}
            </button>
          ))}
        </div>
        <Caption>{tr("For what")}</Caption>
        <div className="flex flex-wrap gap-1.5">
          {[
            "Great shift",
            "Helped the team",
            "Guest praise",
            "Covered a shift",
          ].map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={why === w}
              onClick={() => (haptic("tick"), setWhy(w))}
              className={`press h-9 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors ${why === w ? "bg-g-ink text-white" : "bg-g-fill text-g-ink-2"}`}
            >
              {tr(w)}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

/**
 * A task is the one thing an admin can hand to a person: quests and badges are
 * voluntary, people take them up themselves (ADR-030).
 */
function GiveTask({
  name,
  onClose,
  onGive,
}: {
  name: string;
  onClose: () => void;
  onGive: (text: string, due?: string) => void;
}) {
  const tr = useTr();
  const [text, setText] = useState("");
  const [due, setDue] = useState<string | undefined>(undefined);
  const ok = text.trim().length >= 3;
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr("Give a task")}
      title={false}
      footer={
        <button
          type="button"
          disabled={!ok}
          onClick={() => (haptic("success"), onGive(text.trim(), due))}
          className="blue-grad press flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition-opacity disabled:opacity-40"
        >
          {tr("Send the task")}
        </button>
      }
    >
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">
          {tr("Give a task")}
        </h2>
        <p className="mt-0.5 text-[14px] text-g-muted">{name}</p>
        <Caption>{tr("What to do")}</Caption>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder={tr("For example: count the syrups after the delivery")}
          className="w-full resize-none rounded-[20px] bg-g-fill px-4 py-3 text-[16px] outline-none placeholder:text-g-faint"
        />
        <Caption>{tr("By when")}</Caption>
        <div className="flex flex-wrap gap-1.5">
          {[undefined, "15:00", "17:00", "20:00"].map((d) => (
            <button
              key={d ?? "none"}
              type="button"
              aria-pressed={due === d}
              onClick={() => (haptic("tick"), setDue(d))}
              className={`press h-9 rounded-full px-3.5 text-[13.5px] font-semibold tabular-nums transition-colors ${due === d ? "bg-g-ink text-white" : "bg-g-fill text-g-ink-2"}`}
            >
              {d ?? tr("No time")}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

function Pick({
  title,
  items,
  empty,
  onClose,
  onPick,
}: {
  title: string;
  items: { id: string; title: string; sub: string; icon: ReactNode }[];
  empty: string;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  return (
    <Sheet open onClose={onClose} label={title} title={false}>
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">
          {title}
        </h2>
        {items.length ? (
          <div className="mt-5 divide-y divide-g-line rounded-[24px] bg-g-fill px-3">
            {items.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => (haptic("success"), onPick(it.id))}
                className="press flex w-full items-center gap-3 py-2.5 text-left"
              >
                <span className="shrink-0">{it.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-semibold">
                    {it.title}
                  </span>
                  <span className="block truncate text-[12.5px] text-g-muted">
                    {it.sub}
                  </span>
                </span>
                <Plus
                  size={18}
                  strokeWidth={2.2}
                  className="shrink-0 text-g-blue"
                />
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-5 rounded-full bg-g-fill px-5 py-3.5 text-[14px] text-g-muted">
            {empty}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** A compact action, the size of the XP / Quest / Badge chips: used under every person card. */
export function ActionChip({
  icon: Icon,
  label,
  onClick,
  primary,
}: {
  icon: typeof Send;
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => (haptic("light"), onClick())}
      className={`press flex h-10 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold ${primary ? "blue-grad" : "bg-g-fill"}`}
    >
      <Icon
        size={15}
        strokeWidth={2.2}
        className={primary ? "" : "text-g-blue"}
      />{" "}
      {label}
    </button>
  );
}

const KIND_ICON = {
  orders: Receipt,
  tips: Coins,
  shifts: Clock,
  xp: Sparkles,
} as const;
const KIND_CHIP = {
  orders: "chip-blue",
  tips: "chip-green",
  shifts: "chip-gray",
  xp: "chip-orange",
} as const;

/** History as a journal: one stream by day, each row with a type icon; filters pick the types. */
function Journal({
  kinds,
  history,
  hall,
}: {
  kinds: ("orders" | "tips" | "shifts" | "xp")[];
  history: Record<"orders" | "tips" | "shifts" | "xp", Row[]>;
  hall: boolean;
}) {
  const tr = useTr();
  const rows = kinds.flatMap((k) => history[k].map((r) => ({ ...r, k })));
  // Times of today first, then the days ("Yesterday", weekdays).
  const today = rows
    .filter((r) => /^\d{1,2}:\d{2}$/.test(r.at))
    .sort((a, b) => b.at.localeCompare(a.at));
  const earlier = rows.filter((r) => !/^\d{1,2}:\d{2}$/.test(r.at));
  const group = (title: string, list: typeof rows) =>
    list.length > 0 && (
      <div key={title}>
        <p className="mt-4 mb-1.5 px-1 text-[12px] font-semibold tracking-[0.05em] text-g-muted uppercase">
          {title}
        </p>
        <div className="divide-y divide-g-line rounded-[22px] bg-g-fill px-3">
          {list.map((r, i) => {
            const I = KIND_ICON[r.k];
            return (
              <div key={i} className="flex items-center gap-3 py-2.5">
                <span
                  className={`grid size-9 shrink-0 place-items-center rounded-full ${KIND_CHIP[r.k]}`}
                >
                  <I size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-semibold">
                    {r.title}
                  </span>
                  <span
                    className={`block truncate text-[12.5px] ${r.tone ?? "text-g-muted"}`}
                  >
                    {r.at}
                    {r.sub ? ` · ${r.sub}` : ""}
                  </span>
                </span>
                {r.value && (
                  <span
                    className={`shrink-0 text-[14px] font-semibold tabular-nums ${r.k === "xp" ? "text-g-blue" : r.k === "tips" ? "text-g-green" : ""}`}
                  >
                    {r.value}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  return (
    <div className="animate-rise">
      {group(tr("Today"), today)}
      {group(tr("Earlier"), earlier)}
      {!rows.length && (
        <p className="mt-3 rounded-[20px] bg-g-fill p-4 text-[14px] text-g-muted">
          {tr(hall ? "Nothing yet today" : "Nothing yet today")}
        </p>
      )}
    </div>
  );
}
