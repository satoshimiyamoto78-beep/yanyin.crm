"use client";

import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Store,
  Trash2,
  UserPlus,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Menu } from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { failed, signOut, type Access, type VenueAccess } from "@/lib/auth";
import { inviteOwner, setVenueState, useRealVenues, type RealVenue } from "@/lib/platform-live";
import { cloudVenue, useMenuPublish, venueStatus } from "@/lib/venue-sync";
import { go as goSurface, menuHref } from "@/lib/surfaces";
import { Island, Reveal, startLoading, type IslandNotice } from "@/components/guest/motion";
import { NorthSky } from "@/components/system/NorthSky";
import { useScheme } from "@/components/system/scheme";
import { ThemeToggle } from "@/components/system/ThemeToggle";
import { BrandQr, EmptyState, Group, NavDock, Row, Sidebar, Skeleton, type NavItem } from "@/components/system/Kit";
import { CrewPrefsProvider, useTr } from "@/components/crew/prefs";
import { MenuAdmin } from "@/components/hq/MenuAdmin";
import { Confirm } from "@/components/core/Control";

/*
 * The real consoles (ADR-034). On the live sites core and hq show the
 * database and nothing else: no made-up venues, people or money. A section
 * appears here once it has a backend; until then it lives only in the demo.
 *   core: every real venue with its state, counts and the founder's actions.
 *   hq:   the venue's menu and games, its invitations, its status and links.
 */

type Say = (title: string, tone?: "green" | "orange") => void;

function useNotice(): [IslandNotice | null, Say] {
  const [notice, setNotice] = useState<IslandNotice | null>(null);
  const say: Say = (title, tone = "green") => {
    const n: IslandNotice = { title, tone, icon: tone === "green" ? <Check size={15} strokeWidth={2.6} /> : undefined };
    setNotice(n);
    setTimeout(() => setNotice((c) => (c === n ? null : c)), 2600);
  };
  return [notice, say];
}

/** Sidebar on a computer, the Find | ≡ pill on a phone; the person and sign-out at the foot. */
function Shell({
  title,
  who,
  groups,
  active,
  onPick,
  children,
  notice,
}: {
  title: string;
  who: string;
  groups: { title?: string; items: NavItem[] }[];
  active: string;
  onPick: (id: string) => void;
  children: ReactNode;
  notice: IslandNotice | null;
}) {
  const tr = useTr();
  const scheme = useScheme();
  useEffect(() => {
    document.documentElement.dataset.console = "1";
    return () => {
      delete document.documentElement.dataset.console;
    };
  }, []);
  const head = (
    <div className="flex items-center gap-3 p-1.5">
      <span className="blue-grad grid size-10 shrink-0 place-items-center rounded-full text-[16px] font-bold">{(title[0] ?? "Y").toUpperCase()}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold">{title}</span>
        <span className="block truncate text-[12.5px] text-g-muted">{who}</span>
      </span>
    </div>
  );
  const foot = (
    <div className="flex items-center gap-2">
      <ThemeToggle dark={scheme.dark} onToggle={scheme.toggle} label={tr("Light or dark theme")} look="plain" />
      <button
        type="button"
        onClick={() => (haptic("light"), void signOut().then(() => window.location.reload()))}
        className="press flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-g-card text-[14px] font-semibold text-[#e5484d]"
      >
        <LogOut size={16} strokeWidth={2.2} /> {tr("Sign out")}
      </button>
    </div>
  );
  return (
    <main className="min-h-dvh overflow-x-hidden bg-g-bg pb-28 text-g-ink lg:pb-10">
      <Island notice={notice} />
      <Sidebar active={active} onPick={onPick} groups={groups} head={head} foot={foot} />
      <div className="lg:pl-[264px]">{children}</div>
      <NavDock label={tr("All sections")} find={tr("Find")} empty={tr("Nothing found")} sectionsLabel={tr("Sections")} groups={groups} active={active} onPick={onPick} head={head} foot={foot} />
    </main>
  );
}

function Page({ title, sub, sky, children }: { title: string; sub: string; sky?: ReactNode; children: ReactNode }) {
  if (sky)
    return (
      <>
        <section className="relative isolate px-5 pt-[max(20px,env(safe-area-inset-top))] pb-8 text-white lg:px-10 lg:pt-10">
          <NorthSky />
          <div className="mx-auto max-w-[1100px]">
            <h1 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">{title}</h1>
            <p className="mt-0.5 text-[14px] text-white/75">{sub}</p>
            {sky}
          </div>
        </section>
        <Reveal className="relative z-10 mx-auto max-w-[1100px] px-5 lg:px-10">{children}</Reveal>
      </>
    );
  return (
    <div className="mx-auto max-w-[1100px] px-5 pt-[max(20px,env(safe-area-inset-top))] lg:px-10 lg:pt-10">
      <h1 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">{title}</h1>
      <p className="mt-0.5 text-[14px] text-g-muted">{sub}</p>
      <Reveal className="animate-tab mt-6">{children}</Reveal>
    </div>
  );
}

