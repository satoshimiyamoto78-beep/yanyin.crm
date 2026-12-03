"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  type ChecklistRun,
  type ChecklistTemplate,
  type Person,
} from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { clockStore, nowHM, tasksStore, type Task } from "@/lib/team-stores";
import { ArtScene } from "@/components/system/Art";
import { MentionText } from "@/components/system/MentionInput";
import { ChecklistPage } from "./Checklist";
import { useTr } from "./prefs";

/*
 * The shift's own tools for staff (docs/09 §21–22): opening and closing the
 * shift through its checklist, the tasks the admin gave you (@assignee), and the shift chat with
 * @mentions. All three are shared with the admin console.
 */

const minutesSince = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  const now = new Date();
  return Math.max(
    0,
    now.getHours() * 60 + now.getMinutes() - ((h ?? 0) * 60 + (m ?? 0)),
  );
};
const dur = (min: number) =>
  `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

/**
 * Home block: the shift opens with the opening checklist and closes with the
 * closing one. Tap to start: the opening items come up and the shift starts
 * once the required ones are ticked; tap again to end: the closing items, then
 * the shift ends. The admin sees the times and the ticks.
 */
export function ClockCard({
  me,
  onNotify,
  template,
  run,
  onRun,
  setBy,
}: {
  me: string;
  onNotify: (title: string, text: string) => void;
  template: ChecklistTemplate;
  run: ChecklistRun;
  onRun: (r: ChecklistRun) => void;
  setBy: string;
}) {
  const tr = useTr();
  const all = clockStore.use();
  const c = all[me] ?? {};
  const on = !!c.in && !c.out;
  const [step, setStep] = useState<"open" | "close" | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [on]);
  const closeLeft = template.items.filter(
    (i) => i.phase === "close" && i.required !== false && !run.marks[i.id],
  ).length;
  return (
    <>
      <button
        type="button"
        onClick={() => (haptic("light"), setStep(on ? "close" : "open"))}
        className="press relative mt-6 block w-full text-left"
      >
        <ArtScene
          name="shifts"
          layout="row"
          focal={52}
          className="rounded-[26px] p-4"
          footer={
            <p className="mt-3 truncate pr-6 text-[13px] text-g-muted">
              {on
                ? tr(
                    "Tap to close the shift · {n} closing item|Tap to close the shift · {n} closing items",
                    { n: closeLeft },
                  )
                : c.out
                  ? tr("Shift ended at {t} · see you next time", { t: c.out })
                  : tr("Opening checklist, then the shift starts")}
            </p>
          }
        >
          <p className="truncate text-[14px] leading-tight font-semibold text-g-ink-2">
            {on
              ? tr("On shift since {t}", { t: c.in! })
              : tr("Start the shift")}
          </p>
          <p className="mt-1 text-[28px] leading-none font-bold tracking-[-0.03em] tabular-nums">
            {on
              ? dur(minutesSince(c.in!))
              : c.out
                ? tr("Done")
                : tr("Open the shift")}
          </p>
        </ArtScene>
      </button>
      {/* On body: the card sits in a draggable block whose transform would trap a fixed page. */}
      {step &&
        createPortal(
          <ChecklistPage
            template={template}
            run={run}
            onChange={onRun}
            setBy={setBy}
            me={me}
            phase={step}
            onClose={() => setStep(null)}
            gate={
              step === "open"
                ? {
                    label: tr("Start the shift"),
                    onGo: () => {
                      const t = nowHM();
                      clockStore.set({ ...all, [me]: { in: t } });
                      setStep(null);
                      onNotify(
                        tr("You are on shift"),
                        tr("Opened at {t} · have a good shift", { t }),
                      );
                    },
                  }
                : {
                    label: tr("End the shift"),
                    onGo: () => {
                      const t = nowHM();
                      clockStore.set({ ...all, [me]: { ...c, out: t } });
                      setStep(null);
                      onNotify(
                        tr("Shift ended"),
                        tr("{h} on shift · thank you", {
                          h: dur(minutesSince(c.in!)),
                        }),
                      );
                    },
                  }
            }
          />,
          document.body,
        )}
    </>
  );
}

/** Home block: the tasks given to me, tick to finish; the admin sees it done. */
export function MyTasks({
  me,
  team,
  onNotify,
}: {
  me: string;
  team: Person[];
  onNotify: (title: string, text: string) => void;
}) {
  const tr = useTr();
  const all = tasksStore.use();
  const mine = all.filter((t) => t.to === me);
  const open = mine.filter((t) => !t.done);
  const known = (h: string) => team.some((p) => p.handle === h);
  const toggle = (t: Task) => {
    haptic(t.done ? "light" : "success");
    tasksStore.set(
      all.map((x) =>
        x.id === t.id
          ? { ...x, done: x.done ? undefined : { at: nowHM() } }
          : x,
      ),
    );
    if (!t.done)
      onNotify(
        tr("Task done"),
        tr("@{by} sees it", {
          by: team.find((p) => p.id === t.by)?.handle ?? "admin",
        }),
      );
  };
  return (
    <section className="mt-10">
      <h2 className="mb-2 flex items-baseline gap-2 text-[24px] leading-tight font-bold tracking-[-0.025em]">
        {tr("My tasks")}
        <span className="text-[15px] font-medium tracking-normal text-g-faint">
          {open.length}
        </span>
      </h2>
      <div className="grid gap-2">
        {mine.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => toggle(t)}
            className="press flex items-center gap-3 rounded-[22px] bg-g-fill p-2.5 pr-4 text-left"
          >
            <span
              className={`grid size-10 shrink-0 place-items-center rounded-full transition-colors ${t.done ? "blue-grad" : "bg-g-card"}`}
            >
              {t.done ? (
                <Check size={18} strokeWidth={3} />
              ) : (
                <span className="size-4 rounded-full border-2 border-g-faint" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={`block text-[15px] leading-snug ${t.done ? "text-g-faint line-through" : "font-medium"}`}
              >
                <MentionText text={t.title} known={known} />
              </span>
              <span className="mt-0.5 block text-[12.5px] text-g-muted">
                @{team.find((p) => p.id === t.by)?.handle} ·{" "}
                {t.done
                  ? tr("done at {t}", { t: t.done.at })
                  : t.due
                    ? tr("by {t}", { t: t.due })
                    : t.at}
              </span>
            </span>
          </button>
        ))}
        {!mine.length && (
          <p className="rounded-full bg-g-fill px-5 py-3.5 text-[14px] text-g-muted">
            {tr("No tasks for you right now")}
          </p>
        )}
      </div>
    </section>
  );
}
