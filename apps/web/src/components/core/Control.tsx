"use client";

import {
  Ban,
  Check,
  Clock,
  Download,
  Eye,
  KeyRound,
  LifeBuoy,
  Lock,
  LogIn,
  Megaphone,
  Plus,
  Power,
  ShieldCheck,
  Trash2,
  UserPlus,
  Wrench,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { haptic } from "@/lib/haptics";
import { go } from "@/lib/surfaces";
import { failed } from "@/lib/auth";
import { inviteOwner, setVenueState, useRealVenues } from "@/lib/platform-live";
import { dbJournal, platformLive } from "@/lib/console-live";
import { LIVE } from "@/lib/live";
import {
  accessStore,
  announceStore,
  audit,
  auditStore,
  CURRENCY,
  dataReqStore,
  featureStore,
  nowHM,
  planStore,
  PLANS,
  promoStore,
  ROLE_CAN,
  settingsStore,
  teamStore,
  venueControlStore,
  VENUES,
  YAN_MODELS,
  yanStore,
  type Audience,
  type AuditArea,
  type Override,
  type Plan,
  type TeamRole,
  type Venue,
} from "@/lib/platform";
import { PeekCard } from "@/components/guest/motion";
import { Sheet } from "@/components/guest/ui";
import { ArtScene } from "@/components/system/Art";
import { Group, Row, Switch } from "@/components/system/Kit";
import { IconStat } from "@/components/system/Widgets";
import { compactMoney } from "@/components/crew/CrewApp";
import { useTr } from "@/components/crew/prefs";

/*
 * The founder's hands on the platform (ADR-025): every venue can be changed
 * (plan, trial, free months, features, Yan's budget, pause, close), every
 * plan and price, every feature and its rollout, Yan's models and rules,
 * platform switches (maintenance, sign-ups), announcements, the platform team
 * and their rights, data requests. Every change asks once where it matters and
 * lands in the platform journal, which nobody can edit. A venue's own data
 * (bills, chats) is opened only through support access: with a reason, for a
 * limited time, and the owner is told.
 */

type Say = (t: string) => void;

const pill = (on: boolean) =>
  `press flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold whitespace-nowrap transition-colors ${on ? "bg-g-ink text-white [[data-scheme=dark]_&]:bg-white [[data-scheme=dark]_&]:text-[#0b0b0f]" : "bg-g-fill text-g-ink-2"}`;
const field =
  "h-12 w-full rounded-[16px] bg-g-fill px-4 text-[15px] outline-none placeholder:text-g-faint";

/** A segmented choice: small capsules, one picked. */
function Seg<T extends string>({ value, options, onPick }: { value: T; options: { id: T; label: string; tone?: string }[]; onPick: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => (haptic("tick"), onPick(o.id))}
          className={value === o.id && o.tone ? `press flex h-9 items-center rounded-full px-3.5 text-[13.5px] font-semibold ${o.tone}` : pill(value === o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * One question before a change that matters: what happens, an optional
 * reason (it goes to the journal), and a red button for what cannot be undone.
 */
export function Confirm({
  title,
  text,
  action,
  danger,
  reason,
  typeToConfirm,
  onClose,
  onGo,
  children,
}: {
  title: string;
  text: string;
  action: string;
  danger?: boolean;
  /** Ask why; the answer is kept in the journal. */
  reason?: string;
  /** Ask to type this word to confirm (closing a venue). */
  typeToConfirm?: string;
  onClose: () => void;
  onGo: (reason: string) => void;
  children?: ReactNode;
}) {
  const tr = useTr();
  const [why, setWhy] = useState("");
  const [typed, setTyped] = useState("");
  const ok = (!reason || why.trim().length > 2) && (!typeToConfirm || typed.trim() === typeToConfirm);
  return (
    <PeekCard label={title} onClose={onClose} z={120}>
      <p className="text-[19px] leading-tight font-bold">{title}</p>
      <p className="mt-1.5 text-[14px] leading-snug text-g-muted">{text}</p>
      {children}
      {reason && <textarea value={why} onChange={(e) => setWhy(e.target.value)} placeholder={reason} rows={2} className="mt-3 w-full resize-none rounded-[16px] bg-g-fill px-4 py-3 text-[15px] outline-none placeholder:text-g-faint" />}
      {typeToConfirm && (
        <>
          <p className="mt-3 text-[13px] text-g-muted">{tr("Type {w} to confirm", { w: typeToConfirm })}</p>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} className={`${field} mt-1.5`} />
        </>
      )}
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onClose} className="press h-12 flex-1 rounded-full bg-g-fill text-[15px] font-semibold">
          {tr("Cancel")}
        </button>
        <button
          type="button"
          disabled={!ok}
          onClick={() => (haptic(danger ? "light" : "success"), onGo(why.trim()))}
          className={`press h-12 flex-1 rounded-full text-[15px] font-semibold disabled:opacity-40 ${danger ? "bg-[#e5484d] text-white" : "blue-grad"}`}
        >
          {action}
        </button>
      </div>
    </PeekCard>
  );
}

/* ================================================================ Venue control */

export function VenueControl({ v, onClose, say }: { v: Venue; onClose: () => void; say: Say }) {
  const tr = useTr();
  const all = venueControlStore.use();
  const c = all[v.id] ?? {};
  const set = (patch: Partial<typeof c>) => venueControlStore.set({ ...all, [v.id]: { ...c, ...patch } });
  const features = featureStore.use();
  const plans = planStore.use();
  const sessions = accessStore.use();
  const rows = auditStore.use().filter((r) => r.venue === v.id);
  const live = sessions.find((s) => s.venue === v.id && !s.ended);
  const plan = c.plan ?? v.plan;
  const [tab, setTab] = useState<"main" | "money" | "features" | "access" | "journal">("main");
  const [ask, setAsk] = useState<null | "plan" | "suspend" | "resume" | "access" | "close" | "reset" | "export" | "restore" | "invite">(null);
  const [nextPlan, setNextPlan] = useState<Plan>(plan);
  const [minutes, setMinutes] = useState(30);
  const cap = c.yanCap ?? plans[plan].yan;
  // The same venue in the database, when the founder is signed in: its status and actions are real.
  const real = useRealVenues()?.find((r) => r.name.toLowerCase() === v.name.toLowerCase()) ?? null;
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  /** Runs the real change first; the console's own record follows only when the database said yes. */
  const realDo = async (state: "pause" | "open" | "delete" | "restore", why: string | undefined, then: () => void) => {
    if (!real) return then();
    setBusy(true);
    const r = await setVenueState(real.locationId, state, why);
    setBusy(false);
    if (failed(r)) return say(tr(r.error));
    then();
  };
  const paused = real ? real.status === "paused" : !!c.suspended;
  const deleted = real ? real.status === "deleted" : !!c.closed;
  const status = deleted ? [tr("Deleted"), "chip-red"] : paused ? [tr("Paused by the platform"), "chip-red"] : v.status === "live" ? [tr("Live"), "chip-green"] : v.status === "trial" ? [tr("Trial"), "chip-blue"] : [tr("Setting up"), "chip-orange"];

  return (
    <Sheet open wide onClose={onClose} label={v.name} title={false}>
      <div className="px-5 pt-1 pb-12">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold text-g-muted">
              {v.city} · {v.country} · {tr("owner")} {v.owner}
            </p>
            <h2 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">{v.name}</h2>
            <span className={`mt-1 inline-block rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${status[1]}`}>{status[0]}</span>
          </div>
          {live && (
            <span className="chip-orange flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-semibold">
              <Eye size={15} /> {tr("Support access until {t}", { t: live.until })}
            </span>
          )}
        </div>

        <div className="no-scrollbar -mx-5 mt-5 flex gap-1.5 overflow-x-auto px-5">
          {(
            [
              ["main", tr("Overview")],
              ["money", tr("Plan and money")],
              ["features", tr("Features")],
              ["access", tr("Access")],
              ["journal", tr("Journal")],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" onClick={() => (haptic("tick"), setTab(id))} className={pill(tab === id)}>
              {label}
            </button>
          ))}
        </div>

        <div key={tab} className="animate-tab mt-5">
          {tab === "main" && (
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
              <div className="grid gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <IconStat art="sales" title="GMV" value={compactMoney(v.gmv)} sub={tr("this month")} />
                  <IconStat art="check" title="MRR" value={v.mrr ? compactMoney(v.mrr) : "—"} sub={`${tr("Plan")} ${plan}`} />
                  <IconStat art="guests" title={tr("Staff")} value={String(v.staff)} sub={tr("last active {t}", { t: tr(v.active) })} />
                  <IconStat art="trophy" title={tr("Yan's cost")} value={compactMoney(v.ai)} sub={tr("of {n} a month", { n: compactMoney(cap) })} />
                </div>
                <Group title={tr("Setup")}>
                  {[
                    [tr("Menu"), v.status !== "setup"],
                    [tr("Tables and QR"), v.status !== "setup"],
                    [tr("Team invited"), v.staff > 2],
                    [tr("E-invoices"), plan !== "Free" && v.status === "live"],
                  ].map(([t, ok]) => (
                    <Row key={t as string} title={t as string} right={<span className={`grid size-7 place-items-center rounded-full ${ok ? "chip-green" : "chip-orange"}`}>{ok ? <Check size={14} strokeWidth={3} /> : "!"}</span>} />
                  ))}
                </Group>
              </div>
              <div className="grid gap-3">
                <Group title={tr("Your note")}>
                  <textarea
                    defaultValue={c.note}
                    onBlur={(e) => e.target.value !== (c.note ?? "") && (set({ note: e.target.value }), say(tr("Note saved")))}
                    rows={4}
                    placeholder={tr("Only the platform team sees it")}
                    className="w-full resize-none rounded-[20px] bg-g-fill px-4 py-3 text-[15px] leading-snug outline-none placeholder:text-g-faint"
                  />
                </Group>
                <Group title={tr("Quick actions")}>
                  <Row icon={LogIn} title={tr("Open the console as this venue")} sub={tr("Support access: with a reason, for a set time, the owner is told")} onClick={() => setAsk("access")} />
                  <Row icon={KeyRound} title={tr("Send the owner a new sign-in link")} sub={v.owner} onClick={() => setAsk("reset")} />
                  <Row icon={Download} title={tr("Export the venue's data")} sub={tr("Menu, bills, accounting, team · ZIP")} onClick={() => setAsk("export")} />
                </Group>
              </div>
            </div>
          )}

          {tab === "money" && (
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
              <Group title={tr("Plan")}>
                {PLANS.map((p) => (
                  <Row
                    key={p}
                    title={p}
                    sub={`${plans[p].price[v.country] ? `${plans[p].price[v.country]!.toLocaleString("en")} ${CURRENCY[v.country] ?? ""}` : tr("Free")} · ${p === plan ? tr("Current") : tr("Tap to switch")}`}
                    right={p === plan ? <span className="blue-grad grid size-7 place-items-center rounded-full"><Check size={14} strokeWidth={3} /></span> : undefined}
                    onClick={p === plan ? undefined : () => (setNextPlan(p), setAsk("plan"))}
                  />
                ))}
              </Group>
              <div className="grid gap-4">
                <Group title={tr("Trial and free months")}>
                  <Row icon={Clock} title={tr("Trial")} sub={c.trialEnds ? tr("ends {d}", { d: c.trialEnds }) : tr("No trial")} />
                  <div className="flex flex-wrap gap-1.5 px-1 pt-1">
                    {[7, 14, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          const end = new Date(Date.now() + d * 864e5).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
                          set({ trialEnds: end });
                          audit("money", "Trial extended to {d}", { d: end }, { venue: v.id, sensitive: true });
                          say(tr("Trial extended to {d}", { d: end }));
                        }}
                        className={pill(false)}
                      >
                        {tr("+{n} days", { n: d })}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const n = (c.freeMonths ?? 0) + 1;
                        set({ freeMonths: n });
                        audit("money", "Free month given · {n} in total", { n }, { venue: v.id, sensitive: true });
                        say(tr("Free month given · {n} in total", { n }));
                      }}
                      className={pill(false)}
                    >
                      {tr("Give a free month")}
                      {c.freeMonths ? ` · ${c.freeMonths}` : ""}
                    </button>
                  </div>
                </Group>
                <Group title={tr("Yan's budget for this venue")}>
                  <div className="rounded-[20px] bg-g-fill p-4">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[15px] font-semibold">{compactMoney(cap)} / {tr("month")}</span>
                      <span className="text-[13px] text-g-muted">{c.yanCap ? tr("own limit") : tr("from the plan")}</span>
                    </div>
                    <input type="range" min={0} max={2_000_000} step={50_000} value={cap} onChange={(e) => set({ yanCap: Number(e.target.value) })} onPointerUp={() => audit("yan", "Yan's budget set to {n}", { n: compactMoney(cap) }, { venue: v.id })} className="mt-3 w-full accent-[var(--g-blue)]" aria-label={tr("Yan's budget for this venue")} />
                    <p className="mt-1 text-[12.5px] text-g-muted">{tr("Spent this month: {n}", { n: compactMoney(v.ai) })}</p>
                  </div>
                </Group>
              </div>
            </div>
          )}

          {tab === "features" && (
            <div className="grid gap-2">
              <p className="mb-1 px-1 text-[13.5px] text-g-muted">{tr("By default a venue gets what its plan includes. Here you can switch a feature on or off for this venue only.")}</p>
              {Object.entries(features).map(([id, f]) => {
                const o: Override = c.features?.[id] ?? "plan";
                const byPlan = f.plans[plan] && f.stage !== "off" && !f.killed;
                return (
                  <div key={id} className="flex flex-wrap items-center gap-3 rounded-[22px] bg-g-fill p-3.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{tr(f.name)}</span>
                      <span className="block text-[12.5px] text-g-muted">
                        {tr("By plan: {s}", { s: byPlan ? tr("on") : tr("off") })}
                        {f.killed ? ` · ${tr("switched off everywhere")}` : ""}
                      </span>
                    </span>
                    <Seg
                      value={o}
                      onPick={(x) => {
                        set({ features: { ...c.features, [id]: x } });
                        audit("features", "{f} for this venue: {s}", { f: f.name, s: x === "plan" ? "by plan" : x }, { venue: v.id });
                        say(tr("{f}: {s}", { f: tr(f.name), s: x === "plan" ? tr("by plan") : x === "on" ? tr("on") : tr("off") }));
                      }}
                      options={[
                        { id: "plan", label: tr("By plan") },
                        { id: "on", label: tr("On"), tone: "chip-green" },
                        { id: "off", label: tr("Off"), tone: "chip-red" },
                      ]}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {tab === "access" && (
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
              <div className="grid gap-4">
                <Group title={tr("Support access")}>
                  {live ? (
                    <div className="rounded-[20px] bg-g-fill p-4">
                      <p className="text-[15px] font-semibold">{tr("Open until {t}", { t: live.until })}</p>
                      <p className="mt-0.5 text-[13px] text-g-muted">{live.reason}</p>
                      <div className="mt-3 flex gap-2">
                        <a href={go("hq")} className="blue-grad press flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[14px] font-semibold">
                          <LogIn size={16} /> {tr("Go in")}
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            accessStore.set(sessions.map((s) => (s.id === live.id ? { ...s, ended: true } : s)));
                            audit("access", "Support access ended", undefined, { venue: v.id, sensitive: true });
                            say(tr("Support access ended"));
                          }}
                          className="press h-11 flex-1 rounded-full bg-g-card text-[14px] font-semibold"
                        >
                          {tr("End now")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Row icon={LogIn} title={tr("Open the console as this venue")} sub={tr("With a reason, for a set time, the owner is told")} onClick={() => setAsk("access")} />
                  )}
                  {sessions
                    .filter((s) => s.venue === v.id && s.ended)
                    .map((s) => (
                      <Row key={s.id} icon={Eye} title={s.reason} sub={`@${s.by} · ${s.from}–${s.until}`} />
                    ))}
                </Group>
                <p className="px-1 text-[12.5px] leading-snug text-g-muted">{tr("Personal messages between staff are never visible, support access included (ADR-023).")}</p>
              </div>
              <Group title={tr("The venue's account")}>
                {real && <Row icon={KeyRound} title={tr("Invite the owner")} sub={tr("A one-time code for the owner's account")} onClick={() => setAsk("invite")} />}
                {deleted ? (
                  <Row icon={Power} title={tr("Restore the venue")} sub={real?.purgeAt ? tr("Deleted; restorable until {d}", { d: real.purgeAt.slice(0, 10) }) : tr("Deleted")} onClick={() => setAsk("restore")} />
                ) : paused ? (
                  <Row icon={Power} title={tr("Resume the venue")} sub={c.suspended ? tr("Paused {t} · {r}", { t: c.suspended.at, r: c.suspended.reason }) : tr("Paused by the platform")} onClick={() => setAsk("resume")} />
                ) : (
                  <Row icon={Ban} tone="red" title={tr("Pause the venue")} sub={tr("Staff and guests see that service is paused; data stays")} onClick={() => setAsk("suspend")} />
                )}
                {!deleted && <Row icon={Trash2} tone="red" title={tr("Delete the venue")} sub={tr("Restorable for 30 days; accounting is kept 10 years read-only (ADR-020)")} onClick={() => setAsk("close")} />}
                {real && <p className="px-3 pt-1 pb-2 text-[12.5px] text-g-muted">{tr("Live in the database · {m} people · {d} devices · {o} orders today", { m: String(real.members), d: String(real.devices), o: String(real.ordersToday) })}</p>}
              </Group>
            </div>
          )}

          {tab === "journal" && <AuditList rows={rows} empty={tr("Nothing was changed for this venue yet")} />}
        </div>
      </div>

      {ask === "plan" && (
        <Confirm
          title={tr("Move {v} to {p}?", { v: v.name, p: nextPlan })}
          text={tr("The new plan starts now; the price changes from the next invoice. The owner gets a message.")}
          action={tr("Change the plan")}
          onClose={() => setAsk(null)}
          onGo={() => {
            set({ plan: nextPlan });
            audit("money", "Plan {a} → {b}", { a: plan, b: nextPlan }, { venue: v.id, sensitive: true });
            say(tr("{v} is on {p} now", { v: v.name, p: nextPlan }));
            setAsk(null);
          }}
        />
      )}
      {ask === "access" && (
        <Confirm
          title={tr("Open {v} as support", { v: v.name })}
          text={tr("You see their console as the owner does. The owner gets a message with your reason and the end time.")}
          action={tr("Open access")}
          reason={tr("Why: e.g. help with the printer")}
          onClose={() => setAsk(null)}
          onGo={(why) => {
            const until = new Date(Date.now() + minutes * 6e4).toTimeString().slice(0, 5);
            accessStore.set([{ id: `a${Date.now()}`, venue: v.id, by: "founder", reason: why, from: nowHM(), until }, ...sessions]);
            audit("access", "Support access for {min} min · {reason}", { min: minutes, reason: why }, { venue: v.id, sensitive: true });
            say(tr("Access open until {t} · the owner is told", { t: until }));
            setAsk(null);
            setTab("access");
          }}
        >
          <div className="mt-3 flex gap-1.5">
            {[30, 60, 120].map((m) => (
              <button key={m} type="button" onClick={() => setMinutes(m)} className={pill(minutes === m)}>
                {m < 60 ? tr("{n} min", { n: m }) : tr("{n} h", { n: m / 60 })}
              </button>
            ))}
          </div>
        </Confirm>
      )}
      {ask === "suspend" && (
        <Confirm
          danger
          title={tr("Pause {v}?", { v: v.name })}
          text={tr("Staff and guests see that the service is paused. Nothing is deleted; you can resume any time.")}
          action={tr("Pause")}
          reason={tr("Reason: e.g. unpaid for 30 days")}
          onClose={() => setAsk(null)}
          onGo={(why) =>
            void realDo("pause", why, () => {
              set({ suspended: { reason: why, at: nowHM() } });
              audit("venues", "Venue paused · {reason}", { reason: why }, { venue: v.id, sensitive: true });
              say(tr("{v} is paused", { v: v.name }));
              setAsk(null);
            })
          }
        />
      )}
      {ask === "resume" && (
        <Confirm
          title={tr("Resume {v}?", { v: v.name })}
          text={tr("Everything works again at once.")}
          action={tr("Resume")}
          onClose={() => setAsk(null)}
          onGo={() =>
            void realDo("open", undefined, () => {
              set({ suspended: undefined });
              audit("venues", "Venue resumed", undefined, { venue: v.id, sensitive: true });
              say(tr("{v} works again", { v: v.name }));
              setAsk(null);
            })
          }
        />
      )}
      {ask === "close" && (
        <Confirm
          danger
          title={tr("Delete {v}?", { v: v.name })}
          text={tr("Staff lose access at once, guests see the menu is closed, devices stop. You can restore it for 30 days. After that a venue without payments is erased; one with payments stays read-only for accounting.")}
          action={busy ? tr("Deleting…") : tr("Delete the venue")}
          reason={tr("Reason")}
          typeToConfirm={v.name}
          onClose={() => setAsk(null)}
          onGo={(why) =>
            void realDo("delete", why, () => {
              set({ closed: true });
              audit("venues", "Account closed · {reason}", { reason: why }, { venue: v.id, sensitive: true });
              say(tr("{v} is deleted", { v: v.name }));
              setAsk(null);
            })
          }
        />
      )}
      {ask === "restore" && (
        <Confirm
          title={tr("Restore {v}?", { v: v.name })}
          text={tr("Everything comes back as it was: menu, team, devices, history.")}
          action={tr("Restore")}
          onClose={() => setAsk(null)}
          onGo={() =>
            void realDo("restore", undefined, () => {
              set({ closed: false });
              audit("venues", "Venue restored", undefined, { venue: v.id, sensitive: true });
              say(tr("{v} works again", { v: v.name }));
              setAsk(null);
            })
          }
        />
      )}
      {ask === "invite" && real && (
        <Confirm
          title={tr("Invitation for {v}", { v: v.name })}
          text={code ? tr("Give this code to the owner. It works once, for 14 days, at the console's sign-in: “I have an invitation code”.") : tr("A one-time code makes its holder the owner of {v}. Give it only to the owner.", { v: v.name })}
          action={code ? tr("Copy the code") : tr("Make the code")}
          onClose={() => (setAsk(null), setCode(null))}
          onGo={async () => {
            if (code) {
              void navigator.clipboard?.writeText(code);
              say(tr("Copied"));
              return;
            }
            const r = await inviteOwner(real.locationId);
            if (failed(r)) return say(tr(r.error));
            setCode(r);
          }}
        >
          {code && <p className="mt-4 rounded-[20px] bg-g-fill py-4 text-center font-mono text-[28px] font-bold tracking-[0.08em] select-all">{code}</p>}
        </Confirm>
      )}
      {ask === "reset" && (
        <Confirm
          title={tr("Send a new sign-in link?")}
          text={tr("{o} gets a link by SMS and email; old sessions on other phones end.", { o: v.owner })}
          action={tr("Send")}
          onClose={() => setAsk(null)}
          onGo={() => {
            audit("access", "New sign-in link sent to {o}", { o: v.owner }, { venue: v.id, sensitive: true });
            say(tr("Link sent to {o}", { o: v.owner }));
            setAsk(null);
          }}
        />
      )}
      {ask === "export" && (
        <Confirm
          title={tr("Export {v}'s data?", { v: v.name })}
          text={tr("A ZIP with the menu, bills, accounting and team is ready in a few minutes. The download link works 24 hours.")}
          action={tr("Export")}
          onClose={() => setAsk(null)}
          onGo={() => {
            audit("data", "Data export started", undefined, { venue: v.id, sensitive: true });
            say(tr("Export started · the link comes to your email"));
            setAsk(null);
          }}
        />
      )}
    </Sheet>
  );
}

/* ================================================================ Plans and prices */

export function PlansView({ say }: { say: Say }) {
  const tr = useTr();
  const plans = planStore.use();
  const promos = promoStore.use();
  const [country, setCountry] = useState("VN");
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [off, setOff] = useState(30);
  const [months, setMonths] = useState(3);
  const setSpec = (p: Plan, patch: Partial<(typeof plans)[Plan]>, what: string) => {
    planStore.set({ ...plans, [p]: { ...plans[p], ...patch } });
    audit("money", "{p}: {what}", { p, what }, { sensitive: true });
  };
  const num = (v: string) => Math.max(0, Number(v.replace(/\D/g, "")) || 0);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-g-muted">{tr("New prices apply to new venues at once and to current ones from their next invoice.")}</p>
        <Seg value={country} onPick={setCountry} options={Object.keys(CURRENCY).map((k) => ({ id: k, label: `${k} · ${CURRENCY[k]}` }))} />
      </div>
      <div className="grid gap-2 md:grid-cols-2 md:gap-3">
        {PLANS.map((p) => {
          const s = plans[p];
          // Price on top, then the four limits in one row of small fields.
          const mini = (label: string, value: number, key: "staff" | "venues" | "history" | "yan", unlimited: string) => (
            <label className="min-w-0">
              <span className="block truncate px-1 text-[11.5px] text-g-muted">{label}</span>
              <input
                key={`${key}${value}`}
                defaultValue={value ? (key === "yan" ? compactMoney(value).replace(/\s?₫/, "") : value) : ""}
                placeholder={unlimited}
                inputMode={key === "yan" ? "text" : "numeric"}
                onBlur={(e) => {
                  const raw = e.target.value.trim().toLowerCase();
                  const v = key === "yan" ? Math.round((parseFloat(raw) || 0) * (raw.endsWith("m") ? 1_000_000 : raw.endsWith("k") ? 1_000 : 1)) : num(raw);
                  if (v !== value) setSpec(p, { [key]: v }, `${label} ${v || unlimited}`);
                }}
                className="mt-0.5 h-9 w-full rounded-[12px] bg-g-card px-2 text-center text-[14px] font-semibold tabular-nums outline-none placeholder:text-g-faint"
              />
            </label>
          );
          return (
            <div key={p} className="rounded-[20px] bg-g-fill p-3">
              <label className="flex items-center gap-2 rounded-[14px] bg-g-card py-1.5 pr-3 pl-3">
                <span className="w-[72px] shrink-0 text-[15px] font-bold">{p}</span>
                <input
                  key={country}
                  defaultValue={s.price[country] ? s.price[country]!.toLocaleString("en") : "0"}
                  inputMode="numeric"
                  aria-label={`${p} · ${tr("price")}`}
                  onBlur={(e) => {
                    const v = num(e.target.value);
                    if (v === s.price[country]) return;
                    setSpec(p, { price: { ...s.price, [country]: v } }, `price ${country} ${v}`);
                    say(tr("{p}: new price in {c}", { p, c: country }));
                  }}
                  className="min-w-0 flex-1 bg-transparent text-right text-[20px] font-bold tabular-nums outline-none"
                />
                <span className="shrink-0 text-[12px] text-g-muted">{CURRENCY[country]}/{tr("mo")}</span>
              </label>
              <div className="mt-2 grid grid-cols-[1fr_1fr_1fr_1.25fr] gap-1.5">
                {mini(tr("Staff"), s.staff, "staff", "∞")}
                {mini(tr("Venues"), s.venues, "venues", "∞")}
                {mini(tr("History, mo"), s.history, "history", tr("all"))}
                {mini(tr("Yan, ₫"), s.yan, "yan", "0")}
              </div>
            </div>
          );
        })}
      </div>

      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="text-[20px] font-bold tracking-[-0.02em]">{tr("Promo codes")}</h3>
          <button type="button" onClick={() => setAdding((a) => !a)} className="press flex h-9 items-center gap-1.5 rounded-full px-2 text-[14px] font-semibold text-g-blue">
            <Plus size={16} /> {tr("New code")}
          </button>
        </div>
        {adding && (
          <div className="animate-fade mb-3 grid gap-2 rounded-[22px] bg-g-fill p-4 md:grid-cols-[1fr_auto_auto_auto] md:items-center">
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ""))} placeholder="SUMMER30" className="h-11 rounded-full bg-g-card px-4 text-[15px] font-semibold outline-none" />
            <Seg value={String(off)} onPick={(x) => setOff(Number(x))} options={[10, 30, 50, 100].map((n) => ({ id: String(n), label: `−${n}%` }))} />
            <Seg value={String(months)} onPick={(x) => setMonths(Number(x))} options={[1, 3, 6].map((n) => ({ id: String(n), label: tr("{n} mo", { n }) }))} />
            <button
              type="button"
              disabled={code.length < 3}
              onClick={() => {
                promoStore.set([{ code, off, months, uses: 0, limit: 50, active: true }, ...promos]);
                audit("money", "Promo code {c} created · −{p}% for {m} months", { c: code, p: off, m: months }, { sensitive: true });
                say(tr("Code {c} works now", { c: code }));
                setCode("");
                setAdding(false);
              }}
              className="blue-grad press h-11 rounded-full px-5 text-[14px] font-semibold disabled:opacity-40"
            >
              {tr("Create")}
            </button>
          </div>
        )}
        <div className="grid gap-2 md:grid-cols-2">
          {promos.map((pr) => (
            <div key={pr.code} className="flex items-center gap-3 rounded-[22px] bg-g-fill p-3.5">
              <span className={`rounded-full px-3 py-1.5 text-[13px] font-bold tracking-wide ${pr.active ? "chip-blue" : "bg-g-card text-g-muted"}`}>{pr.code}</span>
              <span className="min-w-0 flex-1 text-[13.5px] text-g-muted">
                −{pr.off}% · {tr("{n} mo", { n: pr.months })} · {tr("used {a} of {b}", { a: pr.uses, b: pr.limit })}
              </span>
              <Switch
                on={pr.active}
                label={pr.code}
                onChange={(on) => {
                  promoStore.set(promos.map((x) => (x.code === pr.code ? { ...x, active: on } : x)));
                  audit("money", "Promo code {c}: {s}", { c: pr.code, s: on ? "on" : "off" }, { sensitive: true });
                }}
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ================================================================ Features */

export function FeaturesView({ say }: { say: Say }) {
  const tr = useTr();
  const all = featureStore.use();
  const venues = venueControlStore.use();
  const [kill, setKill] = useState<string | null>(null);
  const put = (id: string, f: (typeof all)[string]) => featureStore.set({ ...all, [id]: f });
  return (
    <div className="grid gap-3">
      <p className="px-1 text-[13px] leading-snug text-g-muted">{tr("Stage: Off — nobody has it; Beta — marked «Beta» for the plans below; On — for the plans below. Single venues can be switched in the venue's page.")}</p>
      <div className="grid gap-2 md:grid-cols-2 md:gap-3">
      {Object.entries(all).map(([id, f]) => {
        const custom = Object.values(venues).filter((c) => c.features?.[id] && c.features[id] !== "plan").length;
        return (
          <div key={id} className={`rounded-[20px] p-3 ${f.killed ? "bg-g-tint-orange" : "bg-g-fill"}`}>
            {/* Name and state on one line, the emergency switch as a small round button. */}
            <div className="flex items-center gap-2 pl-1">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15.5px] leading-tight font-bold">{tr(f.name)}</span>
                <span className="mt-0.5 block truncate text-[12px] text-g-muted">
                  {f.killed ? tr("Switched off everywhere right now") : custom ? tr("{n} venues with their own setting", { n: custom }) : tr("Follows the plans")}
                </span>
              </span>
              {f.killed ? (
                <button
                  type="button"
                  onClick={() => (put(id, { ...f, killed: false }), audit("features", "{f}: switched back on", { f: f.name }), say(tr("{f} is back", { f: tr(f.name) })))}
                  className="blue-grad press flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold"
                >
                  <Power size={13} /> {tr("Turn back on")}
                </button>
              ) : (
                <button type="button" aria-label={tr("Off everywhere")} title={tr("Off everywhere")} onClick={() => setKill(id)} className="press grid size-8 shrink-0 place-items-center rounded-full chip-red">
                  <Power size={14} strokeWidth={2.4} />
                </button>
              )}
            </div>
            {/* Stage: three equal parts of one bar. */}
            <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-full bg-g-card p-1">
              {(
                [
                  ["off", tr("Off"), "bg-g-fill-2 text-g-ink"],
                  ["beta", tr("Beta"), "chip-blue"],
                  ["on", tr("On"), "chip-green"],
                ] as const
              ).map(([st, label, tone]) => (
                <button
                  key={st}
                  type="button"
                  aria-pressed={f.stage === st}
                  onClick={() => {
                    haptic("tick");
                    put(id, { ...f, stage: st });
                    audit("features", "{f}: stage {s}", { f: f.name, s: st });
                    say(tr("{f}: {s}", { f: tr(f.name), s: st }));
                  }}
                  className={`press h-8 rounded-full text-[13px] font-semibold ${f.stage === st ? tone : "text-g-muted"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {/* Plans: four chips in one row, blue when the plan has it. */}
            <div className="mt-1.5 grid grid-cols-4 gap-1">
              {PLANS.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={f.plans[p]}
                  aria-label={`${tr(f.name)} · ${p}`}
                  onClick={() => {
                    haptic("tick");
                    const on = !f.plans[p];
                    put(id, { ...f, plans: { ...f.plans, [p]: on } });
                    audit("features", "{f} in {p}: {s}", { f: f.name, p, s: on ? "on" : "off" });
                    say(tr("{f}: {p} updated for every venue on it", { f: tr(f.name), p }));
                  }}
                  className={`press flex h-8 min-w-0 items-center justify-center gap-1 rounded-full px-1 text-[12.5px] font-semibold ${f.plans[p] ? "chip-blue" : "bg-g-card text-g-faint line-through decoration-1"}`}
                >
                  {f.plans[p] && <Check size={12} strokeWidth={3} className="shrink-0" />}
                  <span className="truncate">{p}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      </div>
      {kill && (
        <Confirm
          danger
          title={tr("Switch {f} off everywhere?", { f: tr(all[kill]!.name) })}
          text={tr("For every venue and plan, right now. Use it when something is broken; switch it back on with one tap.")}
          action={tr("Off everywhere")}
          reason={tr("What is wrong")}
          onClose={() => setKill(null)}
          onGo={(why) => {
            put(kill, { ...all[kill]!, killed: true });
            audit("features", "{f}: off everywhere · {reason}", { f: all[kill]!.name, reason: why }, { sensitive: true });
            say(tr("{f} is off everywhere", { f: tr(all[kill]!.name) }));
            setKill(null);
          }}
        />
      )}
    </div>
  );
}

/* ================================================================ Yan */

export function YanView({ say }: { say: Say }) {
  const tr = useTr();
  const y = yanStore.use();
  const plans = planStore.use();
  const ctl = venueControlStore.use();
  const [off, setOff] = useState(false);
  const put = (patch: Partial<typeof y>, what: string, vars?: Record<string, string | number>) => {
    yanStore.set({ ...y, ...patch });
    audit("yan", what, vars);
  };
  const mrr = VENUES.reduce((n, v) => n + v.mrr, 0);
  const spent = VENUES.reduce((n, v) => n + v.ai, 0);
  return (
    <div className="grid gap-5">
      <div className={`flex flex-col gap-3 rounded-[20px] p-3.5 sm:flex-row sm:items-center ${y.on ? "bg-g-fill" : "bg-g-tint-orange"}`}>
        <span className="min-w-0 flex-1 pl-0.5">
          <span className="block text-[16px] leading-tight font-bold">{y.on ? tr("Yan works for every venue") : tr("Yan is paused everywhere")}</span>
          <span className="mt-0.5 block text-[13px] text-g-muted">{tr("This month {a} · {p}% of MRR · alert at {x}%", { a: compactMoney(spent), p: Math.round((spent / mrr) * 100), x: y.alert })}</span>
        </span>
        <button type="button" onClick={() => (y.on ? setOff(true) : (put({ on: true }, "Yan switched back on"), say(tr("Yan is back"))))} className={`press flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold ${y.on ? "chip-red" : "blue-grad"}`}>
          <Power size={15} /> {y.on ? tr("Pause everywhere") : tr("Turn back on")}
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div className="grid gap-4">
          <Group title={tr("Models")}>
            <div className="grid gap-3 rounded-[20px] bg-g-fill p-4">
              <div>
                <p className="mb-1.5 text-[13.5px] text-g-muted">{tr("Everyday answers (fast, cheap)")}</p>
                <Seg value={y.fast} onPick={(m) => (put({ fast: m }, "Fast model: {m}", { m }), say(tr("Fast model: {m}", { m })))} options={YAN_MODELS.map((m) => ({ id: m, label: m }))} />
              </div>
              <div>
                <p className="mb-1.5 text-[13.5px] text-g-muted">{tr("Reports and analysis (strong)")}</p>
                <Seg value={y.strong} onPick={(m) => (put({ strong: m }, "Strong model: {m}", { m }), say(tr("Strong model: {m}", { m })))} options={YAN_MODELS.map((m) => ({ id: m, label: m }))} />
              </div>
              <div>
                <p className="mb-1.5 text-[13.5px] text-g-muted">{tr("Who decides")}</p>
                <Seg
                  value={y.route}
                  onPick={(r) => put({ route: r }, "Routing: {r}", { r })}
                  options={[
                    { id: "auto", label: tr("Yan picks by the question") },
                    { id: "fast", label: tr("Always fast") },
                    { id: "strong", label: tr("Always strong") },
                  ]}
                />
              </div>
            </div>
          </Group>
          <Group title={tr("Budget per venue by plan")}>
            {PLANS.map((p) => (
              <Row key={p} title={p} sub={tr("{n} a month · change in Plans and prices", { n: compactMoney(plans[p].yan) })} />
            ))}
          </Group>
        </div>
        <div className="grid gap-4">
          <Group title={tr("How Yan speaks")}>
            <textarea defaultValue={y.tone} onBlur={(e) => e.target.value !== y.tone && (put({ tone: e.target.value }, "Tone of voice updated"), say(tr("Saved · Yan uses it from the next answer")))} rows={3} className="w-full resize-none rounded-[20px] bg-g-fill px-4 py-3 text-[15px] leading-snug outline-none" />
          </Group>
          <Group title={tr("What Yan must never do")}>
            <textarea defaultValue={y.rules} onBlur={(e) => e.target.value !== y.rules && (put({ rules: e.target.value }, "Rules updated"), say(tr("Saved · Yan uses it from the next answer")))} rows={5} className="w-full resize-none rounded-[20px] bg-g-fill px-4 py-3 text-[15px] leading-snug outline-none" />
          </Group>
        </div>
      </div>

      <section>
        <h3 className="mb-2 px-1 text-[20px] font-bold tracking-[-0.02em]">{tr("Spend by venue")}</h3>
        <div className="grid gap-2 md:grid-cols-2">
          {VENUES.map((v) => {
            const cap = ctl[v.id]?.yanCap ?? plans[ctl[v.id]?.plan ?? v.plan].yan;
            const pct = Math.min(100, Math.round((v.ai / Math.max(1, cap)) * 100));
            return (
              <div key={v.id} className="rounded-[22px] bg-g-fill p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-[15px] font-bold">{v.name}</span>
                  <span className="shrink-0 text-[14px] font-semibold tabular-nums">
                    {compactMoney(v.ai)} <span className="text-g-muted">/ {compactMoney(cap)}</span>
                  </span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-g-card">
                  <span className={`block h-full rounded-full ${pct > 80 ? "bg-g-orange" : "bg-g-blue"}`} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-2 text-[12.5px] text-g-muted">{tr("{n} requests · {pct}% of the limit", { n: Math.round(v.ai / 220), pct })}</p>
              </div>
            );
          })}
        </div>
      </section>

      {off && (
        <Confirm
          danger
          title={tr("Pause Yan everywhere?")}
          text={tr("Guests and staff see «Yan is resting». Menus, orders and everything else keep working.")}
          action={tr("Pause everywhere")}
          reason={tr("What is wrong")}
          onClose={() => setOff(false)}
          onGo={(why) => {
            put({ on: false }, "Yan paused everywhere · {reason}", { reason: why });
            say(tr("Yan is paused everywhere"));
            setOff(false);
          }}
        />
      )}
    </div>
  );
}

/* ================================================================ Platform settings */

export function SettingsView({ say }: { say: Say }) {
  const tr = useTr();
  const s = settingsStore.use();
  const [maint, setMaint] = useState(false);
  const put = (patch: Partial<typeof s>, what: string, vars?: Record<string, string | number>, sensitive = false) => {
    settingsStore.set({ ...s, ...patch });
    audit("settings", what, vars, { sensitive });
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <div className="grid gap-4">
        <Group title={tr("The platform")}>
          <Row icon={Wrench} title={tr("Maintenance mode")} sub={s.maintenance ? tr("On: every app shows the message below") : tr("Off")} right={<Switch on={s.maintenance} label={tr("Maintenance mode")} onChange={(on) => (on ? setMaint(true) : (put({ maintenance: false }, "Maintenance mode off", undefined, true), say(tr("Maintenance mode off"))))} />} />
          <textarea defaultValue={s.maintenanceText} onBlur={(e) => e.target.value !== s.maintenanceText && put({ maintenanceText: e.target.value }, "Maintenance message updated")} rows={2} className="w-full resize-none rounded-[20px] bg-g-fill px-4 py-3 text-[14px] leading-snug outline-none" />
          <Row icon={UserPlus} title={tr("New venues can sign up")} sub={s.signups ? tr("Open") : tr("Closed: only by invitation")} right={<Switch on={s.signups} label={tr("New venues can sign up")} onChange={(on) => (put({ signups: on }, "Sign-ups: {s}", { s: on ? "open" : "closed" }), say(on ? tr("Sign-ups open") : tr("Sign-ups closed")))} />} />
        </Group>
        <Group title={tr("Trial for new venues")}>
          <div className="px-1">
            <Seg value={String(s.trialDays)} onPick={(d) => (put({ trialDays: Number(d) }, "Trial: {n} days", { n: d }), say(tr("Trial: {n} days", { n: d })))} options={[7, 14, 30].map((n) => ({ id: String(n), label: tr("{n} days", { n }) }))} />
          </div>
        </Group>
      </div>
      <div className="grid gap-4">
        <Group title={tr("Apps")}>
          <label className="flex items-center justify-between gap-3 rounded-[20px] bg-g-fill px-4 py-3">
            <span>
              <span className="block text-[15px] font-semibold">{tr("Lowest app version allowed")}</span>
              <span className="block text-[12.5px] text-g-muted">{tr("Older apps ask to update")}</span>
            </span>
            <input defaultValue={s.minVersion} onBlur={(e) => e.target.value !== s.minVersion && (put({ minVersion: e.target.value }, "Lowest app version: {v}", { v: e.target.value }), say(tr("Saved")))} className="w-24 rounded-full bg-g-card px-3 py-2 text-center font-semibold tabular-nums outline-none" />
          </label>
        </Group>
        <Group title={tr("Support")}>
          <label className="flex items-center justify-between gap-3 rounded-[20px] bg-g-fill px-4 py-3">
            <span className="text-[15px] font-semibold">{tr("Support hours")}</span>
            <input defaultValue={s.supportHours} onBlur={(e) => e.target.value !== s.supportHours && put({ supportHours: e.target.value }, "Support hours: {v}", { v: e.target.value })} className="w-48 rounded-full bg-g-card px-3 py-2 text-center text-[14px] font-semibold outline-none" />
          </label>
          <div className="rounded-[20px] bg-g-fill px-4 py-3">
            <p className="text-[15px] font-semibold">{tr("Longest support access")}</p>
            <div className="mt-2">
              <Seg value={String(s.supportAccessMax)} onPick={(m) => put({ supportAccessMax: Number(m) }, "Longest support access: {n} min", { n: m }, true)} options={[60, 120, 480].map((n) => ({ id: String(n), label: tr("{n} h", { n: n / 60 }) }))} />
            </div>
          </div>
        </Group>
      </div>
      {maint && (
        <Confirm
          danger
          title={tr("Turn on maintenance mode?")}
          text={tr("Every app shows the message. Waiters keep taking orders offline; they sync when you switch it off.")}
          action={tr("Turn on")}
          reason={tr("What is being done")}
          onClose={() => setMaint(false)}
          onGo={(why) => {
            put({ maintenance: true }, "Maintenance mode on · {reason}", { reason: why }, true);
            say(tr("Maintenance mode on"));
            setMaint(false);
          }}
        />
      )}
    </div>
  );
}

/* ================================================================ Announcements */

export function AnnounceView({ say }: { say: Say }) {
  const tr = useTr();
  const list = announceStore.use();
  const [text, setText] = useState("");
  const [aud, setAud] = useState<Audience[]>(["owners"]);
  const [countries, setCountries] = useState<string[]>(["VN"]);
  const [level, setLevel] = useState<"info" | "warning">("info");
  const AUD: { id: Audience; label: string }[] = [
    { id: "owners", label: tr("Owners and admins") },
    { id: "staff", label: tr("Staff") },
    { id: "guests", label: tr("Guests") },
  ];
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  return (
    <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr] lg:items-start">
      <div className="grid gap-3 rounded-[24px] bg-g-fill p-4">
        <p className="text-[16px] font-bold">{tr("New announcement")}</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={tr("What everyone should know")} className="w-full resize-none rounded-[18px] bg-g-card px-4 py-3 text-[15px] leading-snug outline-none placeholder:text-g-faint" />
        <div className="flex flex-wrap gap-1.5">
          {AUD.map((a) => (
            <button key={a.id} type="button" onClick={() => setAud((x) => toggle(x, a.id))} className={pill(aud.includes(a.id))}>
              {a.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.keys(CURRENCY).map((k) => (
            <button key={k} type="button" onClick={() => setCountries((x) => toggle(x, k))} className={pill(countries.includes(k))}>
              {k}
            </button>
          ))}
          <span className="mx-1 w-px self-stretch bg-g-line" />
          <Seg value={level} onPick={setLevel} options={[{ id: "info", label: tr("News") }, { id: "warning", label: tr("Warning"), tone: "chip-orange" }]} />
        </div>
        <button
          type="button"
          disabled={!text.trim() || !aud.length || !countries.length}
          onClick={() => {
            announceStore.set([{ id: `n${Date.now()}`, text: text.trim(), audience: aud, countries, level, at: `today ${nowHM()}`, live: true }, ...list]);
            audit("settings", "Announcement sent · {who}", { who: aud.join(", ") });
            say(tr("Sent · shows at the top of their apps"));
            setText("");
          }}
          className="blue-grad press flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-semibold disabled:opacity-40"
        >
          <Megaphone size={17} /> {tr("Send")}
        </button>
      </div>
      <div className="grid gap-2">
        {list.map((n) => (
          <div key={n.id} className="flex items-start gap-3 rounded-[22px] bg-g-fill p-3.5">
            <span className={`grid size-10 shrink-0 place-items-center rounded-full ${n.level === "warning" ? "chip-orange" : "chip-blue"}`}>
              <Megaphone size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] leading-snug font-medium">{tr(n.text)}</span>
              <span className="mt-0.5 block text-[12.5px] text-g-muted">
                {n.audience.map((a) => AUD.find((x) => x.id === a)?.label).join(", ")} · {n.countries.join(", ")} · {tr(n.at)}
              </span>
            </span>
            {n.live ? (
              <button
                type="button"
                onClick={() => {
                  announceStore.set(list.map((x) => (x.id === n.id ? { ...x, live: false } : x)));
                  audit("settings", "Announcement taken down");
                  say(tr("Taken down"));
                }}
                className="press h-9 shrink-0 rounded-full bg-g-card px-3.5 text-[13px] font-semibold"
              >
                {tr("Take down")}
              </button>
            ) : (
              <span className="shrink-0 pt-2 text-[12.5px] text-g-faint">{tr("Ended")}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ================================================================ Platform team */

const ROLE_NAME: Record<TeamRole, string> = { founder: "Founder", support: "Support", finance: "Finance", engineer: "Engineer" };
const CAN_NAME: Record<string, string> = {
  venues: "Venues",
  money: "Money and plans",
  access: "Support access",
  features: "Features",
  yan: "Yan",
  settings: "Platform settings",
  team: "Team and rights",
  data: "Data requests",
  journal: "Journal",
};

export function TeamView({ say }: { say: Say }) {
  const tr = useTr();
  const team = teamStore.use();
  const [name, setName] = useState("");
  const [role, setRole] = useState<TeamRole>("support");
  const [roleView, setRoleView] = useState<TeamRole>("support");
  return (
    <div className="grid gap-5">
      <div className="grid gap-2 md:grid-cols-2">
        {team.map((m) => (
          <div key={m.id} className="flex items-center gap-3 rounded-[22px] bg-g-fill p-3.5">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-g-ink text-[16px] font-bold text-[var(--g-bg)]">{m.name[0]}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">
                {m.name} <span className="font-medium text-g-blue">@{m.handle}</span>
              </span>
              <span className="block text-[12.5px] text-g-muted">
                {tr(ROLE_NAME[m.role])} · {m.twofa ? tr("two-step sign-in on") : tr("no two-step sign-in")} · {tr(m.last)}
              </span>
            </span>
            {m.role !== "founder" && (
              <button
                type="button"
                onClick={() => {
                  teamStore.set(team.filter((x) => x.id !== m.id));
                  audit("team", "Removed {h} from the platform team", { h: `@${m.handle}` }, { sensitive: true });
                  say(tr("@{h} has no access now", { h: m.handle }));
                }}
                className="press h-9 shrink-0 rounded-full chip-red px-3.5 text-[13px] font-semibold"
              >
                {tr("Remove")}
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="grid gap-2 rounded-[24px] bg-g-fill p-4 md:grid-cols-[1fr_auto_auto] md:items-center">
        <input value={name} onChange={(e) => setName(e.target.value.replace(/\s/g, "").toLowerCase())} placeholder={tr("@ID of the new member")} className="h-11 rounded-full bg-g-card px-4 text-[15px] outline-none placeholder:text-g-faint" />
        <Seg value={role} onPick={setRole} options={(["support", "finance", "engineer"] as TeamRole[]).map((r) => ({ id: r, label: tr(ROLE_NAME[r]) }))} />
        <button
          type="button"
          disabled={name.length < 2}
          onClick={() => {
            const h = name.replace(/^@/, "");
            teamStore.set([...team, { id: `t${Date.now()}`, name: h, handle: h, role, twofa: false, last: "invited" }]);
            audit("team", "Invited {h} as {r}", { h: `@${h}`, r: ROLE_NAME[role] }, { sensitive: true });
            say(tr("Invitation sent to @{h}", { h }));
            setName("");
          }}
          className="blue-grad press flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[14px] font-semibold disabled:opacity-40"
        >
          <UserPlus size={16} /> {tr("Invite")}
        </button>
      </div>
      <section>
        <h3 className="mb-2 px-1 text-[20px] font-bold tracking-[-0.02em]">{tr("What each role can do")}</h3>
        {/* Phones: pick a role, see what it may do. Computers: the full grid. */}
        <div className="md:hidden">
          <Seg value={roleView} onPick={setRoleView} options={(Object.keys(ROLE_CAN) as TeamRole[]).map((r) => ({ id: r, label: tr(ROLE_NAME[r]) }))} />
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {Object.keys(CAN_NAME).map((k) => {
              const yes = ROLE_CAN[roleView].includes(k);
              return (
                <span key={k} className={`flex h-10 min-w-0 items-center gap-2 rounded-[14px] px-3 text-[13.5px] font-semibold ${yes ? "bg-g-fill" : "bg-g-fill/50 text-g-faint"}`}>
                  {yes ? <Check size={15} strokeWidth={3} className="shrink-0 text-g-green" /> : <span className="w-[15px] shrink-0 text-center">—</span>}
                  <span className="truncate">{tr(CAN_NAME[k]!)}</span>
                </span>
              );
            })}
          </div>
        </div>
        <div className="no-scrollbar -mx-5 hidden overflow-x-auto px-5 md:block">
          <div className="grid min-w-[620px] gap-1.5" style={{ gridTemplateColumns: "minmax(180px,1fr) repeat(4, 100px)" }}>
            <span />
            {(Object.keys(ROLE_CAN) as TeamRole[]).map((r) => (
              <span key={r} className="py-1 text-center text-[13px] font-semibold text-g-muted">
                {tr(ROLE_NAME[r])}
              </span>
            ))}
            {Object.keys(CAN_NAME).map((k) => (
              <div key={k} className="contents">
                <span className="flex items-center rounded-l-[16px] bg-g-fill px-4 py-2.5 text-[14px] font-semibold">{tr(CAN_NAME[k]!)}</span>
                {(Object.keys(ROLE_CAN) as TeamRole[]).map((r, i) => (
                  <span key={r} className={`grid place-items-center bg-g-fill ${i === 3 ? "rounded-r-[16px]" : ""}`}>
                    {ROLE_CAN[r].includes(k) ? <Check size={16} strokeWidth={3} className="text-g-green" /> : <span className="text-g-faint">—</span>}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
        <p className="mt-2 px-1 text-[12.5px] text-g-muted">{tr("Everyone on the team signs in with two steps. Every action goes to the journal under their @ID.")}</p>
      </section>
    </div>
  );
}

/* ================================================================ Data and privacy */

export function DataView({ say }: { say: Say }) {
  const tr = useTr();
  const reqs = dataReqStore.use();
  const ROWS: [string, string, string, string][] = [
    ["Bills, payments, refunds, e-invoices, shift reports, payroll", "10 years, never edited", "The venue owner", "Totals only; details through support access"],
    ["Our subscriptions and invoices to venues", "10 years", "You and finance", "Everything"],
    ["Stock, schedules, checklists with values, quests, XP", "3 years in detail, then daily totals", "The venue", "Totals; details through support access"],
    ["Action journal of a venue", "3 years", "The venue owner", "Through support access"],
    ["Platform journal (what the team did)", "For good", "You", "Everything; nobody can edit it"],
    ["Shift chat", "3 years", "The venue", "Through support access"],
    ["Personal messages between staff", "While both keep them", "Only the two people", "Never: end-to-end encrypted"],
    ["Conversations with Yan", "12 months", "The person who asked", "Only cost and count"],
    ["Guest data (phone, name, orders)", "While the guest agrees; 24 months idle → anonymised", "The venue", "Through support access; deletion on request"],
    ["Technical error logs", "30 days", "Engineers", "Everything (no personal data)"],
  ];
  const KIND: Record<string, string> = { export: "Export of data", "delete-guest": "Delete a guest's data", close: "Close the account" };
  return (
    <div className="grid gap-5">
      <div className="rounded-[24px] bg-g-fill p-4">
        <p className="flex items-center gap-2 text-[16px] font-bold">
          <ShieldCheck size={18} className="text-g-blue" /> {tr("The rule")}
        </p>
        <p className="mt-1.5 text-[14px] leading-snug text-g-ink-2">{tr("You control the platform fully. A venue's own data (bills, guests, chats) stays in the database and is opened only through support access: with a reason, for a limited time, the owner is told and it is in the journal. This is what owners trust, and what the law asks.")}</p>
      </div>
      {/* Phones: one card per kind of data, three short facts under its name. */}
      <div className="grid gap-1.5 md:hidden">
        {ROWS.map(([what, long, who, you]) => (
          <div key={what} className="rounded-[16px] bg-g-fill px-3.5 py-3">
            <p className="text-[14.5px] leading-snug font-semibold">{tr(what)}</p>
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px] leading-snug">
              <dt className="text-g-muted">{tr("How long")}</dt>
              <dd>{tr(long)}</dd>
              <dt className="text-g-muted">{tr("Who sees it")}</dt>
              <dd>{tr(who)}</dd>
              <dt className="text-g-muted">{tr("You")}</dt>
              <dd>{tr(you)}</dd>
            </dl>
          </div>
        ))}
      </div>
      <div className="no-scrollbar -mx-5 hidden overflow-x-auto px-5 md:block">
        <table className="w-full min-w-[760px] border-separate border-spacing-y-1.5 text-[14px]">
          <thead>
            <tr className="text-left text-[12px] font-semibold tracking-[0.06em] text-g-muted uppercase">
              <th className="px-4">{tr("What")}</th>
              <th className="px-4">{tr("How long")}</th>
              <th className="px-4">{tr("Who sees it")}</th>
              <th className="px-4">{tr("You")}</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([what, long, who, you]) => (
              <tr key={what} className="bg-g-fill">
                <td className="rounded-l-[16px] px-4 py-3 font-semibold">{tr(what)}</td>
                <td className="px-4 py-3 text-g-ink-2">{tr(long)}</td>
                <td className="px-4 py-3 text-g-ink-2">{tr(who)}</td>
                <td className="rounded-r-[16px] px-4 py-3 text-g-ink-2">{tr(you)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-1 text-[12.5px] text-g-muted">{tr("Backups: the database can be restored to any moment of the last 30 days.")}</p>
      <section>
        <h3 className="mb-2 px-1 text-[20px] font-bold tracking-[-0.02em]">{tr("Data requests")}</h3>
        <div className="grid gap-2 md:grid-cols-2">
          {reqs.map((r) => (
            <div key={r.id} className="flex items-center gap-3 rounded-[22px] bg-g-fill p-3.5">
              <span className={`grid size-10 shrink-0 place-items-center rounded-full ${r.done ? "chip-green" : "chip-orange"}`}>{r.done ? <Check size={17} strokeWidth={2.8} /> : <Lock size={16} />}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{tr(KIND[r.kind]!)}</span>
                <span className="block truncate text-[12.5px] text-g-muted">
                  {VENUES.find((v) => v.id === r.venue)?.name} · {r.who} · {tr(r.at)}
                </span>
              </span>
              {!r.done && (
                <button
                  type="button"
                  onClick={() => {
                    dataReqStore.set(reqs.map((x) => (x.id === r.id ? { ...x, done: true } : x)));
                    audit("data", "Data request done: {k}", { k: KIND[r.kind]! }, { venue: r.venue, sensitive: true });
                    say(tr("Done · the person is told"));
                  }}
                  className="press h-9 shrink-0 rounded-full bg-g-ink px-3.5 text-[13px] font-semibold text-white [[data-scheme=dark]_&]:bg-white [[data-scheme=dark]_&]:text-[#0b0b0f]"
                >
                  {tr("Do it")}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ================================================================ Platform journal */

const AREA_NAME: Record<AuditArea | "all" | "sensitive", string> = {
  all: "All",
  sensitive: "Money and access",
  venues: "Venues",
  money: "Money",
  access: "Support access",
  features: "Features",
  yan: "Yan",
  settings: "Settings",
  team: "Team",
  data: "Data",
  support: "Support",
};

function AuditList({ rows, empty }: { rows: ReturnType<typeof auditStore.get>; empty: string }) {
  const tr = useTr();
  if (!rows.length) return <p className="rounded-[20px] bg-g-fill p-4 text-[14px] text-g-muted">{empty}</p>;
  const days = [...new Set(rows.map((r) => r.day))];
  return (
    <div className="grid gap-4">
      {days.map((d) => (
        <div key={d}>
          <p className="mb-1.5 px-1 text-[12px] font-semibold tracking-[0.06em] text-g-muted uppercase">{tr(d === "today" ? "Today" : d === "yesterday" ? "Yesterday" : d)}</p>
          <div className="grid gap-1.5">
            {rows
              .filter((r) => r.day === d)
              .map((r) => (
                <div key={r.id} className="flex items-center gap-3 rounded-[20px] bg-g-fill px-4 py-3">
                  <span className="w-12 shrink-0 text-[13px] font-semibold text-g-muted tabular-nums">{r.at}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] leading-snug">
                      {tr(r.text, r.vars && Object.fromEntries(Object.entries(r.vars).map(([k, v]) => [k, typeof v === "string" ? tr(v) : v])))}
                    </span>
                    <span className="block truncate text-[12.5px] text-g-muted">
                      <span className="text-g-blue">@{r.who}</span>
                      {r.venue ? ` · ${VENUES.find((v) => v.id === r.venue)?.name ?? r.venue}` : ""} · {tr(AREA_NAME[r.area])}
                    </span>
                  </span>
                  {r.sensitive && <Lock size={14} className="shrink-0 text-g-orange" />}
                </div>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function AuditView() {
  const tr = useTr();
  // Live: the founder's own changes plus everything the database journaled (ADR-035).
  const mine = auditStore.use();
  const db = platformLive.use();
  const rows = useMemo(() => [...mine, ...dbJournal(db)], [mine, db]);
  const [area, setArea] = useState<AuditArea | "all" | "sensitive">("all");
  const [q, setQ] = useState("");
  const shown = rows.filter(
    (r) =>
      (area === "all" || (area === "sensitive" ? r.sensitive : r.area === area)) &&
      (!q || `${r.text} ${Object.values(r.vars ?? {}).join(" ")} ${r.venue ?? ""} ${r.who}`.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <div className="grid gap-4">
      <p className="px-1 text-[13.5px] text-g-muted">{tr("Everything you and the platform team change. Nobody can edit or delete it. Each venue's own journal is in its page → Journal, and in their console.")}</p>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search: venue, @ID, plan, code")} className="h-12 w-full rounded-full bg-g-fill px-4 text-[15px] outline-none placeholder:text-g-faint" />
      <div className="no-scrollbar -mx-5 flex gap-1.5 overflow-x-auto px-5">
        {(Object.keys(AREA_NAME) as (keyof typeof AREA_NAME)[]).map((a) => (
          <button key={a} type="button" onClick={() => (haptic("tick"), setArea(a))} className={pill(area === a)}>
            {tr(AREA_NAME[a])}
          </button>
        ))}
      </div>
      <AuditList rows={shown} empty={tr("Nothing found")} />
    </div>
  );
}

/* ================================================================ Command strip */

/** The big switches on the overview: what you reach for when something happens. */
export function CommandStrip({ say, onGo }: { say: Say; onGo: (s: string) => void }) {
  const tr = useTr();
  const s = settingsStore.use();
  const y = yanStore.use();
  const sessions = accessStore.use().filter((a) => !a.ended);
  const items: { icon: typeof Wrench; label: string; sub: string; tone: string; onClick: () => void }[] = [
    { icon: Wrench, label: tr("Maintenance"), sub: s.maintenance ? tr("On") : tr("Off"), tone: s.maintenance ? "chip-orange" : "chip-blue", onClick: () => onGo("settings") },
    { icon: Megaphone, label: tr("Announce"), sub: tr("to owners, staff, guests"), tone: "chip-blue", onClick: () => onGo("announce") },
    { icon: Power, label: tr("Yan"), sub: y.on ? tr("Works everywhere") : tr("Paused"), tone: y.on ? "chip-green" : "chip-orange", onClick: () => onGo("ai") },
    { icon: Eye, label: tr("Support access"), sub: sessions.length ? tr("{n} open now", { n: sessions.length }) : tr("None open"), tone: sessions.length ? "chip-orange" : "chip-green", onClick: () => (sessions.length ? onGo("journal") : say(tr("No open support access"))) },
    { icon: LifeBuoy, label: tr("Support"), sub: LIVE ? tr("No questions") : tr("2 open questions"), tone: "chip-blue", onClick: () => onGo("support") },
  ];
  return (
    <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:grid md:grid-cols-5 md:px-0">
      {items.map((it) => (
        <button key={it.label} type="button" onClick={() => (haptic("light"), it.onClick())} className="press flex w-[150px] shrink-0 flex-col items-start gap-2 rounded-[22px] bg-g-fill p-3.5 text-left md:w-auto">
          <span className={`grid size-10 place-items-center rounded-full ${it.tone}`}>
            <it.icon size={18} />
          </span>
          <span className="text-[15px] font-bold">{it.label}</span>
          <span className="-mt-1.5 text-[12.5px] text-g-muted">{it.sub}</span>
        </button>
      ))}
    </div>
  );
}

/** Hero card for sections that are mostly settings: picture, name, one line. */
export function SectionArt({ children }: { children: ReactNode }) {
  return (
    <ArtScene name="router" layout="row" focal={44} className="rounded-[24px] p-4">
      {children}
    </ArtScene>
  );
}
