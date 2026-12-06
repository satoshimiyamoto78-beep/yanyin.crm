"use client";

import { Sym } from "@/components/system/MoneyInput";

import { Banknote, CalendarDays, Moon, Repeat, Send, Stethoscope, Sun } from "lucide-react";
import { useState } from "react";
import type { Person } from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { CUR, dayDate, rnd } from "@/lib/demo-money";
import { LIVE } from "@/lib/live";
import { salesIn, sum } from "@/lib/live-sales";
import { hrStore, requestsStore, type HR, type Request } from "@/lib/demo-hr";
import { TEAM } from "@/lib/demo-team";
import { logAction } from "@/lib/demo-settings";
import { Sheet } from "@/components/guest/ui";
import { PersonPic } from "@/components/system/PersonPic";
import { compactMoney } from "@/components/crew/CrewApp";
import { useTr } from "@/components/crew/prefs";

/*
 * Timesheet and pay slips (docs/07 §97). The timesheet is the month as a
 * grid: hours per person per day, from the clock-ins; night and weekend hours
 * counted apart. A pay slip is built from it and the pay terms: the base,
 * each extra, bonuses, fines and advances, tips. The same slip is what the
 * person sees in their app. People ask for time off or a swap from their app;
 * the request lands in the admin's Requests at once.
 */

// Demo: the 19th of a 30-day month; live: the real month (lib/demo-money.ts CUR).
const DAYS = LIVE ? CUR.total : 30;
const TODAY = LIVE ? CUR.passed : 19;
const WEEKEND = (d: number) =>
  LIVE ? [0, 6].includes(dayDate(TODAY - d).getDay()) : [6, 7].includes(((d + 5) % 7) + 1); // demo: 1 Nov 2026 is a Sunday
/** A unique id stamp, called only from event handlers. */
const stamp = () => Date.now();

/** Hours each day of the month for one person (0 = day off). */
export function hoursOf(id: string): number[] {
  return Array.from({ length: DAYS }, (_, i) => {
    const d = i + 1;
    if (d > TODAY) return 0;
    // Live: hours come from clock-ins, which the database does not hold yet, so none are counted.
    if (LIVE) return 0;
    const r = rnd(id + d);
    if (r < 0.28) return 0;
    return Math.round((7 + rnd(id + "h" + d) * 4) * 2) / 2;
  });
}

/** The month's pay for one person, line by line, from the timesheet and their terms. */
export function payslipOf(id: string, h: HR | undefined) {
  const hours = hoursOf(id);
  const worked = hours.reduce((a, b) => a + b, 0);
  const shifts = hours.filter(Boolean).length;
  const night = Math.round(shifts * 1.5 * 10) / 10;
  const weekend = hours.reduce((n, v, i) => n + (WEEKEND(i + 1) ? v : 0), 0);
  const over = hours.reduce((n, v) => n + Math.max(0, v - 8), 0);
  const rate = h?.rate ?? 50_000;
  const pay = h?.pay ?? "hourly";
  const hourRate = pay === "hourly" ? rate : pay === "shift" ? rate / 8 : rate / 176;
  const x = (k: string) => h?.extras?.find((e) => e.kind === k)?.value;
  const lines: { label: string; sub: string; amount: number }[] = [];
  const base = pay === "hourly" ? rate * worked : pay === "shift" ? rate * shifts : rate;
  lines.push({
    label: pay === "hourly" ? "Hours" : pay === "shift" ? "Shifts" : "Monthly salary",
    sub: pay === "hourly" ? `${worked} h × ${compactMoney(rate)}` : pay === "shift" ? `${shifts} × ${compactMoney(rate)}` : "",
    amount: base,
  });
  const mine = LIVE ? salesIn(0, TODAY).filter((x) => x.waiterId === id) : [];
  const sales = LIVE ? sum(mine) : 18_000_000 + Math.round(rnd(id + "s") * 40) * 1_000_000;
  if (x("sales")) lines.push({ label: "Share of own sales", sub: `${x("sales")}% × ${compactMoney(sales)}`, amount: (sales * x("sales")!) / 100 });
  if (x("perShift")) lines.push({ label: "Bonus per shift", sub: `${shifts} × ${compactMoney(x("perShift")!)}`, amount: shifts * x("perShift")! });
  if (x("night")) lines.push({ label: "Night hours", sub: `${night} h × +${x("night")}%`, amount: (hourRate * night * x("night")!) / 100 });
  if (x("weekend")) lines.push({ label: "Weekends and holidays", sub: `${weekend} h × +${x("weekend")}%`, amount: (hourRate * weekend * x("weekend")!) / 100 });
  if (x("overtime")) lines.push({ label: "Overtime", sub: `${over} h × +${x("overtime")}%`, amount: (hourRate * over * (100 + x("overtime")!)) / 100 });
  for (const l of h?.ledger ?? [])
    lines.push({ label: l.kind === "bonus" ? "Bonus" : l.kind === "fine" ? "Fine" : "Advance", sub: l.note, amount: l.kind === "bonus" ? l.amount : -l.amount });
  const tips = LIVE ? sum(mine, "tip") : 900_000 + Math.round(rnd(id + "t") * 30) * 100_000;
  let total = lines.reduce((n, l) => n + l.amount, 0);
  if (x("minimum") && total < x("minimum")!) {
    lines.push({ label: "Monthly minimum", sub: compactMoney(x("minimum")!), amount: x("minimum")! - total });
    total = x("minimum")!;
  }
  return { hours, worked, shifts, lines: lines.map((l) => ({ ...l, amount: Math.round(l.amount / 1000) * 1000 })), tips, total: Math.round(total / 1000) * 1000 };
}