const STATUS_TONE: Record<RealVenue["status"], string> = {
  open: "chip-green",
  paused: "chip-orange",
  deleted: "chip-red",
};
const STATUS_LABEL: Record<RealVenue["status"], string> = { open: "Open", paused: "Paused", deleted: "Deleted" };

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="rounded-[22px] bg-white/12 px-4 py-3 backdrop-blur-sm">
      <p className="text-[26px] leading-none font-bold tabular-nums">{value}</p>
      <p className="mt-1 text-[13px] text-white/75">{label}</p>
    </div>
  );
}

/* ================================================================ core */

export function LiveCore({ access }: { access: Access }) {
  return (
    <CrewPrefsProvider>
      <Core access={access} />
    </CrewPrefsProvider>
  );
}

function Core({ access }: { access: Access }) {
  const tr = useTr();
  const venues = useRealVenues();
  const [notice, say] = useNotice();
  const [open, setOpen] = useState<string | null>(null);
  const v = venues?.find((x) => x.locationId === open) ?? null;
  const live = venues?.filter((x) => x.status !== "deleted") ?? [];
  const groups = [{ items: [{ id: "venues", label: tr("Venues"), icon: Building2, badge: live.length }] }];
  return (
    <Shell title="yanyin.core" who={access.email} groups={groups} active="venues" onPick={() => setOpen(null)} notice={notice}>
      <Page
        title={tr("Venues")}
        sub={tr("Only real venues from the database.")}
        sky={
          <div className="mt-5 grid max-w-[520px] grid-cols-3 gap-2">
            <Stat value={venues ? live.length : "–"} label={tr("Venues")} />
            <Stat value={venues ? live.reduce((n, x) => n + x.ordersToday, 0) : "–"} label={tr("Orders today")} />
            <Stat value={venues ? live.reduce((n, x) => n + x.devices, 0) : "–"} label={tr("Devices")} />
          </div>
        }
      >
        <div className="mt-5 grid gap-4">
          {!venues ? (
            <Skeleton rows={2} />
          ) : venues.length === 0 ? (
            <EmptyState art="floor" title={tr("No venues yet")} text={tr("A venue appears here once it is created in the database.")} />
          ) : (
            <Group>
              {venues.map((x) => (
                <Row
                  key={x.locationId}
                  icon={Store}
                  title={x.name}
                  sub={`${x.city ? `${x.city} · ` : ""}${tr("{n} people", { n: String(x.members) })} · ${tr("{n} devices", { n: String(x.devices) })} · ${tr("{n} orders today", { n: String(x.ordersToday) })}`}
                  right={<span className={`shrink-0 rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${STATUS_TONE[x.status]}`}>{tr(STATUS_LABEL[x.status])}</span>}
                  onClick={() => (haptic("light"), setOpen(x.locationId))}
                />
              ))}
            </Group>
          )}
        </div>
      </Page>
      {v && <VenueActions v={v} onClose={() => setOpen(null)} say={say} />}
    </Shell>
  );
}

