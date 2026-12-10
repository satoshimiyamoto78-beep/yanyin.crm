"use client";

import { checklistRuns, runFor, saveRun, todayIso } from "@/lib/checklist-runs";
import { compactMoney as compactCur, money as moneyCur, sym } from "@/lib/currency";

import { LIVE } from "@/lib/live";
import { formatMoney, levelFromXp, questPercent } from "@yanyin/domain";
import { Bell, CakeSlice, ChefHat, CalendarDays, Check, ChevronRight, Clock, Coffee, CookingPot, Eye, EyeOff, LayoutGrid, ScanLine, Search, Info, MessagesSquare, Crown, Dices, Handshake, Moon, Martini, Flame, Heart, Recycle, Star, TrendingUp, Trophy, Users, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { CrewData, CrewQuest } from "@/lib/demo-crew";
import { haptic } from "@/lib/haptics";
import { PeekCard, Reveal, useLongPress } from "@/components/guest/motion";
import { TipsCarousel } from "./TipsCarousel";
import { HOME_BLOCKS, HOME_IDS, STRIP_IDS, STRIP_TILES, useStripLayout, type HomeBlock, type StripTile } from "./HomeLayout";
import { useBlockLayout } from "@/components/system/BlockLayout";
import { EditableBlocks } from "@/components/system/EditableBlocks";
import { ArrangeStrip, stripWords } from "@/components/system/EditableStrip";
import { BadgeEmblem, type Tier } from "./Emblems";
import { useTr } from "./prefs";
import { BadgesPage, QuestsPage } from "./Collections";
import { ChecklistCard, ChecklistPage } from "./Checklist";
import { ClockCard, MyTasks } from "./ShiftTools";
import { ChatPage, useChatUnread } from "./ShiftChat";
import { joinedStore, liveStore } from "@/lib/demo-game";
import { crewRolesStore, ROLE_PACKS } from "@/lib/crew-roles";
import { useHandles, withHandles } from "@/lib/handles";
import { CHECKLIST_OWNER, TEAM, WAITER_CHECKLIST, WAITER_RUN } from "@/lib/demo-team";
import { BAR_CHECKLIST, BAR_RUN, KITCHEN_CHECKLIST, KITCHEN_RUN } from "@/lib/demo-kitchen";
import { NorthSky } from "@/components/system/NorthSky";
import { StripBig, StripSquare } from "@/components/system/Strip";
import type { ArtName } from "@/components/system/Art";
import { ThemeToggle } from "@/components/system/ThemeToggle";

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];

export const QUEST_ICON: Record<string, LucideIcon> = {
  "plov-master": CookingPot,
  "sweet-finish": CakeSlice,
  "five-stars": Star,
  "shashlik-sunday": Flame,
  "roulette-host": Dices,
};
/** Each badge's metal: how rare and hard it is. */
export const BADGE_TIER: Record<string, Tier> = { upsell: "gold", speed: "sapphire", fav: "diamond", waste: "silver", team: "bronze", night: "sapphire", roulette: "gold", sommelier: "silver" };
export const BADGE_ICON: Record<string, LucideIcon> = { upsell: Crown, speed: Zap, fav: Heart, waste: Recycle, team: Handshake, night: Moon, roulette: Dices, sommelier: Martini };

/** Short money for tiles: 4 820 000 → 4.8M, 210 000 → 210k. */
function short(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

/** Counts from 0 to `to` once on mount (respects reduced motion). */
function useCountUp(to: number, ms = 900): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- jump straight to the final value
      setV(to);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return v;
}

/** Segmented half-ring gauge (Boltshift-style) for the team goal. */
function Gauge({ percent }: { percent: number }) {
  const segs = 18;
  const lit = Math.round((percent / 100) * segs);
  return (
    <svg viewBox="0 0 200 110" className="w-full max-w-[260px]" aria-hidden>
      {Array.from({ length: segs }, (_, i) => {
        const a = Math.PI - (i + 0.5) * (Math.PI / segs);
        const r1 = 70;
        const r2 = 96;
        const x1 = 100 + r1 * Math.cos(a);
        const y1 = 104 - r1 * Math.sin(a);
        const x2 = 100 + r2 * Math.cos(a);
        const y2 = 104 - r2 * Math.sin(a);
        const on = i < lit;
        return (
          <line
            key={i}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            strokeWidth={9}
            strokeLinecap="round"
            stroke={on ? `rgb(${Math.round(142 - (142 - 47) * (i / segs))},${Math.round(168 - (168 - 91) * (i / segs))},255)` : "rgba(47,91,255,0.12)"}
            style={{ transition: `stroke 0.4s ${i * 40}ms` }}
          />
        );
      })}
    </svg>
  );
}

/**
 * yanyin.crew — the waiter's own page: level, today's numbers, streak, the team
 * goal and quests. Same white, black and blue system as the guest menu (ADR-013).
 */
type CrewHot = { busy: number; tables: number; bills: number; openOrders: number; inKitchen: number; bookings: number; nextBooking?: string };

