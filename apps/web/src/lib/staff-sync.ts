"use client";

import { authRpc, failed } from "./auth";
import { rpc } from "./live-menu";
import { createStore, onRowChange, ROW_KEYS, rowStores } from "./store";
import { beginWrite } from "./writes";

/*
 * Staff work in the database (ADR-046): the team chat, tasks, the clock at
 * the door, requests and the news feed. Each message, task, clock mark,
 * request and post is one row; this module sends every change of the stores
 * in ROW_KEYS as single rows (staff_put) and fills the stores from
 * staff_sync every 8 seconds, on the hq console (signed in) and on a paired
 * phone (device token). The server decides who may write what and who gets
 * a notification; the phone and hq only show what it returns.
 */

type Target = { token: string; waiter: () => string | null } | { location: string };
type Row = { kind: Kind; id: string; author: string; data: Record<string, unknown>; created: string; updated: string; deleted: boolean };
export type StaffNote = {
  id: number;
  kind: "mention" | "dm" | "task" | "task_done" | "request" | "request_ok" | "request_no" | "news" | "doc_due" | "guest_confirm";
  actor: string | null;
  refKind: string | null;
  refId: string | null;
  meta: Record<string, unknown>;
  at: string;
  read: boolean;
};
type Sync = { now: string; me: string; delta?: boolean; items: Row[]; notes: StaffNote[] };
type Kind = "chat" | "task" | "clock" | "request" | "news" | "checklist";

const KIND: Record<string, Kind> = { "chat-v2": "chat", "tasks-v2": "task", clock: "clock", requests: "request", news: "news", "checklist-runs": "checklist" };
const KEY_OF = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [v, k])) as Record<Kind, string>;

/** The person's notifications, newest first. */
export const staffNotes = createStore<StaffNote[]>("yanyin:staff-notes", []);

let target: Target | null = null;
let since: string | null = null;
/** What the database holds, per kind: id → row. */
const rows = new Map<Kind, Map<string, { data: Record<string, unknown>; created: string }>>();
/** The JSON last sent or read for each id, to send only what changed. */
const known = new Map<Kind, Map<string, string>>();
const timers = new Map<Kind, ReturnType<typeof setTimeout>>();
const busy = new Set<Kind>();

const today = () => new Date().toLocaleDateString("en-CA");
const map = <K, V>(m: Map<K, Map<string, V>>, k: K) => {
  let x = m.get(k);
  if (!x) m.set(k, (x = new Map()));
  return x;
};

/** A store's value as rows: lists by their id, the clock as today's mark per person. */
function itemsOf(kind: Kind, value: unknown): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  if (kind === "clock") {
    const day = today();
    for (const [person, c] of Object.entries((value ?? {}) as Record<string, { in?: string; out?: string }>))
      out.set(`${day}:${person}`, { person, day, in: c.in ?? null, out: c.out ?? null });
  } else for (const it of (Array.isArray(value) ? value : []) as Record<string, unknown>[]) if (typeof it?.id === "string") out.set(it.id, it);
  return out;
}

/** The rows of a kind back into its store's shape. */
function valueOf(kind: Kind) {
  const list = [...map(rows, kind).entries()];
  if (kind === "clock") {
    const day = today();
    const v: Record<string, { in: string; out?: string }> = {};
    for (const [, r] of list) {
      const d = r.data as { person?: string; day?: string; in?: string | null; out?: string | null };
      if (d.day === day && d.person && d.in) v[d.person] = d.out ? { in: d.in, out: d.out } : { in: d.in };
    }
    return v;
  }
  // The chat reads oldest first; tasks, requests and posts newest first, as the screens add them.
  list.sort((a, b) => (kind === "chat" ? a[1].created.localeCompare(b[1].created) : b[1].created.localeCompare(a[1].created)));
  return list.map(([id, r]) => ({ ...r.data, id }));
}

function show(kind: Kind) {
  rowStores.get(KEY_OF[kind])?.write(valueOf(kind));
}

const who = () =>
  !target ? {} : "token" in target ? { device_token: target.token, waiter: target.waiter() } : { location: target.location };

