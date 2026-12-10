"use client";

import { LIVE } from "@/lib/live";
import { isPhotoPath, openPhoto, takePhoto, uploadProof } from "@/lib/photo-proof";
import { clockNow } from "@/lib/live";
import {
  Camera,
  Check,
  ChevronRight,
  Clock,
  Lock,
  PenLine,
  Thermometer,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  checklistProgress,
  checklistXp,
  proofProblem,
  toggleItem,
  type ChecklistItem,
  type ChecklistPhase,
  type ChecklistRun,
  type ChecklistTemplate,
} from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { personById } from "@/lib/demo-team";
import { PersonPic } from "@/components/system/PersonPic";
import { logAction } from "@/lib/demo-settings";
import { nowHM } from "@/lib/team-stores";
import { Sheet } from "@/components/guest/ui";
import { ArtScene } from "@/components/system/Art";
import { useTr } from "./prefs";

/*
 * The shift checklist: a card on the waiter's home with how far along it is
 * and what comes next, and a page with the whole list by phase. Some items
 * ask for proof (a photo, the fridge temperature); a value out of range is
 * kept but flagged for the admin. Finishing the list pays XP.
 */

/** Demo clock, same as the rest of the waiter app. */
const NOW = clockNow();
const PHASES: { id: ChecklistPhase; label: string }[] = [
  { id: "open", label: "Opening" },
  { id: "during", label: "During the shift" },
  { id: "close", label: "Closing" },
];

/** Home card: the list at a glance. */
export function ChecklistCard({
  template,
  run,
  onOpen,
  title,
  who,
  className = "mt-6",
}: {
  template: ChecklistTemplate;
  run: ChecklistRun;
  onOpen: () => void;
  /** The card's title; the waiter's own card says "Shift checklist". */ title?: string;
  /** Who works the list, shown in the footer (the admin's view). */ who?: string;
  className?: string;
}) {
  const tr = useTr();
  const p = checklistProgress(template, run, NOW);
  // A finished list folds into one quiet line: done, nothing to look at, still opens to review.
  if (p.complete)
    return (
      <button
        onClick={() => {
          haptic("light");
          onOpen();
        }}
        className={`press animate-fade flex w-full items-center gap-3 rounded-[22px] bg-g-tint-green p-3 pr-4 text-left ${className}`}
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-g-green text-white">
          <Check size={19} strokeWidth={3} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">
            {tr("{title} closed", { title: title ?? tr("Shift checklist") })}
          </span>
          <span className="block truncate text-[12.5px] text-g-muted">
            {who ? `${who} · ` : ""}
            {tr("{a} of {b} done", { a: p.done, b: p.total })}
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-g-faint" />
      </button>
    );
  return (
    <button
      onClick={() => {
        haptic("light");
        onOpen();
      }}
      className={`press relative block w-full text-left ${className}`}
    >
      <ArtScene
        name="checklist"
        layout="row"
        focal={52}
        className="rounded-[26px] p-4"
        footer={
          <>
            <div className="mt-3.5 h-1.5 overflow-hidden rounded-full bg-g-card/70">
              <span
                className="block h-full rounded-full bg-g-green transition-[width] duration-500"
                style={{ width: `${p.percent}%` }}
              />
            </div>
            <p className="mt-2.5 truncate pr-6 text-[13px] text-g-muted">
              {p.flagged.length > 0 && (
                <span className="font-semibold text-[#ef4444]">
                  {tr("{n} out of range|{n} out of range", {
                    n: p.flagged.length,
                  })}{" "}
                  ·{" "}
                </span>
              )}
              {p.late.length > 0 && (
                <span className="font-semibold text-g-orange">
                  {tr("{n} late|{n} late", { n: p.late.length })} ·{" "}
                </span>
              )}
              {who && (
                <span className="font-medium text-g-ink-2">{who} · </span>
              )}
              {p.next
                ? `${tr(PHASES.find((x) => x.id === p.next!.phase)!.label)} · ${tr("Next")}: ${tr(p.next.title)}`
                : tr("All done")}
            </p>
          </>
        }
      >
        <p className="truncate text-[14px] leading-tight font-semibold text-g-ink-2">
          {title ?? tr("Shift checklist")}
        </p>
        <p className="mt-1 text-[28px] leading-none font-bold tracking-[-0.03em] tabular-nums">
          {p.done}
          <span className="text-[18px] text-g-muted">/{p.total}</span>
        </p>
      </ArtScene>
      <ChevronRight
        size={18}
        className="absolute right-4 bottom-4 text-g-faint"
      />
    </button>
  );
}