export function CrewBoard({
  data,
  embedded,
  hot,
  station,
  onGo,
  onNotify,
  onScan,
  startPage,
  onStartPageClose,
  dark = false,
  onTheme,
  onProfile,
  onInbox,
  onSearch,
  unread = 0,
  photo,
  name,
}: {
  data: CrewData;
  embedded?: boolean;
  /** Live counters for the hot buttons (tables, orders, bookings). */
  hot?: CrewHot;
  /** A cook or bartender without the hall pack: the big tile shows their station queue instead of the tables (ADR-027). */
  /** A station role (bar, kitchen, hookah) with no hall role: the home is about its queue, not tables and money. */
  station?: { pack: "bar" | "kitchen" | "hookah"; art: ArtName; title: string; sub: string; hot: boolean; onOpen: () => void; /** Tickets this person finished this shift. */ done: number };
  onGo?: (tab: "tables" | "orders" | "bookings" | "settings") => void;
  onNotify?: (title: string, text?: string) => void;
  onScan?: () => void;
  /** Open a page at once (the quests, from the cabinet); closing it calls onStartPageClose. */
  startPage?: "yours" | "chat";
  onStartPageClose?: () => void;
  dark?: boolean;
  onTheme?: () => void;
  /** Avatar: opens the profile with personal info and settings. */
  onProfile?: () => void;
  /** Bell: opens notifications and news. */
  onInbox?: () => void;
  /** Search field: opens the full search page. */
  onSearch?: () => void;
  unread?: number;
  photo?: string;
  name?: string;
}) {
  const [hidden, setHidden] = useState(false);
  const [peek, setPeek] = useState<{ kind: "badge" | "quest"; id: string } | null>(null);
  const [xp, setXp] = useState(data.staff.xp);
  const [own, setQuests] = useState(data.quests);
  // Quests the admin publishes in HQ land here at once, already counted from today's events.
  const hq = liveStore.use();
  const [gone, setGone] = useState<string[]>([]);
  // Nobody is assigned a quest: it shows as available to the people it is open to, and counts once they take it.
  const joined = joinedStore.use()[data.staff.id] ?? [];
  const myRoles = crewRolesStore.use();
  const area = new Set(myRoles.map((r) => ROLE_PACKS[r].station ?? "hall"));
  const fromHq: CrewQuest[] = hq
    .filter((q) => q.id.startsWith("vq-") && !gone.includes(q.id))
    .filter((q) => !q.open || q.open === "all" || area.has(q.open))
    .map((q) => {
      const progress = q.mode === "team" ? (q.total ?? q.players.reduce((n, p) => n + p.value, 0)) : (q.players.find((p) => p.id === data.staff.id)?.value ?? 0);
      const on = joined.includes(q.id);
      return {
        id: q.id,
        title: q.title,
        description: q.text,
        metric: "items_sold",
        target: q.target,
        mode: q.mode,
        reward: { xp: q.xp, bonus: q.bonus, perk: q.prize },
        endsAt: q.ends,
        icon: q.icon,
        progress: on ? progress : 0,
        state: !on ? "available" : progress >= q.target ? "done" : "active",
      };
    });
  const quests = [...fromHq, ...own];
  const [done, setDone] = useState<CrewQuest | null>(null);
  const level = levelFromXp(xp);
  const pct = Math.round((level.xpIntoLevel / level.xpForNext) * 100);
  const money = (n: number) => formatMoney(n, data.currency, "en");

  const take = (id: string) => {
    if (id.startsWith("vq-")) {
      const all = joinedStore.get();
      joinedStore.set({ ...all, [data.staff.id]: [...(all[data.staff.id] ?? []), id] });
    }
    setQuests((qs) => qs.map((q) => (q.id === id ? { ...q, state: "active" } : q)));
    const q = quests.find((x) => x.id === id);
    if (q) onNotify?.(`Quest taken: ${q.title}`, q.description);
  };
  const claim = (q: CrewQuest) => {
    setXp((v) => v + q.reward.xp);
    if (q.id.startsWith("vq-")) setGone((g) => [...g, q.id]);
    else setQuests((qs) => qs.filter((x) => x.id !== q.id));
    setDone(q);
    setTimeout(() => setDone(null), 2400);
    onNotify?.(`+${q.reward.xp} XP claimed`, q.reward.perk ? `Bonus unlocked: ${q.reward.perk}` : q.title);
  };

  const active = quests.filter((q) => q.state !== "available");
  const available = quests.filter((q) => q.state === "available");
  const boss = questPercent(data.boss.progress, data.boss.target);

  const [layout, setLayout, layoutDefault] = useBlockLayout<HomeBlock>("yanyin:crew-home", HOME_IDS);
  const [strip, setStrip, stripDefault] = useStripLayout();
  const [goalInfo, setGoalInfo] = useState(false);
  const tr = useTr();
  const [page, setPage] = useState<"yours" | "board" | "badges" | "checklist" | "chat" | null>(startPage ?? null);
  // The menu can open a home page (chat, quests) while home is already on screen.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follow a page asked for from the nav
    if (startPage) setPage(startPage);
  }, [startPage]);
  const handles = useHandles();
  const team = withHandles(TEAM, handles);
  const unreadChat = useChatUnread(data.staff.id);
  // Each role opens and closes its shift by its own checklist (the hall's, the bar's, the kitchen's).
  const checklist = !station ? WAITER_CHECKLIST : station.pack === "kitchen" ? KITCHEN_CHECKLIST : BAR_CHECKLIST;
  // A live phone starts today's list empty; the demo opens half done.
  // Live, today's list is a row in the database, so the admin sees each mark (ADR-049).
  const runRows = checklistRuns.use();
  const [demoRun, setDemoRun] = useState(() => (!station ? WAITER_RUN : station.pack === "kitchen" ? KITCHEN_RUN : BAR_RUN));
  const run = LIVE ? runFor(runRows, { ...demoRun, personId: data.staff.id, date: todayIso(), marks: {} }) : demoRun;
  const setRun = LIVE ? saveRun : setDemoRun;
  const takeBtn = (q: CrewQuest) => (
    <button
      onClick={() => {
        haptic("light");
        take(q.id);
      }}
      className="press h-9 shrink-0 rounded-full bg-g-ink px-4 text-[14px] font-semibold text-white"
    >
      {tr("Take")}
    </button>
  );
  const claimBtn = (q: CrewQuest) =>
    q.state === "done" ? (
      <button
        onClick={() => {
          haptic("success");
          claim(q);
        }}
        className="blue-grad press h-9 shrink-0 rounded-full px-4 text-[14px] font-semibold whitespace-nowrap"
      >
        {tr("Claim")}
      </button>
    ) : undefined;
  const tiles: Partial<Record<StripTile, React.ReactNode>> = {
    tables: station ? (
      <StripBig art={station.art} onClick={station.onOpen} icon={<ChefHat size={19} strokeWidth={2} />} title={station.title} sub={station.sub} tone={station.hot ? "orange" : "muted"} />
    ) : (
      <StripBig
        art="tables"
        onClick={() => onGo?.("tables")}
        icon={<LayoutGrid size={19} strokeWidth={2} />}
        title={hot ? tr("{a}/{b} tables", { a: hot.busy, b: hot.tables }) : tr("Tables")}
        sub={hot?.bills ? tr("{n} table wants the bill|{n} tables want the bill", { n: hot.bills }) : tr("all calm")}
        tone={hot?.bills ? "orange" : "muted"}
      />
    ),
    scan: station ? undefined : <StripSquare icon={<ScanLine size={21} strokeWidth={1.9} />} label={tr("Scan")} onClick={() => onScan?.()} />,
    chat: <StripSquare tone="teal" icon={<MessagesSquare size={21} strokeWidth={1.9} />} label={unreadChat ? `${tr("Chat")} ${unreadChat}` : tr("Chat")} onClick={() => setPage("chat")} />,
    break: <StripSquare tone="sunset" icon={<Coffee size={21} strokeWidth={1.9} />} label={tr("Break")} onClick={() => onNotify?.(tr("Break started"), station ? tr("The team sees “back in 10 min”") : tr("Tables see “back in 10 min”"))} />,
    bookings: station ? undefined : <StripSquare tone="green" icon={<CalendarDays size={21} strokeWidth={1.9} />} label={hot?.bookings ? `${tr("Bookings")} ${hot.bookings}` : tr("Bookings")} onClick={() => onGo?.("bookings")} />,
    sales: station ? undefined : <StripBig art="sales" onClick={() => onGo?.("orders")} icon={<TrendingUp size={19} strokeWidth={2} />} title={hidden ? "•••" : compactCur(data.today.sales)} sub={LIVE ? tr("Sales today") : `${tr("Sales today")} · +12%`} />,
    tips: station ? undefined : <StripBig art="tips" onClick={() => onGo?.("orders")} icon={<Heart size={19} strokeWidth={2} />} title={hidden ? "•••" : compactCur(data.today.tips)} sub={tr("Tips this shift")} />,
    level: (
      <StripBig art="trophy" icon={<Trophy size={19} strokeWidth={2} />} badge={<span className="text-[12px] font-medium text-g-muted">{tr("Level {n}", { n: level.level })}</span>} title={tr(level.title)} wide>
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-g-fill">
          <span className="live bar-grad block h-full rounded-full" style={{ width: `${pct}%` }} />
        </span>
        <span className="mt-1 block text-[12px] text-g-muted tabular-nums">
          {level.xpIntoLevel} / {level.xpForNext} XP
        </span>
      </StripBig>
    ),
  };
  // Yan's hints for this role: the hall sells and seats, a station cooks fast and wastes nothing.
  const hallTips = [
          { id: "lemonade", kicker: tr("Sell more"), title: tr("Offer tarragon lemonade with plov"), text: tr("Guests who take plov add a drink 2× more often when you suggest one."), icon: TrendingUp, tone: "green" as const },
          { id: "goal", kicker: tr("Team goal"), title: tr("{n}% of the weekly goal", { n: boss }), text: `${tr(data.boss.endsIn)} · ${tr("reward {sum}", { sum: tr(data.boss.reward) })}`, icon: Users, tone: "orange" as const },
          { id: "rush", kicker: tr("Peak at 19:00"), title: tr("Pre-set tables 4 and 9 now"), text: tr("Six bookings land between 19:00 and 19:30. Set cutlery and water before the rush."), icon: Clock, tone: "ink" as const },
          { id: "dessert", kicker: tr("Easy XP"), title: tr("Suggest dessert with tea"), text: tr("Each dessert counts toward Sweet finish. Medovik is today’s favourite."), icon: CakeSlice, tone: "blue" as const },
  ];
  const stationTips = [
    { id: "goal", kicker: tr("Team goal"), title: tr("{n}% of the weekly goal", { n: boss }), text: `${tr(data.boss.endsIn)} · ${tr("reward {sum}", { sum: tr(data.boss.reward) })}`, icon: Users, tone: "orange" as const },
    { id: "rush", kicker: tr("Peak at 19:00"), title: tr("Prep for the rush now"), text: tr("Six bookings land between 19:00 and 19:30. Top up your mise en place before the first tickets."), icon: Clock, tone: "ink" as const },
    { id: "speed", kicker: tr("Easy XP"), title: tr("Keep tickets under 12 minutes"), text: tr("Every ticket out on time counts toward Quick hands."), icon: Zap, tone: "blue" as const },
    { id: "stop", kicker: tr("Stop-list"), title: tr("Running low? Put it on stop"), text: tr("Waiters and the guest menu see it at once, nobody sells what you cannot make."), icon: Info, tone: "green" as const },
  ];
  const blocks: Record<HomeBlock, React.ReactNode> = {
    // Open the shift through the opening checklist; then the hours on shift; close it through the closing one.
    shift: <ClockCard me={data.staff.id} onNotify={(t, x) => onNotify?.(t, x)} template={checklist} run={run} onRun={setRun} setBy={CHECKLIST_OWNER} />,
    // Tasks the admin gave me with an @mention; tick when done.
    tasks: <MyTasks area={station ? "station" : "hall"} me={data.staff.id} team={team} onNotify={(t, x) => onNotify?.(t, x)} />,
    // The shift checklist: how far along, what is next, what is late.
    checklist: <ChecklistCard template={checklist} run={run} onOpen={() => setPage("checklist")} />,
    // Yan's tips for the shift: quest of the week, sales hints, the team goal.
    tips: (
        <TipsCarousel
        tips={[
          ...(available[0]
            ? [{ id: "quest", kicker: tr("Quest of the week"), title: tr(available[0].title), text: tr(available[0].description), icon: Trophy, tone: "blue" as const, action: { label: tr("Take · +{n} XP", { n: available[0].reward.xp }), onClick: () => take(available[0]!.id) } }]
            : []),
          // On a live venue only real hints: the team goal when there is one (the rest are demo examples).
          ...(LIVE ? (station ? stationTips : hallTips).filter((t) => t.id === "goal" && data.boss.target > 0) : station ? stationTips : hallTips),
        ]}
      />
    ),
    streak: LIVE ? null : (
        <Reveal as="section" delay={210} className="card mt-6 rounded-[28px] p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[17px] font-semibold">
              <span className="chip-orange grid size-8 place-items-center rounded-full">
                <Flame size={17} strokeWidth={2} />
              </span>
              <span className="live">{tr("{n} day in a row|{n} days in a row", { n: data.staff.streakDays })}</span>
            </p>
            <p className="text-[13px] text-g-muted">{tr("On time every shift")}</p>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-2">
            {data.staff.week.map((on, i) => (
              <div key={i} className="flex flex-col items-center gap-2">
                <span
                  className={`live grid aspect-square w-full max-w-10 place-items-center rounded-full ${on ? "blue-grad animate-pop" : "border-[1.5px] border-dashed border-g-faint"}`}
                  style={on ? { animationDelay: `${i * 70}ms`, animationFillMode: "both" } : undefined}
                >
                  {on && <Check size={15} strokeWidth={2.75} />}
                </span>
                <span className="text-[12px] text-g-muted">{DAYS[i]}</span>
              </div>
            ))}
          </div>
        </Reveal>
    ),
    goal: LIVE && !data.boss.target ? null : (
        <Reveal as="section" delay={280} className="mesh-blue mt-6 overflow-hidden rounded-[28px] p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[13px] font-medium text-g-ink-2">
              <Users size={16} strokeWidth={1.75} /> {tr("Team goal this week")}
            </p>
            <button
              aria-label={tr("What is the team goal?")}
              onClick={() => {
                haptic("light");
                setGoalInfo(true);
              }}
              className="press grid size-8 place-items-center rounded-full bg-white/75 text-g-ink-2"
            >
              <Info size={16} strokeWidth={2.2} />
            </button>
          </div>
          <div className="relative mt-3 flex justify-center">
            <span className="live w-full max-w-[260px]">
              <Gauge percent={boss} />
            </span>
            <div className="absolute inset-x-0 bottom-0 text-center">
              <p className="live text-[36px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
                <CountUp to={boss} />%
              </p>
              <p className="mt-1 text-[13px] text-g-muted">
                {tr("{a} of {b} ₫", { a: short(data.boss.progress), b: short(data.boss.target) }).replace("₫", sym())}
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="rounded-[18px] bg-white/75 p-3.5 backdrop-blur">
              <p className="text-[12px] text-g-muted">{tr("Reward")}</p>
              <p className="text-[15px] font-semibold">{tr(data.boss.reward)}</p>
            </div>
            <div className="rounded-[18px] bg-white/75 p-3.5 backdrop-blur">
              <p className="text-[12px] text-g-muted">{tr("Time left")}</p>
              <p className="text-[15px] font-semibold">{tr(data.boss.endsIn)}</p>
            </div>
          </div>
        </Reveal>
    ),
    quests: (
      <>
        <SectionTitle title={tr("Your quests")} count={active.length} onAll={() => setPage("yours")} />
        <Reveal className="divide-y divide-g-line">
          {active.slice(0, 2).map((q) => (
            <QuestRow key={q.id} q={q} money={money} onPeek={() => setPeek({ kind: "quest", id: q.id })} action={claimBtn(q)} />
          ))}
          {!active.length && <p className="py-6 text-[15px] text-g-muted">{tr("Take a quest from the board to start.")}</p>}
        </Reveal>
      </>
    ),
    board: available.length ? (
      <>
        <SectionTitle title={tr("Quest board")} count={available.length} onAll={() => setPage("board")} />
        <Reveal className="divide-y divide-g-line">
          {available.slice(0, 2).map((q) => (
            <QuestRow key={q.id} q={q} money={money} onPeek={() => setPeek({ kind: "quest", id: q.id })} action={takeBtn(q)} />
          ))}
        </Reveal>
      </>
    ) : null,
    badges: (
      <>
        <SectionTitle title={tr("Badges")} count={data.badges.filter((b) => b.earned).length} onAll={() => setPage("badges")} />
        <div className="grid grid-cols-4 gap-2.5">
          {data.badges.slice(0, 4).map((b) => (
            <BadgeTile key={b.id} b={b} onPeek={() => setPeek({ kind: "badge", id: b.id })} />
          ))}
        </div>
        <p className="mt-2 text-center text-[12px] text-g-faint">{tr("Hold a badge or a quest to see what it is")}</p>
      </>
    ),
    week: (
      <>
        <SectionTitle title={tr("This week")} />
        <Reveal as="ol" className="card rounded-[24px] p-1.5">
          {data.leaderboard.map((p, i) => (
            <li key={p.name} className={`flex items-center gap-4 rounded-[18px] px-4 py-3.5 ${p.me ? "bg-g-blue-soft" : ""}`}>
              <span className={`w-5 text-[15px] font-semibold tabular-nums ${p.me ? "text-g-blue" : "text-g-faint"}`}>{i + 1}</span>
              <span className={`live min-w-0 flex-1 truncate text-[16px] ${p.me ? "font-semibold text-g-blue" : "font-medium"}`}>{p.me ? tr("{name} (you)", { name: p.name }) : p.name}</span>
              <span className="live shrink-0 text-[15px] font-semibold tabular-nums">{p.me ? xp : p.xp} XP</span>
            </li>
          ))}
        </Reveal>
      </>
    ),
  };

  return (
    <main className={`overflow-x-hidden bg-white text-g-ink ${embedded ? "" : "min-h-dvh"}`}>
      {/* Top: the same blue sky and strip as the guest menu. Avatar, search, scan, theme and bell; the shift's money big; quick actions. */}
      <section className="relative isolate pt-[max(16px,env(safe-area-inset-top))] pb-6 text-white">
        <NorthSky />
        <div className="mx-auto max-w-[480px]">
          <div className="flex items-center gap-2 px-5">
            <button aria-label={tr("Profile")} onClick={() => onProfile?.()} className="press grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-[#fff] text-[16px] font-bold text-[#0b0b0f]">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local photo the waiter picked */}
              {photo ? <img src={photo} alt="" className="size-full object-cover" /> : (name ?? data.staff.name)[0]}
            </button>
            <button onClick={() => onSearch?.()} aria-label={tr("Search")} className="press flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-white/15 px-3.5 text-left text-white/70">
              <Search size={17} strokeWidth={2} className="shrink-0" />
              <span className="truncate text-[15px]">{station ? tr("Dishes, team, actions") : tr("Tables, dishes, guests")}</span>
            </button>
            {onTheme && <ThemeToggle dark={dark} onToggle={onTheme} label={tr("Light or dark theme")} />}
            <button aria-label={unread ? tr("Notifications, {n} new", { n: unread }) : tr("Notifications")} onClick={() => onInbox?.()} className="press relative grid size-10 shrink-0 place-items-center rounded-full bg-white/15 text-white">
              <Bell size={19} strokeWidth={2} />
              {unread > 0 && <span className="absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-g-orange px-1 text-[10px] font-bold text-white tabular-nums">{unread}</span>}
            </button>
          </div>

          {station ? (
            // A station's home leads with the shift's own count (the queue is the first tile below).
            <div className="mt-9 px-5">
              <p className="flex items-center gap-1.5 text-[14px] text-white/70">
                <span className="size-1.5 shrink-0 rounded-full bg-[#5ce0a0]" />
                <span className="font-semibold text-white">{tr("On shift")}</span>
                <span className="text-white/45">·</span>
                {tr("{name}'s tickets", { name: (name ?? data.staff.name).split(" ")[0]! })}
              </p>
              <button onClick={station.onOpen} className="press mt-2 flex items-center gap-1 text-left">
                <span className="live text-[30px] leading-tight font-bold tracking-[-0.03em] tabular-nums">{tr("{n} done|{n} done", { n: station.done })}</span>
                <ChevronRight size={22} className="text-white/55" />
              </button>
            </div>
          ) : (
          <div className="mt-9 flex items-center justify-between gap-3 px-5">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[14px] text-white/70">
                <span className="size-1.5 shrink-0 rounded-full bg-[#5ce0a0]" />
                <span className="font-semibold text-white">{tr("On shift")}</span>
                <span className="text-white/45">·</span>
                {tr("{name}'s tips", { name: (name ?? data.staff.name).split(" ")[0]! })}
              </p>
              <button onClick={() => onGo?.("orders")} className="press mt-2 flex items-center gap-1 text-left">
                <span className="live text-[30px] leading-tight font-bold tracking-[-0.03em] tabular-nums">{hidden ? "••• •••" : money(data.today.tips)}</span>
                <ChevronRight size={22} className="text-white/55" />
              </button>
            </div>
            <button aria-label={hidden ? tr("Show amounts") : tr("Hide amounts")} onClick={() => setHidden((v) => !v)} className="press grid size-10 shrink-0 place-items-center rounded-full bg-white/15 text-white">
              {hidden ? <Eye size={19} strokeWidth={2} /> : <EyeOff size={19} strokeWidth={2} />}
            </button>
          </div>
          )}

          {/* Quick buttons in the waiter's own choice and order: hold one to move it, Edit for the list. */}
          <ArrangeStrip
            layout={strip}
            fallback={stripDefault}
            onChange={setStrip}
            tiles={tiles}
            big={(id) => id === "tables" || id === "sales" || id === "tips" || id === "level"}
            labels={Object.fromEntries(STRIP_IDS.map((id) => [id, station && id === "tables" ? tr("Queue") : tr(STRIP_TILES[id].label)])) as Record<StripTile, string>}
            t={stripWords(tr)}
          />
        </div>
      </section>

      <div className="mx-auto max-w-[480px] px-5 pb-16">
        {/* Blocks in the waiter's own order. Hold any block to edit: drag to move, minus to hide. */}
        <EditableBlocks layout={layout} fallback={layoutDefault} onChange={setLayout} blocks={blocks} labels={HOME_BLOCKS} title={tr("Main screen")} />
        <p className="mt-6 text-center text-[13px] text-g-faint">{tr("Progress counts automatically from orders · leaderboards can be turned off by the venue")}</p>
      </div>

      {page === "chat" && (
        <ChatPage
          me={data.staff.id}
          team={team}
          onClose={() => {
            setPage(null);
            if (startPage) onStartPageClose?.();
          }}
        />
      )}
      {(page === "yours" || page === "board") && (
        <QuestsPage
          tab={page}
          onTab={setPage}
          active={active}
          available={available}
          money={money}
          onPeek={(id) => setPeek({ kind: "quest", id })}
          onTake={take}
          onClaim={claim}
          onClose={() => {
            setPage(null);
            if (startPage) onStartPageClose?.();
          }}
        />
      )}
      {page === "badges" && <BadgesPage badges={data.badges} onClose={() => setPage(null)} />}
      {page === "checklist" && (
        <ChecklistPage
          template={checklist}
          run={run}
          onChange={setRun}
          me={data.staff.id}
          setBy={CHECKLIST_OWNER}
          onClose={() => setPage(null)}
          onFinish={(gain) => {
            setXp((v) => v + gain);
            onNotify?.(tr("Checklist closed · +{n} XP", { n: gain }), tr("{who} sees it in the admin panel", { who: "@huong" }));
          }}
        />
      )}

      {goalInfo && (
        <PeekCard label={tr("Team goal")} onClose={() => setGoalInfo(false)}>
          <span className="blue-grad mx-auto grid size-16 place-items-center rounded-full">
            <Users size={28} strokeWidth={1.8} />
          </span>
          <p className="mt-4 text-center text-[22px] font-bold tracking-[-0.02em]">{tr("Team goal")}</p>
          <p className="mt-1 text-center text-[14px] text-g-muted">{tr(data.boss.title)}</p>
          <p className="mt-4 text-[15px] leading-snug text-g-ink-2">
            {tr("The whole team sells toward one target this week. Every check you close adds to it, whoever's table it is.")}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-[16px] bg-g-fill p-3">
              <p className="text-[12px] text-g-muted">{tr("Reward")}</p>
              <p className="text-[15px] font-semibold">{tr(data.boss.reward)}</p>
            </div>
            <div className="rounded-[16px] bg-g-fill p-3">
              <p className="text-[12px] text-g-muted">{tr("Time left")}</p>
              <p className="text-[15px] font-semibold">{tr(data.boss.endsIn)}</p>
            </div>
          </div>
          <p className="mt-3 text-[13px] leading-snug text-g-muted">{tr("If the team reaches 100% before the week ends, everyone on shift gets the reward with their pay. The gauge fills from closed checks only.")}</p>
        </PeekCard>
      )}
      {peek?.kind === "badge" && <BadgePeek b={data.badges.find((x) => x.id === peek.id)!} onClose={() => setPeek(null)} />}
      {peek?.kind === "quest" && (() => {
        const q = quests.find((x) => x.id === peek.id);
        if (!q) return null;
        const Icon = QUEST_ICON[q.id] ?? Trophy;
        return (
          <PeekCard label={q.title} onClose={() => setPeek(null)}>
            <div className="flex items-center gap-3.5">
              <span className="chip-blue grid size-14 shrink-0 place-items-center rounded-full">
                <Icon size={26} strokeWidth={1.7} />
              </span>
              <div className="min-w-0">
                <p className="text-[20px] leading-tight font-bold tracking-[-0.02em]">{q.title}</p>
                <p className="text-[13px] text-g-muted">{q.mode === "race" ? "Race · first to finish wins" : "Solo quest"}</p>
              </div>
            </div>
            <p className="mt-4 text-[15px] leading-snug text-g-ink-2">{q.description}</p>
            {q.state !== "available" && (
              <div className="mt-4">
                <div className="flex justify-between text-[13px]">
                  <span className="text-g-muted">{tr("Progress")}</span>
                  <span className="font-semibold tabular-nums">
                    {q.progress}/{q.target}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-g-fill">
                  <div className="bar-grad h-full rounded-full" style={{ width: `${questPercent(q.progress, q.target)}%` }} />
                </div>
              </div>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-[16px] bg-g-fill p-3">
                <p className="text-[12px] text-g-muted">{tr("Reward")}</p>
                <p className="text-[15px] font-semibold">+{q.reward.xp} XP{q.reward.bonus ? ` · ${money(q.reward.bonus)}` : ""}</p>
              </div>
              <div className="rounded-[16px] bg-g-fill p-3">
                <p className="text-[12px] text-g-muted">{tr("Deadline")}</p>
                <p className="text-[15px] font-semibold">{q.endsAt.replace(/^Ends /, "")}</p>
              </div>
            </div>
            {q.reward.perk && <p className="mt-2 text-[13px] text-g-muted">Bonus: {q.reward.perk}</p>}
            <p className="mt-3 text-[12px] text-g-faint">{tr("Progress counts by itself from your orders.")}</p>
          </PeekCard>
        );
      })()}

      {done && (
        <div role="status" className="animate-fade fixed inset-0 z-50 grid place-items-center bg-g-bg/95 p-6">
          <div className="animate-pop text-center">
            <span className="blue-grad mx-auto grid size-20 place-items-center rounded-full">
              <Check size={36} strokeWidth={2.5} />
            </span>
            <p className="mt-6 text-[28px] font-bold tracking-[-0.02em]">{tr("Quest complete")}</p>
            <p className="mt-1 text-[17px] text-g-muted">{tr(done.title)}</p>
            <p className="mt-4 text-[20px] font-semibold text-g-blue">+{done.reward.xp} XP</p>
          </div>
        </div>
      )}
    </main>
  );
}

