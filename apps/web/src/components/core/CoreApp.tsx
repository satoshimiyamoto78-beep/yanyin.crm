"use client";

import { honest, useLostWrites } from "@/components/system/honest";

import {
  Activity,
  Building2,
  Check,
  CircleDollarSign,
  Flag,
  Globe2,
  Megaphone,
  ShieldCheck,
  SlidersHorizontal,
  Tags,
  Users,
  UserPlus,
  Wrench,
  HeartPulse,
  LayoutDashboard,
  LifeBuoy,
  ScrollText,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { haptic } from "@/lib/haptics";
import { VENUES, type Venue } from "@/lib/platform";
import {
  CountMoney,
  Island,
  startLoading,
  Reveal,
  ToTop,
  type IslandNotice,
} from "@/components/guest/motion";
import { YanOrb } from "@/components/guest/YanSheet";
import { NorthSky } from "@/components/system/NorthSky";
import { useScheme } from "@/components/system/scheme";
import { ThemeToggle } from "@/components/system/ThemeToggle";
import {
  DataTable,
  EmptyState,
  ListRow,
  NavDock,
  OfflineBar,
  Sidebar,
  Toolbar,
  type FindItem,
} from "@/components/system/Kit";
import { DaysCompareWidget, IconStat } from "@/components/system/Widgets";
import { useBlockLayout } from "@/components/system/BlockLayout";
import { EditableBlocks } from "@/components/system/EditableBlocks";
import { compactMoney } from "@/components/crew/CrewApp";
import { CrewPrefsProvider, useLocale, useTr } from "@/components/crew/prefs";
import { RoleSwitch } from "@/components/auth/RoleSwitch";
import { useBackNav } from "@/components/system/BackNav";
import { ConsoleGate } from "@/components/auth/ConsoleGate";
import { demo, LIVE } from "@/lib/live";
import { platformLive, type PlatformLive } from "@/lib/console-live";
import type { HealthVenue } from "./CoreMore";
import { AccountPage } from "@/components/crew/Settings";
import { YanChat } from "@/components/crew/YanChat";
import { coreAgent } from "./yan-core";
import { CountriesView, HealthView, IncidentsView } from "./CoreMore";
import {
  AnnounceView,
  AuditView,
  CommandStrip,
  DataView,
  FeaturesView,
  PlansView,
  SettingsView,
  TeamView,
  VenueControl,
  YanView,
} from "./Control";

/*
 * yanyin.core: the founder's console (docs/09, wave 4), computer first. The
 * platform at a glance (MRR, venues, GMV, Yan's cost), every venue with its
 * plan and health and a way in as that venue for support, subscriptions and
 * invoices, Yan's usage per venue with limits, features by plan, support
 * tickets and the action journal. Same kit as the venue console.
 */

type Section =
  | "overview"
  | "venues"
  | "billing"
  | "ai"
  | "flags"
  | "support"
  | "journal"
  | "health"
  | "countries"
  | "incidents"
  | "plans"
  | "announce"
  | "settings"
  | "team"
  | "data"
  | "more";

export function CoreApp() {
  return (
    <ConsoleGate surface="core">
      {() => (
        <CrewPrefsProvider>
          <Core />
        </CrewPrefsProvider>
      )}
    </ConsoleGate>
  );
}

function Core() {
  const tr = useTr();
  const [ovLayout, setOvLayout, ovDefault] = useBlockLayout<CoreBlock>("yanyin:core-overview", CORE_IDS);
  const scheme = useScheme();
  const [sec, setSec] = useState<Section>("overview");
  const [venue, setVenue] = useState<string | null>(null);
  const [roles, setRoles] = useState(false);
  const [profileOpen, setAccount] = useState(false);
  const [yan, setYan] = useState(false);
  const [notice, setNotice] = useState<IslandNotice | null>(null);
  // Live: the platform as the database has it, read again every 30 s (lib/console-live.ts).
  const platform = platformLive.use();
  useEffect(() => {
    document.documentElement.dataset.console = "1";
    return () => {
      delete document.documentElement.dataset.console;
    };
  }, []);
  const show = (n: IslandNotice) => {
    setNotice(n);
    setTimeout(() => setNotice((c) => (c === n ? null : c)), n.transient ? 16_000 : 2600);
  };
  // Honest notices (ADR-038): a tick only after the database confirms the change.
  const confirm = honest(show, tr);
  useLostWrites(show, tr);
  // The phone's back: a section returns to the overview, the overview asks before leaving (ADR-045).
  useBackNav({ atHome: sec === "overview", goHome: () => go("overview"), exitText: tr("Press back again to exit") });
  const say = (title: string) => confirm({ title, tone: "green", icon: <Check size={15} strokeWidth={2.6} /> });
  const go = (s: Section) => {
    haptic("light");
    startLoading(420); // every section opens with its data blurring into focus
    setRoles(false);
    setAccount(false);
    setVenue(null);
    setYan(false);
    setSec(s);
    window.scrollTo({ top: 0 });
  };
  const mrr = VENUES.reduce((n, v) => n + v.mrr, 0);
  const gmv = VENUES.reduce((n, v) => n + v.gmv, 0);
  const ai = VENUES.reduce((n, v) => n + v.ai, 0);
  const titles: Record<Section, [string, string]> = {
    overview: [tr("Platform"), tr("All venues, money and Yan at a glance")],
    venues: [
      tr("Venues"),
      tr("{n} venues · {live} live", {
        n: VENUES.length,
        live: VENUES.filter((v) => v.status === "live").length,
      }),
    ],
    billing: [tr("Subscriptions"), tr("Plans, trials, invoices")],
    ai: [tr("Yan"), tr("Models, rules, budget and spend per venue")],
    flags: [tr("Features"), tr("Rollout, plans and the off switch")],
    plans: [tr("Plans and prices"), tr("Prices per country, limits, promo codes")],
    announce: [tr("Announcements"), tr("A message at the top of every app")],
    settings: [tr("Platform settings"), tr("Maintenance, sign-ups, trial, versions")],
    team: [tr("Team and access"), tr("Who works on the platform and what they may do")],
    data: [tr("Data and privacy"), tr("What is kept, how long, who sees it")],
    support: [tr("Support"), tr("Questions from venues")],
    journal: [tr("Journal"), tr("Every change on the platform, nobody can edit it")],
    health: [tr("Venue health"), tr("Who is slipping away, before they cancel")],
    countries: [tr("Countries"), tr("What each country pack switches on")],
    incidents: [tr("Incidents"), tr("What is down, who is affected")],
    more: [tr("More"), tr("Every section of the platform")],
  };
  const nav = [
    { id: "overview", label: tr("Overview"), icon: LayoutDashboard },
    { id: "venues", label: tr("Venues"), icon: Building2 },
    { id: "ai", label: tr("Yan"), icon: Sparkles },
    { id: "support", label: tr("Support"), icon: LifeBuoy, badge: LIVE ? 0 : 2 },
  ];
  const groups = [
    { items: nav },
    {
      title: tr("Money"),
      items: [
        { id: "billing", label: tr("Subscriptions"), icon: CircleDollarSign },
        { id: "plans", label: tr("Plans and prices"), icon: Tags },
      ],
    },
    {
      title: tr("Product"),
      items: [
        { id: "flags", label: tr("Features"), icon: Flag },
        { id: "countries", label: tr("Countries"), icon: Globe2 },
        { id: "announce", label: tr("Announcements"), icon: Megaphone },
        { id: "settings", label: tr("Platform settings"), icon: SlidersHorizontal },
      ],
    },
    {
      title: tr("Reliability"),
      items: [
        { id: "health", label: tr("Venue health"), icon: HeartPulse },
        { id: "incidents", label: tr("Incidents"), icon: Activity },
      ],
    },
    {
      title: tr("Control"),
      items: [
        { id: "journal", label: tr("Journal"), icon: ScrollText },
        { id: "team", label: tr("Team and access"), icon: Users },
        { id: "data", label: tr("Data and privacy"), icon: ShieldCheck },
      ],
    },
  ];

  const account = (
          <button
            type="button"
            onClick={() => (haptic("light"), setAccount(true))}
            className="press flex w-full items-center gap-3 rounded-full p-1.5 text-left"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-g-ink text-[16px] font-bold text-white">
              y
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold">
                yanyin.core
              </span>
              <span className="block truncate text-[12.5px] text-g-muted">
                {tr("Platform owner")}
              </span>
            </span>
          </button>
  );
  const footer = (
          <div className="flex items-center gap-2">
            <ThemeToggle
              dark={scheme.dark}
              onToggle={scheme.toggle}
              label={tr("Light or dark theme")}
              look="plain"
            />
            <button
              type="button"
              onClick={() => (haptic("light"), setYan(true))}
              className="press flex h-10 flex-1 items-center gap-2 rounded-full bg-g-card px-1.5 pr-4 text-[14px] font-semibold"
            >
              <YanOrb size={30} /> {tr("Ask Yan")}
            </button>
          </div>
  );

  // Everything the dock's Find and Yan's agent can reach: venues and actions (sections come from groups).
  const findItems: FindItem[] = [
          ...VENUES.map((v) => ({
            id: `v:${v.id}`,
            label: v.name,
            sub: `${v.city} · ${v.plan} · ${v.owner}`,
            icon: Building2,
            group: tr("Venues"),
            keys: `${v.id} ${v.country}`,
            onPick: () => setVenue(v.id),
          })),
          ...(
            [
              ["Maintenance mode", "settings", Wrench, "техработы maintenance"],
              ["Pause Yan", "ai", Sparkles, "yan ян пауза model модель"],
              ["New code", "plans", Tags, "promo промокод price цена"],
              ["New announcement", "announce", Megaphone, "объявление news"],
              ["Invite", "team", UserPlus, "команда team access"],
              ["Data requests", "data", ShieldCheck, "privacy данные удалить export"],
              ["Support access", "journal", ScrollText, "доступ журнал audit"],
            ] as const
          ).map(([t, sec2, icon, keys]) => ({
            id: `a:${t}`,
            label: tr(t),
            sub: titles[sec2][0],
            icon,
            group: tr("Actions"),
            keys,
            onPick: () => go(sec2),
          })),
  ];

  return (
    <main className="min-h-dvh overflow-x-hidden bg-white pb-28 text-g-ink lg:pb-12">
      <Island notice={notice} />
      <OfflineBar
        text={tr("No internet · changes are saved and sync when it is back")}
      />
      <Sidebar
        active={sec}
        onPick={(id) => go(id as Section)}
        groups={groups}
        head={account}
        foot={footer}
      />
      {/* One loading boundary per section: every number blurs in on open. */}
      <Reveal key={sec} className="lg:pl-[264px]">
        {sec === "overview" ? (
          <>
            <section className="relative isolate px-5 pt-[max(20px,env(safe-area-inset-top))] pb-8 text-white lg:px-10 lg:pt-10">
              <NorthSky />
              <div className="mx-auto max-w-[1100px]">
                <p className="flex items-center gap-1.5 text-[14px] text-white/70">
                  <span className="size-1.5 rounded-full bg-[#5ce0a0]" />{" "}
                  <span className="font-semibold text-white">
                    {tr("All systems normal")}
                  </span>{" "}
                  {!LIVE && <> · {tr("uptime 99.98%")}</>}
                </p>
                <p className="mt-2 text-[14px] text-white/70">MRR</p>
                <p className="text-[40px] leading-none font-bold tracking-[-0.03em] tabular-nums">
                  <CountMoney to={mrr} format={compactMoney} />
                </p>
                <p className="mt-1.5 text-[14px] text-white/75">
                  {tr("ARR {a} · {n} paying venues", {
                    a: compactMoney(mrr * 12),
                    n: VENUES.filter((v) => v.mrr).length,
                  })}
                </p>
              </div>
            </section>
            <Reveal className="relative z-10 mx-auto max-w-[1100px] px-5 lg:px-10">
              {overview()}
            </Reveal>
          </>
        ) : (
          <div className="mx-auto max-w-[1100px] px-5 pt-[max(20px,env(safe-area-inset-top))] lg:px-10 lg:pt-10">
            <h1 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">
              {titles[sec][0]}
            </h1>
            <p className="mt-0.5 text-[14px] text-g-muted">{titles[sec][1]}</p>
            <Reveal key={sec} className="animate-tab mt-6">
              {sec === "venues" && venuesView()}
              {sec === "billing" && <Billing />}
              {sec === "ai" && <YanView say={say} />}
              {sec === "flags" && <FeaturesView say={say} />}
              {sec === "plans" && <PlansView say={say} />}
              {sec === "announce" && <AnnounceView say={say} />}
              {sec === "settings" && <SettingsView say={say} />}
              {sec === "team" && <TeamView say={say} />}
              {sec === "data" && <DataView say={say} />}
              {sec === "support" && <Support say={say} />}
              {sec === "journal" && <AuditView />}
              {sec === "health" && (
                <HealthView
                  venues={LIVE ? liveHealth(platform) : VENUES.map((v, k) => ({
                    id: v.id,
                    name: v.name,
                    orders: Array.from({ length: 14 }, (_, i) => {
                      const base = v.status === "setup" ? 2 : v.status === "trial" ? 18 : v.id === "chaikhana" ? 30 - i * 1.8 : 60 + k * 6;
                      return Math.max(0, Math.round(base + Math.sin(i * 1.7 + k) * base * 0.18));
                    }),
                    staffActive: v.id === "chaikhana" ? 1 : v.status === "setup" ? 1 : Math.max(1, v.staff - 1),
                    staff: Math.max(v.staff, v.id === "chaikhana" ? 6 : v.staff),
                    lastSeen: v.active,
                    setup: v.status === "setup" ? 40 : v.status === "trial" ? 80 : 100,
                  }))}
                  onOpen={setVenue}
                />
              )}
              {sec === "countries" && <CountriesView />}
              {sec === "incidents" && <IncidentsView say={say} />}
            </Reveal>
          </div>
        )}
      </Reveal>
      <NavDock
        label={tr("All sections")}
        find={tr("Find")}
        empty={tr("Nothing found")}
        sectionsLabel={tr("Sections")}
        groups={groups}
        active={sec}
        onPick={(id) => go(id as Section)}
        head={account}
        foot={footer}
        items={findItems}
        yan={
          <button
            type="button"
            aria-label={tr("Ask Yan")}
            onClick={() => (haptic("light"), setYan(true))}
            className="press grid place-items-center rounded-full shadow-[0_8px_24px_-8px_rgba(47,91,255,0.55)]"
          >
            <YanOrb size={52} />
          </button>
        }
      />
      {yan && (
        <YanChat
          chats="core"
          name="Founder"
          money={compactMoney}
          onClose={() => setYan(false)}
          agent={coreAgent({
            tr,
            money: compactMoney,
            find: [
              ...groups.flatMap((g) =>
                g.items.map((x) => ({
                  id: x.id,
                  label: x.label,
                  icon: x.icon,
                  group: tr("Sections"),
                  onPick: () => go(x.id as Section),
                })),
              ),
              ...findItems,
            ],
          })}
        />
      )}
      {venue && (
        <VenueControl
          v={VENUES.find((x) => x.id === venue)!}
          onClose={() => setVenue(null)}
          say={say}
        />
      )}
      {profileOpen && (
        <AccountPage
          pic={<span className="grid size-full place-items-center bg-g-ink text-[40px] font-bold text-white">y</span>}
          name="yanyin.core"
          role={tr("Platform owner")}
          app="core"
          extra={[
            { icon: Users, label: tr("Team and access"), onClick: () => go("team") },
            { icon: ShieldCheck, label: tr("Data and privacy"), onClick: () => go("data") },
          ]}
          dark={scheme.dark}
          onTheme={scheme.toggle}
          onRoles={() => setRoles(true)}
          onNotify={(t) => say(t)}
          onClose={() => setAccount(false)}
        />
      )}
      {roles && <RoleSwitch current="core" onClose={() => setRoles(false)} />}
      <ToTop
        bottom="calc(env(safe-area-inset-bottom) + 92px)"
        label={tr("To the top")}
      />
    </main>
  );

  function overview() {
    const actions = <CommandStrip say={say} onGo={(s) => go(s as Section)} />;
    const stats = (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <IconStat
            art="tables"
            title={tr("Venues")}
            value={String(VENUES.length)}
            sub={tr("{n} live · {t} on trial", {
              n: VENUES.filter((v) => v.status === "live").length,
              t: VENUES.filter((v) => v.status === "trial").length,
            })}
          />
          <IconStat
            art="sales"
            title={tr("GMV this month")}
            value={compactMoney(gmv)}
            sub={tr("through yanyin")}
          />
          <IconStat
            art="guests"
            title={tr("Staff using it")}
            value={String(VENUES.reduce((n, v) => n + v.staff, 0))}
            sub={tr("this week")}
          />
          <IconStat
            art="trophy"
            title={tr("Yan's cost")}
            value={compactMoney(ai)}
            sub={mrr ? tr("{p}% of MRR", { p: Math.round((ai / mrr) * 100) }) : tr("no paid plans yet")}
          />
        </div>
    );
    const needs = LIVE ? <LiveNeeds onOpen={setVenue} onGo={(x) => go(x as Section)} /> : (
        <section>
          <h3 className="mb-3 px-1 text-[20px] font-bold tracking-[-0.02em]">
            {tr("Needs you")}
          </h3>
          <div className="grid gap-2 md:grid-cols-2">
            <ListRow
              onClick={() => go("billing")}
              badge="3"
              badgeTone="chip-orange"
              title={tr("Phở An: trial ends in 3 days")}
              sub={tr("Offer Starter with the first month free")}
            />
            <ListRow
              onClick={() => go("support")}
              badge="2"
              badgeTone="chip-blue"
              title={tr("2 open support questions")}
              sub={tr("Oldest: 40 min ago, The Deck")}
            />
            <ListRow
              onClick={() => setVenue("the-deck")}
              badge="!"
              badgeTone="chip-red"
              title={tr("The Deck: setup stuck at the menu step")}
              sub={tr("Help them import the menu")}
            />
            <ListRow
              onClick={() => go("ai")}
              badge="%"
              badgeTone="chip-green"
              title={tr("Yan stays within budget")}
              sub={tr("{p}% of MRR this month", {
                p: Math.round((ai / mrr) * 100),
              })}
            />
          </div>
        </section>
    );
    return (
      <EditableBlocks
        className="grid gap-4"
        layout={ovLayout}
        fallback={ovDefault}
        onChange={setOvLayout}
        blocks={{ actions, stats, mrr: <Mrr />, needs }}
        labels={CORE_BLOCKS}
        title={tr("Overview")}
      />
    );
  }

  function venuesView() {
    return <Venues onOpen={setVenue} />;
  }

}

type CoreBlock = "actions" | "stats" | "mrr" | "needs";
const CORE_BLOCKS: Record<CoreBlock, { label: string; hint: string }> = {
  actions: { label: "Quick actions", hint: "Announce, add a venue, plans" },
  stats: { label: "Key numbers", hint: "Venues, GMV, staff, Yan's cost" },
  mrr: { label: "MRR", hint: "Monthly recurring revenue by day" },
  needs: { label: "Needs you", hint: "Trials, support, stuck setups" },
};
const CORE_IDS = Object.keys(CORE_BLOCKS) as CoreBlock[];

function Mrr() {
  const tr = useTr();
  const locale = useLocale();
  const platform = platformLive.use();
  if (LIVE) {
    // Live: no subscriptions are billed yet, so the chart is what venues take through yanyin, by day.
    const byDay = new Map((platform?.daily ?? []).map((x) => [x.day, x.gmv]));
    // The database's clock, so the render stays pure.
    const base = platform ? Date.parse(platform.now) : 0;
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(base - (13 - i) * 86_400_000);
      const key = d.toISOString().slice(0, 10);
      return { short: d.toLocaleDateString(locale, { weekday: "short" }).replace(/\.$/, ""), date: String(d.getDate()), value: byDay.get(key) ?? 0 };
    });
    return (
      <DaysCompareWidget
        title={tr("Takings through yanyin")}
        icon={<Activity size={13} strokeWidth={2.4} />}
        days={days}
        format={compactMoney}
        todayNote={tr("tap a day to compare")}
      />
    );
  }
  const vals = [0.6, 0.8, 1.0, 1.49, 1.49, 2.98, 2.98].map((m) => m * 1e6);
  const days = vals.map((value, i) => {
    const d = new Date(2026, 4 + i, 1);
    return {
      short: d
        .toLocaleDateString(locale, { month: "short" })
        .replace(/\.$/, ""),
      date: "",
      value,
    };
  });
  return (
    <DaysCompareWidget
      title={tr("MRR by month")}
      icon={<Activity size={13} strokeWidth={2.4} />}
      days={days}
      format={compactMoney}
      todayNote={tr("tap a month to compare")}
    />
  );
}