/** What each part of the list is for, said once under its heading. */
const PHASE_HINT: Record<ChecklistPhase, string> = {
  open: "Before the first guest",
  during: "While you work",
  close: "Before you leave",
};

/**
 * Press and hold to sign: a fill runs across the button, and only a full hold
 * confirms. A tap is not enough, so a mark is never put by accident.
 */
function HoldConfirm({
  label,
  onDone,
  disabled,
}: {
  label: string;
  onDone: () => void;
  disabled?: boolean;
}) {
  const [held, setHeld] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (t.current) clearTimeout(t.current);
    t.current = null;
    setHeld(false);
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={() => {
        if (disabled) return;
        haptic("light");
        setHeld(true);
        t.current = setTimeout(() => {
          t.current = null;
          setHeld(false);
          haptic("success");
          onDone();
        }, 750);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      style={{ touchAction: "none", WebkitTouchCallout: "none" }}
      className="relative h-12 w-full overflow-hidden rounded-full bg-g-ink text-[15px] font-semibold text-white select-none disabled:opacity-40 [[data-scheme=dark]_&]:bg-white [[data-scheme=dark]_&]:text-[#0b0b0f]"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-g-green"
        style={{
          width: held ? "100%" : "0%",
          transition: held ? "width 0.75s linear" : "width 0.2s ease-out",
        }}
      />
      <span className="relative flex items-center justify-center gap-2">
        <PenLine size={16} strokeWidth={2.2} /> {label}
      </span>
    </button>
  );
}

/** The whole list: three phases, each mark signed by a hold and then locked; proof where asked. */
export function ChecklistPage({
  template,
  run,
  onChange,
  onFinish,
  onClose,
  setBy,
  me,
  phase,
  gate,
}: {
  template: ChecklistTemplate;
  run: ChecklistRun;
  onChange: (r: ChecklistRun) => void;
  onFinish?: (xp: number) => void;
  onClose: () => void;
  /** Show one phase only: opening the shift shows "open", ending it shows "close". */
  phase?: ChecklistPhase;
  /** The step this phase unlocks (start or end the shift): enabled once every required item of the phase is ticked. */
  gate?: { label: string; onGo: () => void };
  /** Who set the list up (an internal id; shown as their @ID). */
  setBy: string;
  me: string;
}) {
  const tr = useTr();
  const [open, setOpen] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [finished, setFinished] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [photoFail, setPhotoFail] = useState<string | null>(null);
  const p = checklistProgress(template, run, NOW);
  const owner = personById(setBy);
  const self = personById(me);
  const phaseItems = phase
    ? template.items.filter((i) => i.phase === phase)
    : template.items;
  const left = phaseItems.filter(
    (i) => i.required !== false && !run.marks[i.id],
  ).length;
  const doneHere = phaseItems.filter((i) => run.marks[i.id]).length;

  // The opened item scrolls fully into view, its button included.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(
      () =>
        document
          .querySelector(`[data-ck="${open}"]`)
          ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      80,
    );
    return () => clearTimeout(t);
  }, [open]);

  const confirm = (item: ChecklistItem, v?: string) => {
    onChange(toggleItem(run, item, me, nowHM(), v));
    logAction(
      "checklist",
      v ? "Confirmed: {item} · {value}" : "Confirmed: {item}",
      false,
      me,
      v
        ? {
            item: item.title,
            value:
              `${v} ${item.proof?.kind === "number" ? item.proof.unit : ""}`.trim(),
          }
        : { item: item.title },
    );
    // A short window to take a mistake back; after that the mark is locked.
    setRecent((r) => [...r, item.id]);
    setTimeout(() => setRecent((r) => r.filter((x) => x !== item.id)), 10_000);
    // Open the next unsigned item, so the list is walked top to bottom.
    const next = phaseItems.find((i) => i.id !== item.id && !run.marks[i.id]);
    setValue("");
    setOpen(next?.id ?? null);
  };
  const undo = (item: ChecklistItem) => {
    haptic("light");
    onChange(toggleItem(run, item, me, nowHM()));
    logAction("checklist", "Mark taken back: {item}", false, me, {
      item: item.title,
    });
    setRecent((r) => r.filter((x) => x !== item.id));
    setOpen(item.id);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      label={tr("Shift checklist")}
      title={false}
      footer={
        gate ? (
          <button
            disabled={left > 0}
            onClick={() => {
              haptic("success");
              gate.onGo();
            }}
            className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-40"
          >
            {left > 0
              ? tr("Sign {n} more item|Sign {n} more items", { n: left })
              : gate.label}
          </button>
        ) : p.complete && !finished && onFinish ? (
          <button
            onClick={() => {
              haptic("success");
              setFinished(true);
              onFinish(checklistXp(template, run));
            }}
            className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold"
          >
            {tr("Close the list · +{n} XP", { n: checklistXp(template, run) })}
          </button>
        ) : undefined
      }
    >
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[28px] leading-tight font-bold tracking-[-0.02em]">
          {tr(
            phase === "open"
              ? "Open the shift"
              : phase === "close"
                ? "Close the shift"
                : "Shift checklist",
          )}
        </h2>
        <p className="mt-1 text-[14px] leading-snug text-g-muted">
          {tr(
            phase === "open"
              ? "Before the first guest: your zone, the station and food safety."
              : phase === "close"
                ? "Before you leave: the hall, the station and cash ready for tomorrow."
                : "What the venue needs from you this shift: opening, during and closing.",
          )}
        </p>

        {/* The promise: every mark carries your name and time, and someone checks it. */}
        <div className="mt-5 rounded-[22px] bg-g-fill p-4">
          <div className="flex items-center gap-3">
            {self && (
              <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-g-card">
                <PersonPic p={self} />
              </span>
            )}
            <p className="min-w-0 flex-1 text-[13.5px] leading-snug text-g-ink-2">
              {tr(
                "Each mark is your signature: @{me} and the time. {owner} checks the list.",
                {
                  me: self?.handle ?? "",
                  owner: owner ? `@${owner.handle}` : tr("The admin"),
                },
              )}
            </p>
          </div>
          <div className="mt-3.5 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-g-card">
              <span
                className="block h-full rounded-full bg-g-green transition-[width] duration-500"
                style={{
                  width: `${phaseItems.length ? (doneHere / phaseItems.length) * 100 : 0}%`,
                }}
              />
            </div>
            <span className="text-[14px] font-semibold tabular-nums">
              {doneHere}/{phaseItems.length}
            </span>
          </div>
          <p className="mt-2 text-[12.5px] text-g-muted">
            {tr("+{n} XP for the whole list", { n: template.xp })}
            {(p.late.length > 0 || p.flagged.length > 0) && (
              <span className="font-semibold text-g-orange">
                {" · "}
                {[
                  p.late.length
                    ? tr("{n} late|{n} late", { n: p.late.length })
                    : "",
                  p.flagged.length
                    ? tr("{n} out of range|{n} out of range", {
                        n: p.flagged.length,
                      })
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </p>
        </div>

        {PHASES.filter((ph) => !phase || ph.id === phase).map((ph) => {
          const items = template.items.filter((i) => i.phase === ph.id);
          if (!items.length) return null;
          const n = items.filter((i) => run.marks[i.id]).length;
          return (
            <section key={ph.id} className="mt-7">
              <h3 className="flex items-baseline justify-between">
                <span className="text-[19px] font-bold tracking-[-0.01em]">
                  {tr(ph.label)}
                </span>
                <span className="text-[13px] font-semibold text-g-muted tabular-nums">
                  {n}/{items.length}
                </span>
              </h3>
              <p className="text-[13px] text-g-muted">
                {tr(PHASE_HINT[ph.id])}
              </p>
              <div className="mt-2.5 grid gap-2">
                {items.map((it, idx) => {
                  const mark = run.marks[it.id];
                  const late = p.late.includes(it);
                  const flagged = p.flagged.includes(it);
                  const by = mark ? personById(mark.by) : undefined;
                  const expanded = open === it.id;
                  const canUndo = mark && recent.includes(it.id);
                  return (
                    <div
                      key={it.id}
                      data-ck={it.id}
                      className={`rounded-[22px] transition-colors ${mark ? (flagged ? "bg-g-tint-orange" : "bg-g-tint-green") : expanded ? "bg-g-fill ring-2 ring-g-blue/50" : "bg-g-fill"}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          haptic("tick");
                          setValue("");
                          setOpen(expanded ? null : it.id);
                        }}
                        aria-expanded={expanded}
                        className="flex w-full items-center gap-3 p-3.5 text-left outline-none"
                      >
                        <span
                          className={`grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-bold tabular-nums ${mark ? `${flagged ? "bg-g-orange" : "bg-g-green"} animate-pop text-white` : "bg-g-card text-g-muted"}`}
                        >
                          {mark ? <Check size={16} strokeWidth={3} /> : idx + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-[15px] leading-snug ${mark ? "font-medium text-g-ink-2" : "font-semibold"}`}
                          >
                            {tr(it.title)}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-g-muted tabular-nums">
                            {mark ? (
                              <>
                                <span className="flex items-center gap-1 font-medium text-g-ink-2">
                                  <Lock size={11} strokeWidth={2.4} /> @
                                  {by?.handle ?? "—"} · {mark.at}
                                </span>
                                {it.proof?.kind === "number" && mark.value && (
                                  <span
                                    className={
                                      flagged
                                        ? "font-semibold text-g-orange"
                                        : ""
                                    }
                                  >
                                    {mark.value} {it.proof.unit}
                                    {flagged ? ` · ${tr("out of range")}` : ""}
                                  </span>
                                )}
                                {it.proof?.kind === "photo" &&
                                  (isPhotoPath(mark.value) ? (
                                    // Inside the row's button: a span that acts as a link, not a nested button.
                                    <span
                                      role="link"
                                      tabIndex={0}
                                      onClick={(e) => (e.stopPropagation(), void openPhoto(mark.value!))}
                                      onKeyDown={(e) => e.key === "Enter" && (e.stopPropagation(), void openPhoto(mark.value!))}
                                      className="press flex items-center gap-1 font-semibold text-g-blue"
                                    >
                                      <Camera size={12} strokeWidth={2.2} /> {tr("Open photo")}
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1">
                                      <Camera size={12} strokeWidth={2.2} />{" "}
                                      {tr("photo attached")}
                                    </span>
                                  ))}
                              </>
                            ) : (
                              <>
                                {it.due && (
                                  <span
                                    className={`flex items-center gap-1 ${late ? "font-semibold text-g-orange" : ""}`}
                                  >
                                    <Clock size={12} strokeWidth={2.2} />{" "}
                                    {late
                                      ? tr("late, was due {t}", { t: it.due })
                                      : tr("by {t}", { t: it.due })}
                                  </span>
                                )}
                                {it.proof?.kind === "photo" && (
                                  <span className="flex items-center gap-1">
                                    <Camera size={12} strokeWidth={2.2} />{" "}
                                    {tr("needs a photo")}
                                  </span>
                                )}
                                {it.proof?.kind === "number" && (
                                  <span className="flex items-center gap-1">
                                    <Thermometer size={12} strokeWidth={2.2} />{" "}
                                    {tr("enter the value")}
                                  </span>
                                )}
                                <span>
                                  {it.required === false
                                    ? tr("optional")
                                    : tr("required")}
                                </span>
                              </>
                            )}
                          </span>
                        </span>
                        {canUndo && (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              undo(it);
                            }}
                            className="press shrink-0 rounded-full bg-g-card px-3 py-1.5 text-[12.5px] font-semibold text-g-ink-2"
                          >
                            {tr("Undo")}
                          </span>
                        )}
                      </button>

                      {expanded && !mark && (
                        <div
                          data-item
                          className="animate-fade grid gap-2.5 px-3.5 pb-3.5"
                        >
                          {it.proof?.kind === "number" && (
                            <>
                              <label className="flex h-14 items-center gap-2 rounded-[18px] bg-g-card px-4">
                                <input
                                  autoFocus
                                  inputMode="decimal"
                                  enterKeyHint="done"
                                  value={value}
                                  onChange={(e) => setValue(e.target.value)}
                                  onFocus={(e) => {
                                    // Keep the field and its button above the keyboard once it is up.
                                    const el =
                                      e.currentTarget.closest("[data-item]") ??
                                      e.currentTarget;
                                    setTimeout(
                                      () =>
                                        el.scrollIntoView({
                                          block: "end",
                                          behavior: "smooth",
                                        }),
                                      320,
                                    );
                                  }}
                                  placeholder={tr("Normal: {a}–{b} {u}", {
                                    a: it.proof.min ?? "",
                                    b: it.proof.max ?? "",
                                    u: it.proof.unit,
                                  })}
                                  className="min-w-0 flex-1 bg-transparent text-[20px] font-semibold tabular-nums outline-none placeholder:text-[14px] placeholder:font-medium placeholder:text-g-faint"
                                />
                                <span className="text-[17px] text-g-muted">
                                  {it.proof.unit}
                                </span>
                              </label>
                              {proofProblem(it, value) === "range" && (
                                <p className="px-1 text-[13px] font-semibold text-g-orange">
                                  {tr("Out of range: the admin will see it")}
                                </p>
                              )}
                            </>
                          )}
                          {it.proof?.kind === "photo" && (
                            <p className={`flex items-center gap-2 px-1 text-[13px] ${photoFail === it.id ? "font-semibold text-g-orange" : "text-g-muted"}`}>
                              <Camera size={15} />{" "}
                              {uploading === it.id
                                ? tr("Sending the photo…")
                                : photoFail === it.id
                                  ? tr("The photo did not go through. Check the connection and sign again")
                                  : tr("The camera opens after you sign; the photo goes to the admin.")}
                            </p>
                          )}
                          <div>
                            <HoldConfirm
                              label={tr("Hold to sign")}
                              disabled={
                                it.proof?.kind === "number" &&
                                proofProblem(it, value) === "missing"
                              }
                              onDone={() => {
                                if (it.proof?.kind !== "photo") {
                                  confirm(it, it.proof?.kind === "number" ? value : undefined);
                                  return;
                                }
                                // Sign, then the camera: the photo goes to the venue's folder (ADR-049).
                                void takePhoto().then(async (f) => {
                                  if (!f) return;
                                  if (!LIVE) return confirm(it, "photo");
                                  setUploading(it.id);
                                  const path = await uploadProof(f);
                                  setUploading(null);
                                  if (path) confirm(it, path);
                                  else setPhotoFail(it.id);
                                });
                              }}
                            />
                          </div>
                        </div>
                      )}
                      {expanded && mark && !canUndo && (
                        <p className="animate-fade flex items-start gap-2 px-3.5 pb-3.5 text-[13px] leading-snug text-g-muted">
                          <Lock size={14} className="mt-0.5 shrink-0" />
                          {tr(
                            "Signed and locked. Only the admin can reopen it.",
                          )}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
        {finished && (
          <p className="mt-6 rounded-[18px] bg-g-tint-green px-4 py-3.5 text-[14px] font-semibold text-g-green">
            {tr("List closed. Good shift!")}
          </p>
        )}
      </div>
    </Sheet>
  );
}