export const BADGE_INFO: Record<string, { what: string; how: string; progress: number }> = {
  upsell: { what: "For waiters who make every table a little happier: a drink with the meal, a dessert after it.", how: "Sell 20 add-ons (drinks, desserts, extras) in one week.", progress: 100 },
  speed: { what: "For quick hands: food reaches the table while it is hot.", how: "Serve 10 tables in under 12 minutes from order to plate.", progress: 100 },
  fav: { what: "Guests remember you and say it in reviews.", how: "Collect 10 five-star reviews that mention you.", progress: 70 },
  team: { what: "You cover for others when the hall gets busy.", how: "Help on 5 tables that are not yours in one week.", progress: 100 },
  night: { what: "Strong to the last table of the night.", how: "Close 10 late shifts with every check paid.", progress: 30 },
  roulette: { what: "Guests love to spin Food Roulette at your tables.", how: "Host 15 roulette orders.", progress: 55 },
  sommelier: { what: "The right drink for every dish.", how: "Sell 40 drinks matched to a main course.", progress: 20 },
  waste: { what: "Nothing comes back to the kitchen: orders are taken right the first time.", how: "A full week with no returned or remade dishes.", progress: 40 },
};

/** A badge you can hold to peek at its story. */
function BadgeTile({ b, onPeek }: { b: CrewData["badges"][number]; onPeek: () => void }) {
  const tr = useTr();
  const press = useLongPress(onPeek);
  const Icon = BADGE_ICON[b.id] ?? Trophy;
  return (
    <button data-hold {...press} style={{ WebkitTouchCallout: "none" }} className="press flex flex-col items-center gap-2 text-center select-none">
      <BadgeEmblem tier={BADGE_TIER[b.id] ?? "silver"} icon={Icon} earned={b.earned} size={72} />
      <span className={`text-[12px] leading-tight ${b.earned ? "text-g-ink-2" : "text-g-faint"}`}>{tr(b.name)}</span>
    </button>
  );
}