function statusOf(v: Venue, tr: (s: string) => string) {
  return v.status === "live"
    ? { t: tr("Live"), c: "chip-green" }
    : v.status === "trial"
      ? { t: tr("Trial"), c: "chip-blue" }
      : v.status === "setup"
        ? { t: tr("Setting up"), c: "chip-orange" }
        : { t: tr("Paused"), c: "chip-gray" };
}

function Venues({ onOpen }: { onOpen: (id: string) => void }) {
  const tr = useTr();
  const [q, setQ] = useState("");
  const [f, setF] = useState("all");
  const rows = VENUES.filter(
    (v) =>
      (f === "all" || v.status === f) &&
      (!q || `${v.name} ${v.city}`.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <>
      <Toolbar
        query={q}
        onQuery={setQ}
        placeholder={tr("Venue or city")}
        chips={[
          { id: "all", label: tr("All"), count: VENUES.length },
          {
            id: "live",
            label: tr("Live"),
            count: VENUES.filter((v) => v.status === "live").length,
          },
          {
            id: "trial",
            label: tr("Trial"),
            count: VENUES.filter((v) => v.status === "trial").length,
          },
          {
            id: "setup",
            label: tr("Setting up"),
            count: VENUES.filter((v) => v.status === "setup").length,
          },
        ]}
        active={f}
        onChip={setF}
      />
      <div className="mt-4">
        <DataTable
          rows={rows}
          rowKey={(v) => v.id}
          onRow={(v) => onOpen(v.id)}
          columns={[
            {
              key: "name",
              label: tr("Venue"),
              render: (v) => (
                <span className="block">
                  <span className="block font-semibold">{v.name}</span>
                  <span className="block text-[12.5px] text-g-muted">
                    {v.city} · {v.country}
                  </span>
                </span>
              ),
              sort: (v) => v.name,
            },
            { key: "plan", label: tr("Plan"), render: (v) => v.plan },
            {
              key: "status",
              label: tr("Status"),
              render: (v) => (
                <span
                  className={`rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${statusOf(v, tr).c}`}
                >
                  {statusOf(v, tr).t}
                </span>
              ),
            },
            {
              key: "gmv",
              label: "GMV",
              align: "right",
              render: (v) => compactMoney(v.gmv),
              sort: (v) => v.gmv,
            },
            {
              key: "mrr",
              label: "MRR",
              align: "right",
              render: (v) => (
                <span className="font-semibold">
                  {v.mrr ? compactMoney(v.mrr) : "—"}
                </span>
              ),
              sort: (v) => v.mrr,
            },
            {
              key: "active",
              label: tr("Last active"),
              align: "right",
              render: (v) => (
                <span className="text-g-muted">{tr(v.active)}</span>
              ),
            },
          ]}
          mobile={(v) => (
            <ListRow
              onClick={() => onOpen(v.id)}
              badge={v.name[0]}
              badgeTone={statusOf(v, tr).c}
              title={v.name}
              sub={`${v.city} · ${v.plan} · ${statusOf(v, tr).t}`}
              right={
                <span className="shrink-0 text-[14px] font-semibold tabular-nums">
                  {v.mrr ? compactMoney(v.mrr) : "—"}
                </span>
              }
            />
          )}
          empty={
            <EmptyState
              art="tables"
              title={tr("No venues found")}
              text={tr("Try another word or filter.")}
            />
          }
        />
      </div>
    </>
  );
}

function Billing() {
  const tr = useTr();
  const rows = demo([
    {
      id: "INV-2611-01",
      venue: "Samarkand",
      plan: "Pro",
      sum: 1_490_000,
      state: "paid",
      date: "1 Nov",
    },
    {
      id: "INV-2611-02",
      venue: "Zabey Community",
      plan: "Pro",
      sum: 1_490_000,
      state: "paid",
      date: "1 Nov",
    },
    {
      id: "TRIAL-PHOAN",
      venue: "Phở An",
      plan: "Starter",
      sum: 0,
      state: "trial",
      date: "ends 17 Nov",
    },
    {
      id: "INV-2610-01",
      venue: "Samarkand",
      plan: "Pro",
      sum: 1_490_000,
      state: "paid",
      date: "1 Oct",
    },
  ], []);
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <IconStat
          art="sales"
          title="MRR"
          value={compactMoney(LIVE ? 0 : 2_980_000)}
          sub={LIVE ? tr("billing starts with the first paid plan") : tr("+100% in a month")}
        />
        <IconStat
          art="guests"
          title={tr("Paying")}
          value={LIVE ? "0" : "2"}
          sub={tr("of {n} venues", { n: LIVE ? VENUES.length : 5 })}
        />
        <IconStat
          art="bookings"
          title={tr("On trial")}
          value={LIVE ? "0" : "1"}
          sub={LIVE ? tr("no trials") : tr("ends 17 Nov")}
        />
        <IconStat
          art="check"
          title={tr("Churn")}
          value="0%"
          sub={tr("this month")}
        />
      </div>
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          {
            key: "id",
            label: tr("Invoice"),
            render: (r) => (
              <span className="font-semibold tabular-nums">{r.id}</span>
            ),
          },
          { key: "venue", label: tr("Venue"), render: (r) => r.venue },
          { key: "plan", label: tr("Plan"), render: (r) => r.plan },
          {
            key: "date",
            label: tr("Date"),
            render: (r) => <span className="text-g-muted">{tr(r.date)}</span>,
          },
          {
            key: "state",
            label: tr("Status"),
            render: (r) => (
              <span
                className={`rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${r.state === "paid" ? "chip-green" : "chip-blue"}`}
              >
                {r.state === "paid" ? tr("Paid") : tr("Trial")}
              </span>
            ),
          },
          {
            key: "sum",
            label: tr("Sum"),
            align: "right",
            render: (r) => (
              <span className="font-semibold">
                {r.sum ? compactMoney(r.sum) : "—"}
              </span>
            ),
          },
        ]}
        mobile={(r) => (
          <ListRow
            badge={r.venue[0]}
            badgeTone={r.state === "paid" ? "chip-green" : "chip-blue"}
            title={`${r.venue} · ${r.plan}`}
            sub={`${r.id} · ${tr(r.date)}`}
            right={
              <span className="shrink-0 text-[14px] font-semibold">
                {r.sum ? compactMoney(r.sum) : tr("Trial")}
              </span>
            }
          />
        )}
        empty={null}
      />
    </div>
  );
}