function VenueActions({ v, onClose, say }: { v: RealVenue; onClose: () => void; say: Say }) {
  const tr = useTr();
  const [ask, setAsk] = useState<null | "pause" | "open" | "delete" | "restore" | "invite">(null);
  const [code, setCode] = useState<string | null>(null);
  const run = async (state: "pause" | "open" | "delete" | "restore", why?: string) => {
    const r = await setVenueState(v.locationId, state, why);
    if (failed(r)) return say(tr(r.error), "orange");
    setAsk(null);
    say(tr(state === "pause" ? "Paused" : state === "open" ? "Open again" : state === "delete" ? "Deleted" : "Restored"));
  };
  if (ask === "pause")
    return <Confirm title={tr("Pause {v}?", { v: v.name })} text={tr("Guests see that the menu is paused; new orders and the venue's devices stop until you resume.")} action={tr("Pause")} reason={tr("Why? It goes to the journal")} onClose={() => setAsk(null)} onGo={(why) => void run("pause", why)} />;
  if (ask === "open") return <Confirm title={tr("Resume {v}?", { v: v.name })} text={tr("Guests can order again; the devices work again.")} action={tr("Resume")} onClose={() => setAsk(null)} onGo={() => void run("open")} />;
  if (ask === "delete")
    return (
      <Confirm
        danger
        title={tr("Delete {v}?", { v: v.name })}
        text={tr("It stops at once. For 30 days you can restore it; after that it is erased if it never took a payment, and archived if it did.")}
        action={tr("Delete the venue")}
        reason={tr("Why? It goes to the journal")}
        typeToConfirm={v.name}
        onClose={() => setAsk(null)}
        onGo={(why) => void run("delete", why)}
      />
    );
  if (ask === "restore") return <Confirm title={tr("Restore {v}?", { v: v.name })} text={tr("It comes back paused; resume it when it is ready.")} action={tr("Restore")} onClose={() => setAsk(null)} onGo={() => void run("restore")} />;
  if (ask === "invite")
    return (
      <Confirm
        title={tr("Invitation for {v}", { v: v.name })}
        text={code ? tr("Give this code to the owner. It works once, at the console's sign-in: “I have an invitation code”.") : tr("A one-time code makes its holder the owner of {v}. Give it only to the owner.", { v: v.name })}
        action={code ? tr("Copy the code") : tr("Make the code")}
        onClose={() => (setAsk(null), setCode(null))}
        onGo={async () => {
          if (code) {
            void navigator.clipboard?.writeText(code);
            return say(tr("Copied"));
          }
          const r = await inviteOwner(v.locationId);
          if (failed(r)) return say(tr(r.error), "orange");
          setCode(r);
        }}
      >
        {code && <p className="mt-4 rounded-[20px] bg-g-fill py-4 text-center font-mono text-[28px] font-bold tracking-[0.08em] select-all">{code}</p>}
      </Confirm>
    );
  const purge = v.purgeAt ? new Date(v.purgeAt).toLocaleDateString() : "";
  return (
    <Confirm title={v.name} text={v.status === "deleted" ? tr("Deleted. Restore before {d}, or it is erased if it never took a payment.", { d: purge }) : tr("{n} people · {d} devices · {o} orders today", { n: String(v.members), d: String(v.devices), o: String(v.ordersToday) })} action={tr("Done")} onClose={onClose} onGo={onClose}>
      <div className="mt-4 grid gap-1">
        {v.status !== "deleted" && (
          <>
            <a href={goSurface("hq")} className="press flex h-12 items-center gap-3 rounded-[16px] px-2 text-[15px] font-semibold">
              <ExternalLink size={18} className="text-g-blue" /> {tr("Open its console")}
            </a>
            <a href={menuHref(v.slug)} target="_blank" rel="noreferrer" className="press flex h-12 items-center gap-3 rounded-[16px] px-2 text-[15px] font-semibold">
              <UtensilsCrossed size={18} className="text-g-blue" /> {tr("Open the guest menu")}
            </a>
            <button type="button" onClick={() => setAsk("invite")} className="press flex h-12 items-center gap-3 rounded-[16px] px-2 text-left text-[15px] font-semibold">
              <UserPlus size={18} className="text-g-blue" /> {tr("Invite the owner")}
            </button>
            {v.status === "open" ? (
              <button type="button" onClick={() => setAsk("pause")} className="press flex h-12 items-center gap-3 rounded-[16px] px-2 text-left text-[15px] font-semibold">
                <Pause size={18} className="text-g-orange" /> {tr("Pause the venue")}
              </button>
            ) : (
              <button type="button" onClick={() => setAsk("open")} className="press flex h-12 items-center gap-3 rounded-[16px] px-2 text-left text-[15px] font-semibold">
                <Play size={18} className="text-g-green" /> {tr("Resume the venue")}
              </button>
            )}
            <button type="button" onClick={() => setAsk("delete")} className="press flex h-12 items-center gap-3 rounded-[16px] px-2 text-left text-[15px] font-semibold text-[#e5484d]">
              <Trash2 size={18} /> {tr("Delete the venue")}
            </button>
          </>
        )}
        {v.status === "deleted" && (
          <button type="button" onClick={() => setAsk("restore")} className="press flex h-12 items-center gap-3 rounded-[16px] px-2 text-left text-[15px] font-semibold">
            <RotateCcw size={18} className="text-g-blue" /> {tr("Restore")}
          </button>
        )}
      </div>
    </Confirm>
  );
}

/* ================================================================ hq */

export function LiveHq({ menu, venue, access }: { menu: Menu; venue: VenueAccess; access: Access }) {
  return (
    <CrewPrefsProvider>
      <Hq menu={menu} venue={venue} access={access} />
    </CrewPrefsProvider>
  );
}

type HqSection = "menu" | "team" | "venue";
const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", manager: "Manager" };

