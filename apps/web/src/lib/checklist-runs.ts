"use client";

import type { ChecklistRun } from "@yanyin/domain";
import { createStore } from "./store";

/*
 * Today's shift checklists in the database (ADR-049). Each person's list for a
 * day is one row (staff_put kind "checklist", id template:person:date), so the
 * admin sees every mark, its time, the fridge temperature and the photo. On
 * the demo the list stays on this phone, as before.
 */

export type RunRow = ChecklistRun & { id: string };

export const checklistRuns = createStore<RunRow[]>("yanyin:checklist-runs", [], { sync: "venue" });

export const runId = (r: Pick<ChecklistRun, "templateId" | "personId" | "date">) => `${r.templateId}:${r.personId}:${r.date}`;

/** The stored run for this list, person and day, or the fresh one given. */
export function runFor(rows: RunRow[], fresh: ChecklistRun): ChecklistRun {
  return rows.find((r) => r.id === runId(fresh)) ?? fresh;
}

/** Keep a changed run. */
export function saveRun(run: ChecklistRun) {
  const id = runId(run);
  checklistRuns.set((rows) => [{ ...run, id }, ...rows.filter((r) => r.id !== id)]);
}

export const todayIso = () => new Date().toLocaleDateString("en-CA");

/**
 * The console's view of one list today: every person's marks on it, the
 * earliest mark of each item kept (who signed it first).
 */
export function mergedToday(rows: RunRow[], base: ChecklistRun): ChecklistRun {
  const day = todayIso();
  const marks: ChecklistRun["marks"] = {};
  for (const r of rows)
    if (r.templateId === base.templateId && r.date === day)
      for (const [k, m] of Object.entries(r.marks)) if (!marks[k] || m.at < marks[k]!.at) marks[k] = m;
  return { ...base, date: day, marks };
}