export function SectionTitle({ title, count, onAll, className = "mt-10 mb-2" }: { title: string; count?: number; onAll?: () => void; className?: string }) {
  const tr = useTr();
  return (
    <div className={`${className} flex items-baseline justify-between gap-3`}>
      <h2 className="flex items-baseline gap-2 text-[24px] leading-tight font-bold tracking-[-0.025em]">
        {title}
        {count !== undefined && <span className="text-[15px] font-medium tracking-normal text-g-faint">{count}</span>}
      </h2>
      {onAll && (
        <button
          onClick={() => {
            haptic("light");
            onAll();
          }}
          className="press flex shrink-0 items-center gap-0.5 text-[15px] font-semibold text-g-blue underline decoration-g-blue/30 decoration-2 underline-offset-4"
        >
          {tr("See all")} <ChevronRight size={16} strokeWidth={2.4} />
        </button>
      )}
    </div>
  );
}


function CountUp({ to }: { to: number }) {
  return <>{useCountUp(to)}</>;
}

/**
 * One quest as a flat row: icon, title and description; progress with numbers;
 * a footer with the reward, deadline and one small action.
 */
export function QuestRow({ q, money, action, onPeek }: { q: CrewQuest; money: (n: number) => string; action?: React.ReactNode; onPeek?: () => void }) {
  const tr = useTr();
  const press = useLongPress(() => onPeek?.());
  const Icon = QUEST_ICON[q.id] ?? Trophy;
  const pct = questPercent(q.progress, q.target);
  const done = q.state === "done";
  const reward = [`+${q.reward.xp} XP`, q.reward.bonus ? money(q.reward.bonus) : null].filter(Boolean).join(" · ");
  return (
    <div data-hold className="py-5 select-none" {...press} style={{ WebkitTouchCallout: "none" }}>
      <div className="flex gap-3.5">
        <span className={`grid size-11 shrink-0 place-items-center rounded-full ${done ? "chip-green" : "chip-blue"}`}>
          {done ? <Check size={20} strokeWidth={2.5} /> : <Icon size={20} strokeWidth={1.8} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="live truncate text-[16px] font-semibold">{tr(q.title)}</p>
            {q.state !== "available" && (
              <span className={`live shrink-0 text-[14px] font-semibold tabular-nums ${done ? "text-g-green" : ""}`}>
                {done ? tr("Done") : `${q.progress}/${q.target}`}
              </span>
            )}
          </div>
          <p className="live mt-0.5 text-[14px] leading-snug text-g-muted">{tr(q.description)}</p>
          {q.state !== "available" && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-g-fill">
              <div className={`live animate-grow h-full rounded-full ${done ? "green-grad" : "bar-grad"}`} style={{ width: `${pct}%` }} />
            </div>
          )}
          <div className="mt-3 flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-g-blue">
                {reward}
                {q.mode === "race" && <span className="font-medium text-g-orange"> · {tr("race")}</span>}
              </p>
              <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-g-muted">
                <Clock size={12} strokeWidth={2} className="shrink-0" />
                {tr(q.endsAt)}
                {q.reward.perk ? ` · ${tr("bonus: {perk}", { perk: tr(q.reward.perk).toLowerCase() })}` : ""}
              </p>
            </div>
            {action}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Hold-to-peek card for a badge: what it is, how to get it, how far along. */
function BadgePeek({ b, onClose }: { b: CrewData["badges"][number]; onClose: () => void }) {
  const tr = useTr();
  const info = BADGE_INFO[b.id] ?? { what: "", how: "", progress: 0 };
  const Icon = BADGE_ICON[b.id] ?? Trophy;
  return (
    <PeekCard label={b.name} onClose={onClose}>
      <span className="flex justify-center">
        <BadgeEmblem tier={BADGE_TIER[b.id] ?? "silver"} icon={Icon} earned={b.earned} size={120} />
      </span>
      <p className="mt-4 text-center text-[22px] font-bold tracking-[-0.02em]">{tr(b.name)}</p>
      <p className={`mt-1 text-center text-[13px] font-semibold ${b.earned ? "text-g-green" : "text-g-muted"}`}>{b.earned ? tr("Earned") : tr("Not yet")}</p>
      <p className="mt-4 text-[15px] leading-snug text-g-ink-2">{tr(info.what)}</p>
      <p className="mt-3 rounded-[16px] bg-g-fill px-3.5 py-2.5 text-[14px] leading-snug">
        <span className="font-semibold">{tr("How to get it")}: </span>
        {tr(info.how)}
      </p>
      {!b.earned && (
        <div className="mt-4">
          <div className="h-1.5 overflow-hidden rounded-full bg-g-fill">
            <div className="bar-grad h-full rounded-full" style={{ width: `${info.progress}%` }} />
          </div>
          <p className="mt-1.5 text-[12px] text-g-muted">{tr("{n}% done", { n: info.progress })}</p>
        </div>
      )}
    </PeekCard>
  );
}
