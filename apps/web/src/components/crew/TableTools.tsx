"use client";

import {
  ArrowRightLeft,
  BellRing,
  Check,
  Combine,
  Gift,
  Hourglass,
  MessageSquareText,
  Percent,
  Printer,
  ShieldCheck,
  Tag,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { MenuItem } from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import type { BillDiscount, FloorTable, TicketLine } from "@/lib/demo-floor";
import { discountsStore, logAction, type Discount } from "@/lib/demo-settings";
import { Sheet } from "@/components/guest/ui";
import { compactMoney } from "./CrewApp";
import { useDish, useTr } from "./prefs";

/*
 * Table operations for the waiter (docs/07 §95): move the table, join two
 * tables into one bill, a discount from the venue's list (a role without the
 * right asks the manager, who confirms on their phone), courses that wait
 * until called, and a word for the kitchen on any dish. Every action is
 * written to the action journal.
 */

const chip =
  "press flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold whitespace-nowrap";

/** The actions on an open table, as one scrolling row of small chips. */
export function TableActionsStrip({
  table,
  onMove,
  onMerge,
  onDiscount,
  onFire,
  onPrint,
}: {
  table: FloorTable;
  onMove: () => void;
  onMerge: () => void;
  onDiscount: () => void;
  onFire: (course: number) => void;
  onPrint: () => void;
}) {
  const tr = useTr();
  const held = table.lines.filter((l) => l.held && !l.cancelled);
  const next = held.length ? Math.min(...held.map((l) => l.course ?? 2)) : 0;
  // A guest's first QR order waits until the waiter sees someone is really at the table (Q9).
  const guest = held.some((l) => l.by === "guest" && (l.course ?? 1) <= next);
  return (
    <div className="no-scrollbar -mx-5 mt-3 flex gap-1.5 overflow-x-auto px-5">
      {next > 0 && (
        <button
          type="button"
          onClick={() => (haptic("success"), onFire(next))}
          className={`${chip} blue-grad`}
        >
          <BellRing size={15} /> {guest ? tr("Confirm the guest order") : tr("Call course {n}", { n: next })}
        </button>
      )}
      <button type="button" onClick={() => (haptic("light"), onDiscount())} className={`${chip} bg-g-fill`}>
        <Percent size={15} className="text-g-blue" />
        {table.discount ? tr(table.discount.name) : tr("Discount")}
      </button>
      <button type="button" onClick={() => (haptic("light"), onMove())} className={`${chip} bg-g-fill`}>
        <ArrowRightLeft size={15} className="text-g-blue" /> {tr("Move")}
      </button>
      <button type="button" onClick={() => (haptic("light"), onMerge())} className={`${chip} bg-g-fill`}>
        <Combine size={15} className="text-g-blue" /> {tr("Join a table")}
      </button>
      <button type="button" onClick={() => (haptic("light"), onPrint())} className={`${chip} bg-g-fill`}>
        <Printer size={15} className="text-g-blue" /> {tr("Pre-check")}
      </button>
    </div>
  );
}

/** Pick a table to move to (free ones) or to join (busy ones). */
export function TablePickSheet({
  table,
  tables,
  mode,
  onClose,
  onPick,
}: {
  table: FloorTable;
  tables: FloorTable[];
  mode: "move" | "merge";
  onClose: () => void;
  onPick: (no: number) => void;
}) {
  const tr = useTr();
  const free = (t: FloorTable) => t.status === "free" || t.status === "reserved";
  const list = tables.filter((t) => t.no !== table.no && (mode === "move" ? free(t) : !free(t)));
  return (
    <Sheet open onClose={onClose} label={tr(mode === "move" ? "Move the table" : "Join a table")}>
      <div className="grid gap-4 px-5 pt-1 pb-10">
        <div>
          <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">
            {tr(mode === "move" ? "Move table {n} to" : "Join to table {n}", { n: table.no })}
          </h2>
          <p className="mt-1 text-[14px] text-g-muted">
            {tr(
              mode === "move"
                ? "Guests, dishes and the bill go with them. The kitchen sees the new number."
                : "Its dishes join this bill; that table becomes free. One bill for the whole group.",
            )}
          </p>
        </div>
        {list.length ? (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {list.map((t) => (
              <button
                key={t.no}
                type="button"
                onClick={() => (haptic("success"), onPick(t.no))}
                className="press flex aspect-square flex-col items-center justify-center rounded-[22px] bg-g-fill"
              >
                <span className="text-[28px] leading-none font-bold tabular-nums">{t.no}</span>
                <span className="mt-1 text-[12px] text-g-muted">
                  {mode === "move"
                    ? tr("{n} seat|{n} seats", { n: t.seats })
                    : `${tr("{n} guest|{n} guests", { n: t.guests })}`}
                </span>
                {t.status === "reserved" && (
                  <span className="mt-1 text-[11px] font-semibold text-g-orange">{tr("booked")}</span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <p className="rounded-[22px] bg-g-fill p-4 text-[14px] text-g-muted">
            {tr(mode === "move" ? "No free tables right now." : "No other busy tables.")}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** A discount from the venue's list. Without the right, the manager confirms on their phone. */
export function DiscountSheet({
  table,
  role,
  waiter,
  itemById,
  money,
  onClose,
  onApply,
}: {
  table: FloorTable;
  role: string;
  waiter: string;
  itemById: Map<string, MenuItem>;
  money: (n: number) => string;
  onClose: () => void;
  onApply: (d: BillDiscount | undefined) => void;
}) {
  const tr = useTr();
  const dish = useDish();
  const list = discountsStore.use().filter((d) => d.on);
  const [pick, setPick] = useState<Discount | null>(null);
  const [reason, setReason] = useState("");
  const [freeLine, setFreeLine] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [approved, setApproved] = useState<string | null>(null);
  const allowed = pick ? pick.roles.includes(role) : false;
  // The manager's confirmation arrives on their phone; in the demo it comes back after a moment.
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => (setApproved("Hương"), setAsking(false), haptic("success")), 1600);
    return () => clearTimeout(t);
  }, [asking]);
  const lines = table.lines.filter((l) => !l.cancelled && !l.paid);
  const ready =
    pick &&
    (!pick.reason || reason.trim().length > 2) &&
    (pick.kind !== "free" || freeLine) &&
    (allowed || approved);
  const apply = () => {
    if (!pick) return;
    const fl = lines.find((l) => l.id === freeLine);
    const d: BillDiscount = {
      name: pick.name,
      kind: pick.kind === "free" ? "amount" : pick.kind,
      value: pick.kind === "free" ? (fl ? fl.price * fl.qty : 0) : pick.value,
      by: waiter,
      approvedBy: approved ?? undefined,
      reason: reason.trim() || (fl ? dish(itemById.get(fl.itemId)?.name) : undefined),
    };
    logAction(
      "orders",
      `Discount «${pick.name}» on table ${table.no}${approved ? ` · approved by ${approved}` : ""}${d.reason ? ` · ${d.reason}` : ""}`,
      true,
      "staff-linh",
    );
    onApply(d);
  };
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr("Discount")}
      footer={
        pick && !allowed && !approved ? (
          <button
            type="button"
            disabled={asking || (pick.reason && reason.trim().length < 3) || (pick.kind === "free" && !freeLine)}
            onClick={() => (haptic("light"), setAsking(true))}
            className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold"
          >
            {asking ? (
              <>
                <Hourglass size={18} className="animate-spin [animation-duration:2s]" /> {tr("Waiting for the manager")}
              </>
            ) : (
              <>
                <ShieldCheck size={18} /> {tr("Ask the manager")}
              </>
            )}
          </button>
        ) : (
          <button
            type="button"
            disabled={!ready}
            onClick={() => (haptic("success"), apply())}
            className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
          >
            {tr("Apply")}
          </button>
        )
      }
    >
      <div className="grid gap-4 px-5 pt-1 pb-10">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">
          {tr("Discount · table {n}", { n: table.no })}
        </h2>
        {table.discount && (
          <button
            type="button"
            onClick={() => (haptic("light"), onApply(undefined))}
            className="press flex h-12 items-center justify-between rounded-full bg-g-fill pr-2 pl-4 text-[15px] font-semibold"
          >
            {tr("Now: {name}", { name: tr(table.discount.name) })}
            <span className="flex h-9 items-center gap-1 rounded-full bg-g-card px-3 text-[13px] text-[#e5484d]">
              <X size={14} /> {tr("Remove")}
            </span>
          </button>
        )}
        <div className="overflow-hidden rounded-[22px] bg-g-fill">
          {list.map((d, i) => {
            const on = pick?.id === d.id;
            const may = d.roles.includes(role);
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => (haptic("tick"), setPick(d), setApproved(null), setFreeLine(null))}
                className={`flex w-full items-center gap-3 px-4 py-3 text-left ${i ? "border-t border-g-line" : ""}`}
              >
                <span className={`grid size-9 shrink-0 place-items-center rounded-full ${on ? "blue-grad" : "bg-g-card text-g-blue"}`}>
                  {on ? <Check size={16} strokeWidth={2.8} /> : d.kind === "free" ? <Gift size={16} /> : <Tag size={16} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{tr(d.name)}</span>
                  <span className="block truncate text-[12.5px] text-g-muted">
                    {d.kind === "percent" ? `−${d.value}%` : d.kind === "amount" ? `−${compactMoney(d.value)}` : tr("one dish free")}
                    {may ? "" : ` · ${tr("with the manager")}`}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {pick?.kind === "free" && (
          <div>
            <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Which dish")}</p>
            <div className="flex flex-wrap gap-1.5">
              {lines.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={freeLine === l.id}
                  onClick={() => (haptic("tick"), setFreeLine(l.id))}
                  className={`press h-9 rounded-full px-3.5 text-[13.5px] font-semibold ${freeLine === l.id ? "blue-grad" : "bg-g-fill"}`}
                >
                  {dish(itemById.get(l.itemId)?.name)} · {money(l.price * l.qty)}
                </button>
              ))}
            </div>
          </div>
        )}
        {pick?.reason && (
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={tr("Reason (goes to the journal)")}
            className="h-12 w-full rounded-full bg-g-fill px-4 text-[15px] outline-none"
          />
        )}
        {approved && (
          <p className="chip-green flex items-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-semibold">
            <ShieldCheck size={16} /> {tr("{name} approved it", { name: approved })}
          </p>
        )}
      </div>
    </Sheet>
  );
}

const NOTES = ["No onion", "Less spicy", "Spicy", "Well done", "Medium", "No ice", "To share", "Allergy: nuts"];

/** A word for the kitchen and the course of one dish. */
export function LineNoteSheet({
  line,
  name,
  onClose,
  onSave,
}: {
  line: TicketLine;
  name: string;
  onClose: () => void;
  onSave: (note: string, course: number) => void;
}) {
  const tr = useTr();
  const [note, setNote] = useState(line.note ?? "");
  const [course, setCourse] = useState(line.course ?? 1);
  const sent = line.state !== "new" || !line.held;
  return (
    <Sheet
      open
      onClose={onClose}
      label={name}
      footer={
        <button
          type="button"
          onClick={() => (haptic("success"), onSave(note.trim(), course))}
          className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
        >
          {tr("Save · the kitchen sees it")}
        </button>
      }
    >
      <div className="grid gap-5 px-5 pt-1 pb-10">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{name}</h2>
        <div>
          <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("For the kitchen")}</p>
          <div className="flex flex-wrap gap-1.5">
            {NOTES.map((n) => {
              const on = note.split(", ").includes(tr(n));
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => (
                    haptic("tick"),
                    setNote(
                      on
                        ? note.split(", ").filter((x) => x !== tr(n)).join(", ")
                        : [note, tr(n)].filter(Boolean).join(", "),
                    )
                  )}
                  className={`press h-9 rounded-full px-3.5 text-[13.5px] font-semibold ${on ? "blue-grad" : "bg-g-fill text-g-ink-2"}`}
                >
                  {tr(n)}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex h-12 items-center gap-2 rounded-full bg-g-fill px-4">
            <MessageSquareText size={17} className="shrink-0 text-g-muted" />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr("Or write it")}
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
          </div>
        </div>
        <div>
          <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Course")}</p>
          <div className="flex rounded-full bg-g-fill p-1">
            {[1, 2, 3].map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={course === c}
                onClick={() => (haptic("tick"), setCourse(c))}
                className={`h-10 flex-1 rounded-full text-[14px] font-semibold transition-colors ${course === c ? "bg-white text-g-ink shadow-[0_1px_3px_rgba(11,11,15,0.12)] [[data-scheme=dark]_&]:bg-g-card" : "text-g-muted"}`}
              >
                {c === 1 ? tr("At once") : tr("Course {n}", { n: c })}
              </button>
            ))}
          </div>
          <p className="mt-2 px-1 text-[12.5px] text-g-muted">
            {sent && course > 1 && line.state !== "new"
              ? tr("Already with the kitchen: the course changes nothing now.")
              : tr("Course 2 and 3 wait: the kitchen sees them greyed and starts when you call the course.")}
          </p>
        </div>
      </div>
    </Sheet>
  );
}
