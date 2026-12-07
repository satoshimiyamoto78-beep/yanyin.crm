"use client";

import { compactMoney as compactCur, money as moneyCur, sym } from "@/lib/currency";

import { LIVE } from "@/lib/live";
import { ChefHat, Banknote, BookOpen, CalendarDays, ChevronRight, Flame, Heart, MessageCircle, QrCode, Search, ShieldCheck, Sparkles, Star, Trophy, UtensilsCrossed, Wallet, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { MenuItem } from "@yanyin/domain";
import type { CrewData } from "@/lib/demo-crew";
import type { ClosedOrder } from "@/lib/demo-floor";
import { haptic } from "@/lib/haptics";
import { Reveal } from "@/components/guest/motion";
import { Sheet } from "@/components/guest/ui";
import { BarsWidget, HeroStat, IconStat } from "@/components/system/Widgets";
import { ArtTile } from "@/components/system/Art";
import { BADGE_ICON, BADGE_TIER } from "./CrewBoard";
import { BadgeEmblem } from "./Emblems";
import { useDish, useLocale, useTr } from "./prefs";
import { AdvanceSheet, AskSheet, PayslipSheet } from "@/components/hq/Payroll";
import { useBlockLayout } from "@/components/system/BlockLayout";
import { EditableBlocks } from "@/components/system/EditableBlocks";

/*
 * The waiter's cabinet: everything about their own work beyond today's floor.
 * Money for the month, shifts and quality, the full order history, growth
 * (level, badges, quests) and guides. Today's open and closed orders stay in
 * the Hall; this is where the long view lives.
 */

export type PastOrder = ClosedOrder & { day: number };

const DAY = 86_400_000;
/** Demo shift length until clock-in arrives with the backend. */
const HOURS = 8;
/** Money on cards: 1.2M ₫, 340k ₫. */
const compact = (n: number) => compactCur(n);
type Range = "week" | "month" | "all";
const RANGE_DAYS: Record<Range, number> = { week: 6, month: 29, all: 999 };

/** Week / month / all, as one row of pills. */
function RangePills({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const tr = useTr();
  return (
    <div className="mt-4 flex gap-2">
      {(
        [
          ["week", tr("Week")],
          ["month", tr("Month")],
          ["all", tr("All")],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          onClick={() => {
            haptic("tick");
            onChange(id);
          }}
          aria-pressed={value === id}
          className={`press h-9 rounded-full px-4 text-[14px] font-semibold ${value === id ? "bg-g-ink text-white" : "bg-g-fill text-g-ink-2"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Three numbers in one quiet row. */
function Facts({ items }: { items: [string, string][] }) {
  return (
    <div className="mt-4 grid grid-cols-3 rounded-[20px] bg-g-fill px-4 py-3">
      {items.map(([label, value]) => (
        <span key={label} className="min-w-0">
          <span className="block truncate text-[11.5px] text-g-muted">{label}</span>
          <span className="mt-0.5 block truncate text-[16px] font-semibold tabular-nums">{value}</span>
        </span>
      ))}
    </div>
  );
}

/** Tips history: totals for the period, then day by day; open a day to see which bills tipped. */
function TipsHistoryPage({ history, money, onOpen, onClose }: { history: PastOrder[]; money: (n: number) => string; onOpen: (o: ClosedOrder) => void; onClose: () => void }) {
  const tr = useTr();
  const locale = useLocale();
  const [now] = useState(() => Date.now());
  const [range, setRange] = useState<Range>("month");
  const [openDay, setOpenDay] = useState<number | null>(null);
  const list = history.filter((o) => o.day <= RANGE_DAYS[range]);
  const days = [...new Set(list.map((o) => o.day))].sort((a, b) => a - b);
  const byDay = days.map((d) => ({ d, orders: list.filter((o) => o.day === d) })).map((x) => ({ ...x, tips: x.orders.reduce((n, o) => n + o.tip, 0) }));
  const total = byDay.reduce((n, x) => n + x.tips, 0);
  const best = byDay.reduce((m, x) => (x.tips > m.tips ? x : m), byDay[0] ?? { d: 0, orders: [], tips: 0 });
  return (
    <Sheet open onClose={onClose} label={tr("Tips")} title={false}>
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[28px] leading-tight font-bold tracking-[-0.02em]">{tr("Tips")}</h2>
        <p className="mt-1 text-[14px] text-g-muted">{tr("Your share from the team pool, by day")}</p>
        <RangePills value={range} onChange={setRange} />
        <Facts
          items={[
            [tr("Total"), compact(total)],
            [tr("Per shift"), compact(byDay.length ? Math.round(total / byDay.length / 1000) * 1000 : 0)],
            [tr("Best day"), byDay.length ? dayName(best.d, tr, now, locale) : "—"],
          ]}
        />
        <div className="mt-4 divide-y divide-g-line">
          {byDay.map((x) => {
            const tipped = x.orders.filter((o) => o.tip > 0);
            const on = openDay === x.d;
            return (
              <div key={x.d}>
                <button
                  onClick={() => {
                    haptic("tick");
                    setOpenDay(on ? null : x.d);
                  }}
                  aria-expanded={on}
                  className="press flex w-full items-center gap-3 py-3.5 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{dayName(x.d, tr, now, locale)}</span>
                    <span className="block text-[13px] text-g-muted">{tr("{a} of {b} bills with a tip", { a: tipped.length, b: x.orders.length })}</span>
                  </span>
                  <span className={`shrink-0 text-[16px] font-semibold tabular-nums ${x.tips ? "text-g-green" : "text-g-faint"}`}>{x.tips ? `+${compact(x.tips)}` : "0 ₫"}</span>
                  <ChevronRight size={18} className={`shrink-0 text-g-faint transition-transform ${on ? "rotate-90" : ""}`} />
                </button>
                {on && (
                  <div className="mb-3 grid gap-1.5">
                    {tipped.map((o) => (
                      <button key={o.id} onClick={() => onOpen(o)} className="press flex items-center gap-3 rounded-[16px] bg-g-fill px-3.5 py-2.5 text-left">
                        <span className="w-12 shrink-0 text-[13px] text-g-muted tabular-nums">{o.closedAt}</span>
                        <span className="min-w-0 flex-1 truncate text-[14px]">{tr("Table {n}", { n: o.table })} · {money(o.subtotal)}</span>
                        <span className="shrink-0 text-[14px] font-semibold text-g-green tabular-nums">+{compact(o.tip)}</span>
                      </button>
                    ))}
                    {!tipped.length && <p className="px-1 py-2 text-[13px] text-g-muted">{tr("No tips this day")}</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}

/** Shifts history: one row per worked day with hours, orders, takings and tips. */
function ShiftsHistoryPage({ history, onClose }: { history: PastOrder[]; onClose: () => void }) {
  const tr = useTr();
  const locale = useLocale();
  const [now] = useState(() => Date.now());
  const [range, setRange] = useState<Range>("month");
  const list = history.filter((o) => o.day <= RANGE_DAYS[range]);
  const days = [...new Set(list.map((o) => o.day))].sort((a, b) => a - b);
  const takings = list.reduce((n, o) => n + o.subtotal, 0);
  return (
    <Sheet open onClose={onClose} label={tr("Shifts")} title={false}>
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[28px] leading-tight font-bold tracking-[-0.02em]">{tr("Shifts")}</h2>
        <p className="mt-1 text-[14px] text-g-muted">{tr("Days you worked and how they went")}</p>
        <RangePills value={range} onChange={setRange} />
        <Facts
          items={[
            [tr("Shifts"), String(days.length)],
            // Hours come from clock-ins, which a live venue does not record yet (ADR-043).
            ...(LIVE ? [] : [[tr("Hours"), String(days.length * HOURS)] as [string, string]]),
            [tr("Takings"), compact(takings)],
          ]}
        />
        <div className="mt-4 divide-y divide-g-line">
          {days.map((d) => {
            const os = list.filter((o) => o.day === d);
            const times = os.map((o) => o.closedAt).sort();
            return (
              <div key={d} className="flex items-center gap-3 py-3.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{dayName(d, tr, now, locale)}</span>
                  <span className="block truncate text-[13px] text-g-muted">
                    {LIVE ? "" : `${tr("{n} h", { n: HOURS })} · `}{tr("{n} order|{n} orders", { n: os.length })}
                    {times.length ? ` · ${times[0]}–${times[times.length - 1]}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[15px] font-semibold tabular-nums">{compact(os.reduce((n, o) => n + o.subtotal, 0))}</span>
                  <span className="block text-[12.5px] text-g-green tabular-nums">+{compact(os.reduce((n, o) => n + o.tip, 0))}</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}
const dayName = (d: number, tr: (s: string) => string, now: number, locale: string) => {
  if (d === 0) return tr("Today");
  if (d === 1) return tr("Yesterday");
  const date = new Date(now - d * DAY);
  return date.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
};

/** Demo history for the past ten weeks, built from today's real orders (the backend replaces this). */
export function pastOrders(today: ClosedOrder[]): PastOrder[] {
  const out: PastOrder[] = today.map((o) => ({ ...o, day: 0 }));
  // A live venue shows only what really happened; the padding is for the demo.
  if (LIVE || !today.length) return out;
  let id = Math.min(...today.map((o) => o.id)) - 1;
  for (let d = 1; d <= 75; d++) {
    if (d % 7 === 3) continue; // a day off every week
    const count = 3 + ((d * 7) % 4);
    for (let k = 0; k < count; k++) {
      const base = today[(d + k) % today.length]!;
      const hour = 11 + ((d + k * 3) % 10);
      out.push({ ...base, id: id--, day: d, table: 1 + ((d * 3 + k * 5) % 12), closedAt: `${String(hour).padStart(2, "0")}:${String((d * 13 + k * 17) % 60).padStart(2, "0")}`, tip: Math.round((base.subtotal * (((d + k) % 4) * 4)) / 100 / 1000) * 1000 });
    }
  }
  return out;
}

const GUIDES: { id: string; icon: LucideIcon; title: string; text: string; points: string[]; who?: "hall" | "station" }[] = [
  { id: "pass", who: "station", icon: ChefHat, title: "Tickets and the pass", text: "How a ticket moves from new to the pass.", points: ["Tap Start when you begin a ticket: the waiter sees it cooking.", "Tap Ready the moment it is on the pass: the waiter is told at once.", "Dimmed lines wait for their course: start them when the waiter calls it.", "Out of something? Put it on the stop-list, the menu hides it at once."] },
  { id: "steps", who: "hall", icon: UtensilsCrossed, title: "Service in 7 steps", text: "From the greeting to the goodbye.", points: ["Greet within 1 minute, offer water.", "Show the QR menu and the roulette.", "Take the order, read it back.", "Serve hot dishes within 12 minutes.", "Check on the table after 3 minutes.", "Offer dessert or tea.", "Bring the bill, thank by name."] },
  { id: "menu", icon: ShieldCheck, title: "Menu and allergens", text: "What is in every dish, what is halal.", points: ["Halal: every meat dish marked with the moon badge.", "Nuts: baklava, some salads; always ask.", "Gluten: bread, lagman noodles, samsa.", "Spicy: the flame badge; ask about heat."] },
  { id: "upsell", who: "hall", icon: Sparkles, title: "Upsell without pressure", text: "Phrases that work in our hall.", points: ["“Tarragon lemonade goes great with plov.”", "“Shall I bring the bread while you decide?”", "“Our medovik is fresh today.”", "Suggest the roulette to groups who can’t choose."] },
  { id: "pay", who: "hall", icon: QrCode, title: "Payments and VietQR", text: "Cash, cards, QR, MoMo.", points: ["Open the bill, show the VietQR code.", "Card: tap on the terminal, wait for the beep.", "Cash: count change twice, say it out loud.", "Tips go to the team pool automatically."] },
  { id: "hookah", icon: Flame, title: "Hookah and 18+", text: "Safety and age check.", points: ["Ask for ID when a guest looks under 25.", "Change coals every 20–25 minutes.", "No hookah for pregnant guests.", "Keep the hookah away from the walkway."] },
];

/** The cabinet's blocks; the waiter arranges them (hold any block). */
type CabinetBlock = "tipsMonth" | "counts" | "tipsByDay" | "quality" | "history" | "pay" | "growth" | "guides";
const CABINET_BLOCKS: Record<CabinetBlock, { label: string; hint: string }> = {
  tipsMonth: { label: "Tips this month", hint: "Running total against last month" },
  counts: { label: "Shifts and orders", hint: "This month so far" },
  tipsByDay: { label: "Tips by day", hint: "The last two weeks" },
  quality: { label: "Rating and upsell", hint: "Guest reviews, tables with an add-on" },
  history: { label: "History", hint: "Orders, tips and shifts by week, month, all time" },
  pay: { label: "Pay", hint: "Pay slip, advance, time off" },
  growth: { label: "Growth", hint: "Badges, quests, kind words" },
  guides: { label: "Guides", hint: "How we work" },
};
/** Guest reviews that name the waiter (from the guest's review after paying). */
const KIND_WORDS_DEMO: { name: string; stars: number; text: string; table: number; when: string }[] = [
  { name: "Anna K.", stars: 5, text: "Linh remembered we had a child with us and brought the dish without spice. Thank you!", table: 7, when: "Today" },
  { name: "David", stars: 5, text: "Fast, friendly, recommended the lamb and it was the best thing we ate in Da Nang.", table: 12, when: "Yesterday" },
  { name: "Minh Thư", stars: 5, text: "Phục vụ rất nhiệt tình, chị Linh tư vấn món rất kỹ.", table: 4, when: "Yesterday" },
  { name: "Sergey", stars: 4, text: "Good service, the bill came quickly when we asked.", table: 9, when: "2 days ago" },
  { name: "Olga", stars: 5, text: "Linh is a star. Helped us split the bill between five people without any fuss.", table: 15, when: "3 days ago" },
  { name: "Tom", stars: 5, text: "Great tips on what to order. Will come back for the plov.", table: 2, when: "4 days ago" },
  { name: "Hà", stars: 5, text: "Rất dễ thương, nhớ tên khách quen.", table: 6, when: "5 days ago" },
  { name: "Maria", stars: 5, text: "Attentive without hovering. Perfect.", table: 11, when: "6 days ago" },
  { name: "Alex", stars: 4, text: "Nice and quick even on a busy Friday.", table: 3, when: "1 week ago" },
  { name: "Jin", stars: 5, text: "She explained every dish in English. Very helpful.", table: 8, when: "1 week ago" },
  { name: "Ekaterina", stars: 5, text: "Спасибо Линь за внимание и улыбку!", table: 5, when: "2 weeks ago" },
  { name: "Paul", stars: 5, text: "Best waitress in town.", table: 14, when: "2 weeks ago" },
];

function KindWordsSheet({ onClose }: { onClose: () => void }) {
  const tr = useTr();
  const avg = KIND_WORDS.length ? KIND_WORDS.reduce((n, r) => n + r.stars, 0) / KIND_WORDS.length : 0;
  return (
    <Sheet open onClose={onClose} label={tr("Kind words")} title={false}>
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[28px] leading-tight font-bold tracking-[-0.02em]">{tr("Kind words")}</h2>
        <p className="mt-1 text-[14px] text-g-muted">{tr("Guests named you in {n} reviews · {avg} on average", { n: KIND_WORDS.length, avg: avg.toFixed(1) })}</p>
        <div className="mt-5 flex flex-col gap-3">
          {KIND_WORDS.map((r, i) => (
            <article key={i} className="rounded-[22px] bg-g-fill p-4">
              <div className="flex items-center gap-2">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-g-card text-[14px] font-semibold">{r.name.slice(0, 1)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                  <span className="block text-[12.5px] text-g-muted">{tr("Table {n}", { n: r.table })} · {tr(r.when)}</span>
                </span>
                <span className="flex shrink-0 gap-0.5 text-g-orange" aria-label={tr("{n} of 5", { n: r.stars })}>
                  {Array.from({ length: 5 }, (_, k) => (
                    <Star key={k} size={13} strokeWidth={2} fill={k < r.stars ? "currentColor" : "none"} className={k < r.stars ? "" : "text-g-faint"} />
                  ))}
                </span>
              </div>
              <p className="mt-2.5 text-[15px] leading-snug">{r.text}</p>
            </article>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

// Reviews come from the database once guests can rate a waiter there; a live venue shows none until then.
const KIND_WORDS = LIVE ? [] : KIND_WORDS_DEMO;
const CABINET_IDS = Object.keys(CABINET_BLOCKS) as CabinetBlock[];

export function CabinetView({
  data,
  history,
  itemById,
  money,
  onReceipt,
  onBadges,
  onQuests,
  hall: seesMoney = true,
}: {
  /** Holds a hall role (bills, tips). A cook or a bartender sees tickets and time, not tips and sales. */
  hall?: boolean;
  data: CrewData;
  history: PastOrder[];
  itemById: Map<string, MenuItem>;
  money: (n: number) => string;
  onReceipt: (o: ClosedOrder) => void;
  onBadges: () => void;
  onQuests: () => void;
}) {
  const tr = useTr();
  const locale = useLocale();
  const [page, setPage] = useState<"history" | string | null>(null);
  const [sheet, setSheet] = useState<"slip" | "ask" | "advance" | "kind" | null>(null);
  const [layout, setLayout, layoutDefault] = useBlockLayout<CabinetBlock>("yanyin:crew-cabinet", CABINET_IDS);
  // Read the clock once per visit.
  const [now] = useState(() => Date.now());
  const days = Array.from({ length: 14 }, (_, i) => 13 - i);
  const tipsByDay = days.map((d) => history.filter((o) => o.day === d).reduce((n, o) => n + o.tip, 0));
  // Running tips through this month, built from the same orders by day (thousands of ₫),
  // against last month at the same pace with its own ups and downs (demo reference).
  const monthDays = Array.from({ length: 30 }, (_, i) => String(i + 1));
  const todayIdx = Math.min(29, new Date(now).getDate() - 1);
  const daily = Array.from({ length: todayIdx + 1 }, (_, i) => history.filter((o) => o.day === todayIdx - i).reduce((n, o) => n + o.tip, 0) / 1000);
  const thisMonth = daily.reduce<number[]>((acc, v) => [...acc, (acc[acc.length - 1] ?? 0) + v], []);
  const avg = (thisMonth[thisMonth.length - 1] ?? 0) / Math.max(1, todayIdx + 1);
  const lastMonth = monthDays.reduce<number[]>((acc, _, i) => [...acc, (acc[acc.length - 1] ?? 0) + avg * 0.9 * (0.75 + 0.5 * ((Math.sin(i * 1.7) + 1) / 2))], []);
  const k = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)}M ${sym()}` : `${Math.round(v)}k ${sym()}`);
  const month = history.filter((o) => o.day <= todayIdx);
  const orders = month.length;
  const shifts = new Set(month.map((o) => o.day)).size;
  const guide = GUIDES.find((g) => g.id === page);
  const listRow = (key: string, icon: React.ReactNode, title: string, sub: string, onClick: () => void, value?: string) => (
    <button
      key={key}
      onClick={() => {
        haptic("light");
        onClick();
      }}
      className="press flex w-full items-center gap-3 py-3 text-left"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold">{title}</span>
        <span className="block truncate text-[13px] text-g-muted">{sub}</span>
      </span>
      {value && <span className="shrink-0 text-[15px] font-semibold tabular-nums">{value}</span>}
      <ChevronRight size={18} className="shrink-0 text-g-faint" />
    </button>
  );
  const blocks: Partial<Record<CabinetBlock, React.ReactNode>> = {
    // The month line compares against a made-up last month, so a live venue leaves it out until real months exist.
    tipsMonth: seesMoney && !LIVE && (
      <Reveal className="mt-6">
        <HeroStat
          title={tr("Tips this month")}
          icon={<Wallet size={13} strokeWidth={2.4} />}
          value={k(thisMonth[thisMonth.length - 1] ?? 0)}
          labels={monthDays}
          today={thisMonth}
          reference={lastMonth}
          referenceName={tr("Last month")}
          format={k}
        />
      </Reveal>
    ),
    counts: (
      <Reveal className="mt-3 grid grid-cols-2 gap-3">
        <IconStat title={tr("Shifts")} art="shifts" value={`${shifts}`} sub={LIVE ? tr("days with your orders") : tr("{n} hour this month|{n} hours this month", { n: shifts * HOURS })} />
        {seesMoney ? <IconStat title={tr("Orders")} art="orders" value={`${orders}`} sub={tr("served this month")} /> : <IconStat title={tr("Tickets done")} art="orders" value={`${orders * 3}`} sub={tr("made this month")} />}
      </Reveal>
    ),
    tipsByDay: seesMoney && (
      <Reveal className="mt-3">
        <BarsWidget
          title={tr("Tips by day")}
          icon={<Heart size={13} strokeWidth={2.4} />}
          labels={days.map((d) => String(new Date(now - d * DAY).getDate()))}
          values={tipsByDay.map((t) => Math.round(t / 1000))}
          unit={`k ${sym()}`}
          initial={13}
        />
      </Reveal>
    ),
    // Rating and upsell need guest reviews and add-on tracking in the database; a live venue shows them once those exist.
    quality: !LIVE && (
      <Reveal className="mt-3 grid grid-cols-2 gap-3">
        <button onClick={() => (haptic("light"), setSheet("kind"))} className="press block min-w-0 text-left">
          <IconStat title={tr("Guest rating")} art="guests" value="4.8" sub={tr("from 126 reviews")} />
        </button>
        {seesMoney ? <IconStat title={tr("Upsell")} art="sales" value="34%" sub={tr("tables with an add-on")} /> : <IconStat title={tr("On time")} art="shifts" value="92%" sub={tr("tickets under 12 min")} />}
      </Reveal>
    ),
    // History: the waiter's own record, one row per kind, each opens its page (week, month, all time).
    history: (
      <section className="mt-10">
        <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em]">{tr("History")}</h2>
        <div className="mt-3 divide-y divide-g-line rounded-[24px] bg-g-fill px-4">
          {seesMoney && listRow("history", <ArtTile name="orders" size={36} bare />, tr("Orders"), tr("{n} order this month|{n} orders this month", { n: orders }), () => setPage("history"), compact(month.reduce((n, o) => n + o.subtotal + o.tip, 0)))}
          {seesMoney && listRow("tips", <ArtTile name="tips" size={36} bare />, tr("Tips"), tr("All time · {sum}", { sum: compact(history.reduce((n, o) => n + o.tip, 0)) }), () => setPage("tips"), compact(month.reduce((n, o) => n + o.tip, 0)))}
          {listRow("shifts", <ArtTile name="shifts" size={36} bare />, tr("Shifts"), tr("{n} shift this month|{n} shifts this month", { n: shifts }), () => setPage("shifts"), LIVE ? undefined : tr("{n} h", { n: shifts * HOURS }))}
        </div>
      </section>
    ),
    // Pay: the slip as the admin sees it, and requests that land in the admin's Requests.
    // Advances and time off are rows in the database (ADR-046); the pay slip is not yet, so a live phone leaves it out.
    pay: (
      <section className="mt-10">
        <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em]">{tr("Pay")}</h2>
        <div className="mt-3 divide-y divide-g-line rounded-[24px] bg-g-fill px-4">
          {!LIVE && listRow("slip", <span className="grid size-9 shrink-0 place-items-center rounded-full bg-g-card text-g-blue"><Wallet size={18} strokeWidth={2} /></span>, tr("My pay slip"), tr("November · so far"), () => setSheet("slip"))}
          {listRow("advance", <span className="chip-green grid size-9 shrink-0 place-items-center rounded-full"><Banknote size={18} strokeWidth={2} /></span>, tr("Request an advance"), tr("Amount and reason · the admin approves"), () => setSheet("advance"))}
          {listRow("ask", <span className="grid size-9 shrink-0 place-items-center rounded-full bg-g-card text-g-blue"><CalendarDays size={18} strokeWidth={2} /></span>, tr("Time off and swaps"), tr("Ask the admin"), () => setSheet("ask"))}
        </div>
      </section>
    ),
    // Growth: level, badges, quests.
    growth: (
      <section className="mt-10">
        <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em]">{tr("Growth")}</h2>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button onClick={onBadges} className="press col-span-2 flex items-center gap-3 rounded-[26px] bg-g-fill p-4 text-left">
            <span className="flex -space-x-3">
              {data.badges
                .filter((b) => b.earned)
                .map((b) => (
                  <BadgeEmblem key={b.id} tier={BADGE_TIER[b.id] ?? "silver"} icon={BADGE_ICON[b.id] ?? Trophy} earned size={48} />
                ))}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold">{tr("Badges")}</span>
              <span className="block text-[13px] text-g-muted">{tr("{a} of {b} earned", { a: data.badges.filter((b) => b.earned).length, b: data.badges.length })}</span>
            </span>
            <ChevronRight size={18} className="text-g-faint" />
          </button>
          <button onClick={onQuests} className="press flex min-w-0 items-center gap-3 rounded-[22px] bg-g-tint-blue p-3.5 text-left">
            <span className="blue-grad grid size-10 shrink-0 place-items-center rounded-full">
              <Trophy size={19} strokeWidth={2} />
            </span>
            <span className="min-w-0">
              <span className="line-clamp-2 text-[15px] leading-tight font-semibold">{tr("Quests")}</span>
              <span className="block truncate text-[12.5px] text-g-muted">{tr("{n} in progress", { n: data.quests.filter((q) => q.state !== "available").length })}</span>
            </span>
          </button>
          <button onClick={() => (haptic("light"), setSheet("kind"))} className="press flex min-w-0 items-center gap-3 rounded-[22px] bg-g-tint-green p-3.5 text-left">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-g-green text-white">
              <MessageCircle size={19} strokeWidth={2} />
            </span>
            <span className="min-w-0">
              <span className="line-clamp-2 text-[15px] leading-tight font-semibold">{tr("Kind words")}</span>
              <span className="block truncate text-[12.5px] text-g-muted">{tr("{n} reviews mention you", { n: KIND_WORDS.length })}</span>
            </span>
          </button>
        </div>
      </section>
    ),
    // Guides: written by us for now; the venue's own guides come later, so they carry a Beta mark.
    guides: (
      <section className="mt-10">
        <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em]">{tr("Guides")}</h2>
        <div className="mt-2 divide-y divide-g-line">
          {GUIDES.filter((g) => !g.who || (g.who === "hall") === seesMoney).map((g) => (
            <button
              key={g.id}
              onClick={() => {
                haptic("light");
                setPage(g.id);
              }}
              className="press flex w-full items-center gap-3.5 py-3.5 text-left"
            >
              <span className="chip-blue grid size-11 shrink-0 place-items-center rounded-full">
                <g.icon size={20} strokeWidth={2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="shrink-0 rounded-full bg-g-tint-blue px-2 py-0.5 text-[10.5px] font-bold tracking-[0.04em] text-g-blue uppercase">{tr("Beta")}</span>
                  <span className="truncate text-[16px] font-semibold">{tr(g.title)}</span>
                </span>
                <span className="block truncate text-[13px] text-g-muted">{tr(g.text)}</span>
              </span>
              <ChevronRight size={18} className="text-g-faint" />
            </button>
          ))}
        </div>
      </section>
    ),
  };
  return (
    <div className="px-5 pt-[max(20px,env(safe-area-inset-top))]">
      <header>
        <h1 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">{tr("Cabinet")}</h1>
        <p className="mt-0.5 text-[14px] text-g-muted">
          {data.staff.name} · {(() => {
            const m = new Date(now).toLocaleDateString(locale, { month: "long", year: "numeric" }).replace(" г.", "");
            return m.charAt(0).toUpperCase() + m.slice(1);
          })()}
        </p>
      </header>

      <EditableBlocks layout={layout} fallback={layoutDefault} onChange={setLayout} blocks={blocks} labels={CABINET_BLOCKS} title={tr("Cabinet")} />
      <div className="pb-6" />

      {sheet === "slip" && <PayslipSheet id={data.staff.id} onClose={() => setSheet(null)} />}
      {sheet === "ask" && <AskSheet me={data.staff.id} onClose={() => setSheet(null)} onSent={() => setSheet(null)} />}
      {sheet === "kind" && <KindWordsSheet onClose={() => setSheet(null)} />}
      {sheet === "advance" && <AdvanceSheet me={data.staff.id} onClose={() => setSheet(null)} onSent={() => setSheet(null)} />}
      {page === "history" && <HistoryPage history={history} itemById={itemById} money={money} onOpen={onReceipt} onClose={() => setPage(null)} />}
      {page === "tips" && <TipsHistoryPage history={history} money={money} onOpen={onReceipt} onClose={() => setPage(null)} />}
      {page === "shifts" && <ShiftsHistoryPage history={history} onClose={() => setPage(null)} />}
      {guide && (
        <Sheet open onClose={() => setPage(null)} label={tr(guide.title)} title={false}>
          <div className="px-5 pt-1 pb-10">
            <span className="blue-grad grid size-16 place-items-center rounded-full">
              <guide.icon size={28} strokeWidth={1.9} />
            </span>
            <h2 className="mt-4 text-[28px] leading-tight font-bold tracking-[-0.02em]">{tr(guide.title)}</h2>
            <p className="mt-1 text-[15px] text-g-muted">{tr(guide.text)}</p>
            <ol className="mt-6 grid gap-3">
              {guide.points.map((pt, i) => (
                <li key={pt} className="flex gap-3 rounded-[20px] bg-g-fill p-4">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-g-ink text-[13px] font-semibold text-white tabular-nums">{i + 1}</span>
                  <span className="text-[15px] leading-snug">{tr(pt)}</span>
                </li>
              ))}
            </ol>
            <p className="mt-6 flex items-center gap-2 text-[13px] text-g-muted">
              <BookOpen size={15} /> {tr("Your venue can add its own guides.")}
            </p>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function OrderRow({ o, itemById, money, onOpen }: { o: PastOrder; itemById: Map<string, MenuItem>; money: (n: number) => string; onOpen: () => void }) {
  const tr = useTr();
  const dish = useDish();
  const names = o.lines.map((l) => `${l.qty}× ${dish(itemById.get(l.itemId)?.name)}`);
  const total = o.subtotal + o.tip;
  return (
    <button
      onClick={() => {
        haptic("light");
        onOpen();
      }}
      className="press flex w-full items-center gap-3.5 py-3.5 text-left"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-g-fill text-[16px] font-semibold tabular-nums">{o.table}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[15px] font-semibold">
            {tr("Table {n}", { n: o.table })} · #{o.id}
          </span>
          <span className="shrink-0 text-[15px] font-semibold tabular-nums">{money(total)}</span>
        </span>
        <span className="block truncate text-[13px] text-g-muted">{names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "")}</span>
        <span className="block text-[12px] text-g-faint tabular-nums">
          {o.closedAt} · {tr("{n} guest|{n} guests", { n: o.guests })}
          {o.tip ? ` · ${tr("tip {sum}", { sum: money(o.tip) })}` : ""}
        </span>
      </span>
    </button>
  );
}

/** Every order the waiter closed: search by table or dish, filter by period, grouped by day. */
function HistoryPage({ history, itemById, money, onOpen, onClose }: { history: PastOrder[]; itemById: Map<string, MenuItem>; money: (n: number) => string; onOpen: (o: ClosedOrder) => void; onClose: () => void }) {
  const tr = useTr();
  const locale = useLocale();
  const [now] = useState(() => Date.now());
  const [q, setQ] = useState("");
  const [range, setRange] = useState<"today" | "yesterday" | "week" | "month" | "all">("month");
  const list = useMemo(() => {
    const max = { today: 0, yesterday: 1, week: 6, month: 29, all: 9999 }[range];
    const min = range === "yesterday" ? 1 : 0;
    const needle = q.trim().toLowerCase();
    return history.filter((o) => o.day >= min && o.day <= max && (!needle || String(o.table) === needle || String(o.id).includes(needle) || o.lines.some((l) => Object.values(itemById.get(l.itemId)?.name ?? {}).some((v) => (v ?? "").toLowerCase().includes(needle)))));
  }, [history, q, range, itemById]);
  const days = [...new Set(list.map((o) => o.day))];
  return (
    <Sheet open onClose={onClose} label={tr("Order history")} title={false}>
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[28px] leading-tight font-bold tracking-[-0.02em]">{tr("Order history")}</h2>
        <p className="mt-1 text-[14px] text-g-muted">
          {tr("{n} order|{n} orders", { n: list.length })} · {money(list.reduce((n, o) => n + o.subtotal + o.tip, 0))}
        </p>
        <label className="mt-4 flex h-12 items-center gap-2 rounded-full bg-g-fill px-4 text-g-faint">
          <Search size={18} strokeWidth={2} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Table, order number or dish")} className="min-w-0 flex-1 bg-transparent text-[16px] text-g-ink outline-none placeholder:text-g-faint" />
        </label>
        <div className="no-scrollbar -mx-5 mt-3 flex gap-2 overflow-x-auto px-5">
          {(
            [
              ["all", tr("All")],
              ["today", tr("Today")],
              ["yesterday", tr("Yesterday")],
              ["week", tr("This week")],
              ["month", tr("This month")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                haptic("tick");
                setRange(id);
              }}
              aria-pressed={range === id}
              className={`press h-9 shrink-0 rounded-full px-4 text-[14px] font-semibold ${range === id ? "bg-g-ink text-white" : "bg-g-fill text-g-ink-2"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {days.map((d) => {
          const dayList = list.filter((o) => o.day === d);
          return (
            <section key={d} className="mt-6">
              <h3 className="flex items-baseline justify-between text-[13px] font-semibold tracking-[0.06em] text-g-muted uppercase">
                <span>{dayName(d, tr, now, locale)}</span>
                <span className="tracking-normal normal-case tabular-nums">{money(dayList.reduce((n, o) => n + o.subtotal + o.tip, 0))}</span>
              </h3>
              <div className="mt-1 divide-y divide-g-line">
                {dayList.map((o) => (
                  <OrderRow key={o.id} o={o} itemById={itemById} money={money} onOpen={() => onOpen(o)} />
                ))}
              </div>
            </section>
          );
        })}
        {!list.length && <p className="py-16 text-center text-[15px] text-g-muted">{tr("Nothing found")}</p>}
      </div>
    </Sheet>
  );
}
