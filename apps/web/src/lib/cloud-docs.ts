"use client";

import { authRpc, failed } from "./auth";
import {
  createStore,
  onLocalChange,
  ROW_KEYS,
  pulledDocs,
  syncedDocs,
  type SyncScope,
} from "./store";
import { beginWrite } from "./writes";

/*
 * The document sync of the live consoles (ADR-035). Every store created with
 * `sync` is one row in venue_docs (hq) or platform_docs (core). On start the
 * console pulls all rows, then again every 30 seconds and when the tab comes
 * back; each local change is saved half a second later with doc_save. A
 * change made here is never overwritten by an older copy from the database:
 * a key with a save in flight is skipped by the pull.
 */

type Row = { key: string; data: unknown; version: number };
type Target = { scope: SyncScope; location?: string };
export type DocsState = "idle" | "loading" | "ready" | "saving" | "error";

export const docsState = createStore<DocsState>("yanyin:docs-state", "idle");
const versions = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlight = new Set<string>();
/** Writes waiting on the next save of each key (lib/writes.ts). */
const waiting = new Map<string, ((e: string | null) => void)[]>();
let target: Target | null = null;

const MARK = "live:scope";

/** Forget the copies of another venue when this browser opens a different one. */
function claim(t: Target) {
  const mark = t.scope === "venue" ? `venue:${t.location}` : "platform";
  try {
    if (localStorage.getItem(MARK) === mark) return;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith("live:")) localStorage.removeItem(k);
    }
    localStorage.setItem(MARK, mark);
  } catch {
    /* private mode: nothing kept anyway */
  }
}

async function save(key: string, value: unknown) {
  const ends = waiting.get(key) ?? [];
  waiting.delete(key);
  if (!target) return ends.forEach((e) => e("Not saved: signed out"));
  inFlight.add(key);
  docsState.set("saving");
  const r =
    target.scope === "venue"
      ? await authRpc<number>("doc_save", {
          location: target.location,
          doc_key: key,
          doc: value,
        })
      : await authRpc<number>("platform_doc_save", {
          doc_key: key,
          doc: value,
        });
  inFlight.delete(key);
  if (failed(r)) {
    docsState.set("error");
    ends.forEach((e) => e(r.error));
    return;
  }
  ends.forEach((e) => e(null));
  versions.set(key, r);
  pulledDocs.set(key, value);
  if (!inFlight.size) docsState.set("ready");
}

onLocalChange((key, scope, value) => {
  if (!target || target.scope !== scope) return;
  waiting.set(key, [...(waiting.get(key) ?? []), beginWrite()]);
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      void save(key, value);
    }, 500),
  );
});

export async function pullDocs() {
  if (!target) return;
  const rows =
    target.scope === "venue"
      ? await authRpc<Row[]>("doc_list", { location: target.location })
      : await authRpc<Row[]>("platform_doc_list");
  if (failed(rows)) {
    if (docsState.get() === "loading") docsState.set("error");
    return;
  }
  for (const r of rows) {
    if (
      ROW_KEYS.has(r.key) ||
      timers.has(r.key) ||
      inFlight.has(r.key) ||
      versions.get(r.key) === r.version
    )
      continue;
    versions.set(r.key, r.version);
    pulledDocs.set(r.key, r.data);
    const doc = syncedDocs.get(r.key);
    if (doc && doc.scope === target.scope) doc.apply(r.data);
  }
  if (docsState.get() !== "saving") docsState.set("ready");
}

/** Start syncing this console's documents; returns the stop function. */
export function startDocs(t: Target) {
  claim(t);
  target = t;
  docsState.set("loading");
  void pullDocs();
  const every = setInterval(() => void pullDocs(), 30_000);
  const onFocus = () => {
    if (document.visibilityState === "visible") void pullDocs();
  };
  document.addEventListener("visibilitychange", onFocus);
  return () => {
    clearInterval(every);
    document.removeEventListener("visibilitychange", onFocus);
    target = null;
  };
}