function Hq({ menu, venue, access }: { menu: Menu; venue: VenueAccess; access: Access }) {
  const tr = useTr();
  const [notice, say] = useNotice();
  const [sec, setSec] = useState<HqSection>("menu");
  useMenuPublish(menu, venue, (text) => say(tr(text), "orange"));
  useEffect(() => {
    cloudVenue.set(venue);
    return () => cloudVenue.set(null);
  }, [venue]);
  const role = venue.roles.find((r) => ROLE_LABEL[r]) ?? venue.roles[0] ?? "";
  const founderHere = access.founder && !access.venues.some((x) => x.locationId === venue.locationId);
  const groups = [
    {
      items: [
        { id: "menu", label: tr("Menu and games"), icon: UtensilsCrossed },
        { id: "team", label: tr("Team"), icon: Users },
        { id: "venue", label: tr("Venue"), icon: Store },
      ],
    },
  ];
  const pick = (id: string) => {
    haptic("light");
    startLoading(420);
    setSec(id as HqSection);
    window.scrollTo({ top: 0 });
  };
  return (
    <Shell title={venue.name} who={`${access.email} · ${tr(founderHere ? "Founder" : (ROLE_LABEL[role] ?? role))}`} groups={groups} active={sec} onPick={pick} notice={notice}>
      {sec === "menu" && (
        <Page title={tr("Menu and games")} sub={tr("Changes save to the venue and reach guests, waiters and the kitchen within half a minute.")}>
          <MenuAdmin menu={menu} notify={(t) => say(t)} />
        </Page>
      )}
      {sec === "team" && <TeamInvites venue={venue} canOwner={founderHere || venue.roles.includes("owner")} say={say} />}
      {sec === "venue" && <VenueInfo venue={venue} />}
    </Shell>
  );
}

const INVITE_ROLES: { id: string; label: string; sub: string }[] = [
  { id: "manager", label: "Manager", sub: "Menu, team and the day; no money" },
  { id: "admin", label: "Admin", sub: "Runs the venue day to day" },
  { id: "owner", label: "Co-owner", sub: "Everything, money included" },
];

function TeamInvites({ venue, canOwner, say }: { venue: VenueAccess; canOwner: boolean; say: Say }) {
  const tr = useTr();
  const [role, setRole] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  return (
    <Page title={tr("Team")} sub={tr("People join by a one-time invitation code. Waiters and the kitchen work on paired devices for now.")}>
      <Group title={tr("Invite to the console")}>
        {INVITE_ROLES.filter((r) => r.id !== "owner" || canOwner).map((r) => (
          <Row key={r.id} icon={UserPlus} title={tr(r.label)} sub={tr(r.sub)} onClick={() => (haptic("light"), setRole(r.id))} />
        ))}
      </Group>
      {role && (
        <Confirm
          title={tr("Invitation: {r}", { r: tr(INVITE_ROLES.find((x) => x.id === role)!.label) })}
          text={code ? tr("Give this code to the person. It works once, at the console's sign-in: “I have an invitation code”.") : tr("A one-time code for {v}. Give it only to this person.", { v: venue.name })}
          action={code ? tr("Copy the code") : tr("Make the code")}
          onClose={() => (setRole(null), setCode(null))}
          onGo={async () => {
            if (code) {
              void navigator.clipboard?.writeText(code);
              return say(tr("Copied"));
            }
            const r = await inviteOwner(venue.locationId, [role]);
            if (failed(r)) return say(tr(r.error), "orange");
            setCode(r);
          }}
        >
          {code && (
            <p className="mt-4 flex items-center justify-center gap-2 rounded-[20px] bg-g-fill py-4 font-mono text-[28px] font-bold tracking-[0.08em] select-all">
              {code} <Copy size={18} className="text-g-muted" />
            </p>
          )}
        </Confirm>
      )}
    </Page>
  );
}

function VenueInfo({ venue }: { venue: VenueAccess }) {
  const tr = useTr();
  const status = venueStatus(venue.slug).use();
  // On the live hq site the guest menu is on its own site, so the link is already absolute.
  const href = menuHref(venue.slug);
  const full = href;
  const state = status ?? venue.status;
  return (
    <Page title={tr("Venue")} sub={tr("Its status on the platform and the guest menu link.")}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Group>
          <Row icon={Store} title={venue.name} sub={tr(state === "paused" ? "Paused by the platform: guests cannot order" : state === "closed" ? "Closed" : "Open: guests can order")} />
          <Row icon={ExternalLink} title={tr("Open the guest menu")} sub={full} onClick={() => window.open(href, "_blank")} />
        </Group>
        <Group title={tr("Guest menu QR")}>
          <div className="grid place-items-center px-4 pt-2 pb-5">{full && <BrandQr value={full} size={200} label={tr("Guest menu QR")} />}</div>
        </Group>
      </div>
    </Page>
  );
}