async function call<T>(fn: string, body: Record<string, unknown>): Promise<T | null> {
  if (!target) return null;
  const args = { ...body, ...who() };
  if ("token" in target) return rpc<T>(fn, args, 9000);
  const r = await authRpc<T>(fn, args);
  return failed(r) ? null : r;
}

/** Send what changed in one store: new and edited rows, and rows taken out. */
async function push(kind: Kind) {
  const store = rowStores.get(KEY_OF[kind]);
  if (!target || !store) return;
  busy.add(kind);
  const now = itemsOf(kind, store.get());
  const had = map(known, kind);
  const todo: [string, Record<string, unknown> | null][] = [];
  for (const [id, it] of now) if (had.get(id) !== JSON.stringify(it)) todo.push([id, it]);
  // The clock forgets yesterday by itself; only today's marks are taken back.
  for (const id of had.keys()) if (!now.has(id) && (kind !== "clock" || id.startsWith(today()))) todo.push([id, null]);
  let bad = false;
  for (const [id, it] of todo) {
    const end = "token" in target ? beginWrite() : null;
    const r = await call<string>("staff_put", { kind, item_id: id, doc: it });
    if (r === null) {
      bad = true;
      end?.("Not saved. Check the connection");
      continue;
    }
    end?.(null);
    const rs = map(rows, kind);
    if (it) {
      had.set(id, JSON.stringify(it));
      rs.set(id, { data: it, created: rs.get(id)?.created ?? r });
    } else {
      had.delete(id);
      rs.delete(id);
    }
  }
  busy.delete(kind);
  // A refused change goes back to what the database has.
  if (bad) show(kind);
}

onRowChange((key) => {
  const kind = KIND[key];
  if (!kind || !target) return;
  clearTimeout(timers.get(kind));
  timers.set(
    kind,
    setTimeout(() => {
      timers.delete(kind);
      void push(kind);
    }, 300),
  );
});

let lastWho: string | null | undefined;

/** Show only what the database has, not what this browser kept. */
function reset() {
  since = null;
  rows.clear();
  known.clear();
  for (const k of ROW_KEYS) if (KIND[k]) rowStores.get(k)?.write(KIND[k] === "clock" ? {} : []);
  staffNotes.set([]);
}

export async function pullStaff() {
  if (!target) return;
  // A shared phone handed to another person starts clean: their messages are not the last person's.
  const w = "token" in target ? target.waiter() : null;
  if (lastWho !== undefined && w !== lastWho) reset();
  lastWho = w;
  const r = await call<Sync>("staff_sync", { since });
  if (!r) return;
  since = new Date(new Date(r.now).getTime() - 3000).toISOString();
  const touched = new Set<Kind>();
  for (const row of r.items) {
    const rs = map(rows, row.kind);
    const had = map(known, row.kind);
    touched.add(row.kind);
    if (row.deleted) {
      rs.delete(row.id);
      had.delete(row.id);
    } else {
      rs.set(row.id, { data: row.data, created: row.created });
      had.set(row.id, JSON.stringify(row.kind === "clock" ? row.data : { ...row.data, id: row.id }));
    }
  }
  for (const k of touched) if (!timers.has(k) && !busy.has(k)) show(k);
  // After the first read the database sends only new notes and ones read elsewhere; merge them by id.
  if (r.delta) {
    if (r.notes.length) {
      const fresh = new Map(r.notes.map((n) => [n.id, n]));
      const next = [...r.notes, ...staffNotes.get().filter((n) => !fresh.has(n.id))];
      staffNotes.set(next.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100));
    }
  } else staffNotes.set(r.notes);
}

/** Mark notifications read (all of them when no ids are given). */
export async function readStaffNotes(ids?: number[]) {
  staffNotes.set(staffNotes.get().map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
  await call<number>("staff_note_read", { ids: ids ?? null });
}

/** Start the staff sync for this console or phone; returns the stop function. */
export function startStaff(t: Target) {
  target = t;
  lastWho = undefined;
  reset();
  void pullStaff();
  const every = setInterval(() => {
    if (document.visibilityState === "visible") void pullStaff();
  }, 8000);
  const onFocus = () => {
    if (document.visibilityState === "visible") void pullStaff();
  };
  document.addEventListener("visibilitychange", onFocus);
  return () => {
    clearInterval(every);
    document.removeEventListener("visibilitychange", onFocus);
    target = null;
  };
}