function Support({ say }: { say: (t: string) => void }) {
  const tr = useTr();
  const [done, setDone] = useState<string[]>([]);
  const tickets = demo([
    {
      id: "s1",
      venue: "The Deck",
      text: "How do we import a menu from a PDF with two columns?",
      at: "40 min ago",
    },
    {
      id: "s2",
      venue: "Phở An",
      text: "Can we print kitchen tickets on an 58 mm printer?",
      at: "2 h ago",
    },
    {
      id: "s3",
      venue: "Samarkand",
      text: "Add Korean to the guest menu",
      at: "yesterday",
    },
  ], []);
  if (!tickets.length)
    return <EmptyState art="bell" title={tr("No questions from venues")} text={tr("A question a venue sends from its console lands here.")} />;
  return (
    <div className="grid gap-2">
      {tickets.map((t) => {
        const closed = done.includes(t.id) || t.id === "s3";
        return (
          <div
            key={t.id}
            className="flex items-center gap-3 rounded-[22px] bg-g-fill p-3 pr-3"
          >
            <span
              className={`grid size-11 shrink-0 place-items-center rounded-full ${closed ? "chip-green" : "chip-blue"}`}
            >
              {closed ? (
                <Check size={18} strokeWidth={2.8} />
              ) : (
                <LifeBuoy size={18} />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">
                {tr(t.text)}
              </span>
              <span className="block truncate text-[12.5px] text-g-muted">
                {t.venue} · {tr(t.at)}
              </span>
            </span>
            {!closed && (
              <button
                type="button"
                onClick={() => (
                  haptic("success"),
                  setDone((d) => [...d, t.id]),
                  say(
                    tr("Answered · {v} sees it in their console", {
                      v: t.venue,
                    }),
                  )
                )}
                className="press h-10 shrink-0 rounded-full bg-g-ink px-4 text-[13px] font-semibold text-white"
              >
                {tr("Answer")}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------ Live (ADR-035) */

/** Venue health from the database: orders per day, people on the team, how far the setup got. */
function liveHealth(d: PlatformLive | null): HealthVenue[] {
  return (d?.venues ?? [])
    .filter((v) => v.status !== "deleted")
    .map((v) => ({
      id: v.slug,
      name: v.name,
      orders: v.orders14 ?? [],
      staffActive: v.members,
      staff: v.members,
      lastSeen: v.lastSeen ? new Date(v.lastSeen).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never",
      setup: (v.tables > 0 ? 40 : 0) + (v.devices > 0 ? 30 : 0) + (v.members > 0 ? 30 : 0),
    }));
}

/** What needs the founder now, from the real venues: paused, no team yet, no orders yet, tablets never online. */
function LiveNeeds({ onOpen, onGo }: { onOpen: (id: string) => void; onGo: (s: string) => void }) {
  const tr = useTr();
  const d = platformLive.use();
  const rows: { id: string; badge: string; tone: string; title: string; sub: string; on: () => void }[] = [];
  for (const v of d?.venues ?? []) {
    if (v.status === "deleted") continue;
    if (v.status === "paused")
      rows.push({ id: `p${v.slug}`, badge: "!", tone: "chip-gray", title: tr("{v}: paused", { v: v.name }), sub: tr("Guests cannot order"), on: () => onOpen(v.slug) });
    if (!v.members)
      rows.push({ id: `m${v.slug}`, badge: "0", tone: "chip-orange", title: tr("{v}: nobody on the team yet", { v: v.name }), sub: tr("Send the owner an invite code"), on: () => onOpen(v.slug) });
    if (!v.orders30)
      rows.push({ id: `o${v.slug}`, badge: "0", tone: "chip-blue", title: tr("{v}: no orders yet", { v: v.name }), sub: tr("Help them with the first shift"), on: () => onOpen(v.slug) });
    if (v.devices && !v.lastSeen)
      rows.push({ id: `d${v.slug}`, badge: String(v.devices), tone: "chip-orange", title: tr("{v}: tablets never came online", { v: v.name }), sub: tr("Pair the station screens"), on: () => onOpen(v.slug) });
  }
  return (
    <section>
      <h3 className="mb-3 px-1 text-[20px] font-bold tracking-[-0.02em]">{tr("Needs you")}</h3>
      {rows.length ? (
        <div className="grid gap-2 md:grid-cols-2">
          {rows.map((r) => (
            <ListRow key={r.id} onClick={r.on} badge={r.badge} badgeTone={r.tone} title={r.title} sub={r.sub} />
          ))}
        </div>
      ) : (
        <ListRow onClick={() => onGo("venues")} badge="0" badgeTone="chip-green" title={tr("All calm")} sub={tr("Nothing needs you right now")} />
      )}
    </section>
  );
}