/** The month as a grid: a row per person, a cell per day, totals on the right. */
export function TimesheetView({ team, onPerson }: { team: Person[]; onPerson: (id: string) => void }) {
  const tr = useTr();
  const hr = hrStore.use();
  const people = team.filter((p) => hr[p.id]);
  return (
    <div className="grid gap-3">
      <p className="px-1 text-[13px] text-g-muted">
        {tr("Hours from the clock-ins, by day. Tap a person for their pay slip; the month closes with the payroll in Finance.")}
      </p>
      <div className="overflow-x-auto rounded-[22px] bg-g-fill p-2">
        <table className="border-separate border-spacing-0 text-[12px] tabular-nums">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-g-fill px-2 py-1.5 text-left text-[12px] font-semibold text-g-muted">{tr("November")}</th>
              {Array.from({ length: DAYS }, (_, i) => (
                <th key={i} className={`min-w-7 px-0.5 py-1.5 text-center font-semibold ${WEEKEND(i + 1) ? "text-g-orange" : "text-g-muted"} ${i + 1 === TODAY ? "text-g-blue" : ""}`}>
                  {i + 1}
                </th>
              ))}
              <th className="px-2 py-1.5 text-right font-semibold text-g-muted">{tr("hours")}</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const hs = hoursOf(p.id);
              return (
                <tr key={p.id} onClick={() => (haptic("light"), onPerson(p.id))} className="cursor-pointer">
                  <td className="sticky left-0 z-10 bg-g-fill py-1 pr-2">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap">
                      <span className="relative grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-g-card text-[10px]">
                        <PersonPic p={p} />
                      </span>
                      {p.name}
                    </span>
                  </td>
                  {hs.map((v, i) => (
                    <td key={i} className="px-0.5 py-1 text-center">
                      <span className={`grid h-6 place-items-center rounded-full ${v ? (v > 9 ? "bg-g-tint-orange font-semibold text-g-orange" : "bg-g-card font-semibold") : i + 1 > TODAY ? "text-g-faint" : "text-g-faint"}`}>
                        {v ? Math.round(v) : i + 1 > TODAY ? "·" : "–"}
                      </span>
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right text-[13px] font-bold">{hs.reduce((a, b) => a + b, 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One person's pay slip for the month: what makes the sum, then tips. */
export function PayslipSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const tr = useTr();
  const hr = hrStore.use();
  const p = TEAM.find((x) => x.id === id);
  const s = payslipOf(id, hr[id]);
  return (
    <Sheet open onClose={onClose} label={tr("Pay slip")}>
      <div className="grid gap-4 px-5 pt-1 pb-10">
        <div>
          <p className="text-[13px] font-semibold text-g-blue">{tr("November · so far")}</p>
          <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{p?.name ?? tr("Pay slip")}</h2>
          <p className="text-[13.5px] text-g-muted">
            {tr("{a} shifts · {b} hours", { a: s.shifts, b: s.worked })}
          </p>
        </div>
        <div className="overflow-hidden rounded-[22px] bg-g-fill">
          {s.lines.map((l, i) => (
            <div key={i} className={`flex items-start justify-between gap-3 px-4 py-2.5 ${i ? "border-t border-g-line" : ""}`}>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold">{tr(l.label)}</span>
                {l.sub && <span className="block truncate text-[12.5px] text-g-muted">{tr(l.sub)}</span>}
              </span>
              <span className={`shrink-0 text-[15px] font-semibold tabular-nums ${l.amount < 0 ? "text-[#e5484d]" : ""}`}>
                {l.amount < 0 ? "−" : ""}
                {compactMoney(Math.abs(l.amount))}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between border-t border-g-line px-4 py-3 text-[18px] font-bold">
            <span>{tr("To be paid")}</span>
            <span className="tabular-nums">{compactMoney(s.total)}</span>
          </div>
        </div>
        <div className="flex items-center justify-between rounded-full bg-g-tint-green px-4 py-3 text-[15px] font-semibold">
          <span>{tr("Tips this month")}</span>
          <span className="text-g-green tabular-nums">+{compactMoney(s.tips)}</span>
        </div>
        <p className="px-1 text-[12.5px] text-g-muted">
          {tr("Paid on the 15th and the last day. Tips go out with each shift close; advances come off here.")}
        </p>
      </div>
    </Sheet>
  );
}

const KINDS: { id: Request["kind"]; label: string; icon: typeof Sun }[] = [
  { id: "dayoff", label: "Day off", icon: Moon },
  { id: "vacation", label: "Vacation", icon: Sun },
  { id: "sick", label: "Sick day", icon: Stethoscope },
  { id: "swap", label: "Shift swap", icon: Repeat },
];
const KIND_LABEL = (k: Request["kind"]) => (k === "advance" ? "Advance" : KINDS.find((x) => x.id === k)!.label);

/** From the person's own app: ask for time off or a swap; the admin sees it at once in Requests. */
export function AskSheet({ me, onClose, onSent }: { me: string; onClose: () => void; onSent: () => void }) {
  const tr = useTr();
  const reqs = requestsStore.use();
  const [kind, setKind] = useState<Request["kind"]>("dayoff");
  const [when, setWhen] = useState("");
  const [days, setDays] = useState(1);
  const [withId, setWith] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const mates = TEAM.filter((p) => p.id !== me && p.roles.includes("waiter"));
  const mine = reqs.filter((r) => r.person === me && r.kind !== "advance");
  const ok = when.trim().length > 2 && (kind !== "swap" || withId);
  const send = () => {
    requestsStore.set([
      { id: `r-${reqs.length + 1}-${when.replace(/\W/g, "")}`, person: me, kind, when: when.trim(), days, note: note.trim(), with: withId ?? undefined, status: "new", at: "today" },
      ...reqs,
    ]);
    logAction("team", `Request: ${kind} · ${when.trim()}`, false, me);
    haptic("success");
    onSent();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr("Ask for time off")}
      footer={
        <button type="button" disabled={!ok} onClick={send} className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold">
          <Send size={18} /> {tr("Send to the admin")}
        </button>
      }
    >
      <div className="grid gap-5 px-5 pt-1 pb-10">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{tr("Ask for time off")}</h2>
        <div className="grid grid-cols-2 gap-2">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={kind === k.id}
              onClick={() => (haptic("tick"), setKind(k.id))}
              className={`press flex h-14 items-center gap-2.5 rounded-[20px] px-4 text-[15px] font-semibold ${kind === k.id ? "bg-g-ink text-white [[data-scheme=dark]_&]:bg-[#fff] [[data-scheme=dark]_&]:text-[#0b0b0f]" : "bg-g-fill"}`}
            >
              <k.icon size={18} /> {tr(k.label)}
            </button>
          ))}
        </div>
        <div className="flex h-12 items-center gap-2 rounded-full bg-g-fill px-4">
          <CalendarDays size={17} className="shrink-0 text-g-muted" />
          <input value={when} onChange={(e) => setWhen(e.target.value)} placeholder={tr(kind === "swap" ? "Which shift: Sat 28, 16–24" : "When: 1–3 Dec")} className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
        </div>
        {kind === "vacation" && (
          <div className="flex rounded-full bg-g-fill p-1">
            {[1, 3, 5, 7, 14].map((n) => (
              <button key={n} type="button" aria-pressed={days === n} onClick={() => (haptic("tick"), setDays(n))} className={`h-10 flex-1 rounded-full text-[14px] font-semibold ${days === n ? "bg-white text-g-ink shadow-[0_1px_3px_rgba(11,11,15,0.12)] [[data-scheme=dark]_&]:bg-g-card" : "text-g-muted"}`}>
                {tr("{n} d", { n })}
              </button>
            ))}
          </div>
        )}
        {kind === "swap" && (
          <div>
            <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Who takes it (agree first)")}</p>
            <div className="flex flex-wrap gap-1.5">
              {mates.map((p) => (
                <button key={p.id} type="button" aria-pressed={withId === p.id} onClick={() => (haptic("tick"), setWith(p.id))} className={`press flex h-10 items-center gap-2 rounded-full pr-4 pl-1 text-[14px] font-semibold ${withId === p.id ? "blue-grad" : "bg-g-fill"}`}>
                  <span className="relative grid size-8 place-items-center overflow-hidden rounded-full bg-g-card text-[11px]">
                    <PersonPic p={p} />
                  </span>
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("Why (the admin sees it)")} className="h-12 w-full rounded-full bg-g-fill px-4 text-[15px] outline-none" />
        {mine.length > 0 && (
          <div>
            <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("My requests")}</p>
            <div className="grid gap-1.5">
              {mine.map((r) => (
                <p key={r.id} className="flex items-center justify-between gap-2 rounded-full bg-g-fill px-4 py-2.5 text-[14px]">
                  <span className="truncate">
                    {tr(KIND_LABEL(r.kind))} · {r.when}
                  </span>
                  <span className={`shrink-0 text-[12.5px] font-semibold ${r.status === "ok" ? "text-g-green" : r.status === "no" ? "text-g-muted" : "text-g-orange"}`}>
                    {tr(r.status === "ok" ? "Approved" : r.status === "no" ? "Declined" : "waiting")}
                  </span>
                </p>
              ))}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Share of the pay earned so far that can be taken early. */
const ADVANCE_SHARE = 0.5;
const parseAmount = (s: string) => Number(s.replace(/\D/g, "")) || 0;
const group = (n: number) => n.toLocaleString("en-US").replace(/,/g, " ");

/**
 * From the person's own app: ask for an advance, like sending a transfer. The
 * amount is capped at half of what is earned so far this month minus advances
 * already asked for; the admin approves it in Requests and it comes off the slip.
 */
export function AdvanceSheet({ me, onClose, onSent }: { me: string; onClose: () => void; onSent: () => void }) {
  const tr = useTr();
  const reqs = requestsStore.use();
  const hr = hrStore.use();
  const [raw, setRaw] = useState("");
  const [note, setNote] = useState("");
  const slip = payslipOf(me, hr[me]);
  const mine = reqs.filter((r) => r.person === me && r.kind === "advance");
  const taken = mine.filter((r) => r.status !== "no").reduce((n, r) => n + (r.amount ?? 0), 0);
  const limit = Math.max(0, Math.floor((slip.total * ADVANCE_SHARE - taken) / 100_000) * 100_000);
  const amount = Math.min(parseAmount(raw), 999_000_000);
  const over = amount > limit;
  const ok = amount >= 100_000 && !over && note.trim().length > 1;
  const quick = [500_000, 1_000_000, 2_000_000].filter((v) => v <= limit);
  const send = () => {
    requestsStore.set([{ id: `r-adv-${stamp()}`, person: me, kind: "advance", amount, when: "today", days: 0, note: note.trim(), status: "new", at: "today" }, ...reqs]);
    logAction("team", `Request: advance · ${compactMoney(amount)}`, false, me);
    haptic("success");
    onSent();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr("Request an advance")}
      title={false}
      footer={
        <button type="button" disabled={!ok} onClick={send} className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-40">
          <Send size={18} /> {amount ? tr("Request {sum}", { sum: compactMoney(amount) }) : tr("Send to the admin")}
        </button>
      }
    >
      <div className="grid gap-5 px-5 pt-1 pb-10">
        <div>
          <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{tr("Request an advance")}</h2>
          <p className="mt-1 text-[14px] text-g-muted">{tr("The admin approves it; it comes off your next pay slip.")}</p>
        </div>
        <label className="block rounded-[26px] bg-g-fill px-5 pt-4 pb-5 text-center">
          <span className="block text-[13px] font-semibold text-g-muted">{tr("Amount")}</span>
          <span className="mt-1 flex items-baseline justify-center gap-1.5">
            <input
              value={raw ? group(amount) : ""}
              onChange={(e) => setRaw(e.target.value)}
              inputMode="numeric"
              placeholder="0"
              aria-label={tr("Amount")}
              className={`w-full min-w-0 bg-transparent text-center text-[44px] leading-none font-bold tracking-[-0.03em] tabular-nums outline-none placeholder:text-g-faint ${over ? "text-[#e5484d]" : ""}`}
            />
            <Sym className="text-[24px] font-bold text-g-muted" />
          </span>
          <span className={`mt-2 block text-[13px] ${over ? "font-semibold text-[#e5484d]" : "text-g-muted"}`}>
            {over ? tr("More than available") : tr("Available up to {sum}", { sum: compactMoney(limit) })}
          </span>
        </label>
        <div className="flex flex-wrap gap-2">
          {quick.map((v) => (
            <button key={v} type="button" onClick={() => (haptic("tick"), setRaw(String(v)))} className={`press h-10 rounded-full px-4 text-[14px] font-semibold ${amount === v ? "bg-g-ink text-white" : "bg-g-fill"}`}>
              {compactMoney(v)}
            </button>
          ))}
          {limit > 0 && (
            <button type="button" onClick={() => (haptic("tick"), setRaw(String(limit)))} className={`press h-10 rounded-full px-4 text-[14px] font-semibold ${amount === limit ? "bg-g-ink text-white" : "bg-g-fill"}`}>
              {tr("All available")}
            </button>
          )}
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={tr("Reason (the admin sees it)")} className="w-full resize-none rounded-[22px] bg-g-fill px-4 py-3 text-[15px] outline-none" />
        <div className="flex items-center justify-between rounded-full bg-g-fill px-4 py-3 text-[14px]">
          <span className="text-g-muted">{tr("Earned this month so far")}</span>
          <span className="font-semibold tabular-nums">{compactMoney(slip.total)}</span>
        </div>
        {mine.length > 0 && (
          <div>
            <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("My advances")}</p>
            <div className="grid gap-1.5">
              {mine.map((r) => (
                <p key={r.id} className="flex items-center gap-3 rounded-full bg-g-fill py-1.5 pr-4 pl-1.5 text-[14px]">
                  <span className="chip-green grid size-9 shrink-0 place-items-center rounded-full">
                    <Banknote size={16} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-semibold tabular-nums">{compactMoney(r.amount ?? 0)}</span> · {r.note}
                  </span>
                  <span className={`shrink-0 text-[12.5px] font-semibold ${r.status === "ok" ? "text-g-green" : r.status === "no" ? "text-g-muted" : "text-g-orange"}`}>
                    {tr(r.status === "ok" ? "Approved" : r.status === "no" ? "Declined" : "waiting")}
                  </span>
                </p>
              ))}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
