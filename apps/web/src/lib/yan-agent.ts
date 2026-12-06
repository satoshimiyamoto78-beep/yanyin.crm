import type { FindItem } from "@/components/system/Kit";
import { everyLang, fold } from "@/components/crew/prefs";
import type { CloudCommand, CloudRole } from "./yan-cloud";

/*
 * Yan as an agent (ADR-026, docs/13). Every platform action is a command; Yan
 * answers with text, facts and action cards that run those commands with the
 * rights of the person asking. Reads and analysis run at once; a change shows
 * a confirm card; money, access, deletion and mailings need a second tap.
 * Every change lands in the journal "via Yan" and can be undone where possible.
 *
 * In the demo each role's agent is a small rule-based brain over the live demo
 * stores. In production the same tools are Claude tool definitions behind the
 * AI port (Haiku for simple requests, Sonnet for analysis), and `run` is a
 * server command checked by RLS and role permissions.
 */

/** read: runs on one tap. change: confirm card. critical: confirm, then confirm again. */
export type Risk = "read" | "change" | "critical";

export type AgentFact = { label: string; value: string; tone?: "good" | "warn" | "bad" };
export type AgentAction = { cmd: string; label: string; sub?: string; risk: Risk };
export type AgentReply = { text: string; facts?: AgentFact[]; acts?: AgentAction[]; next?: string[] };
export type RunResult = { done: string; undo?: () => void; close?: boolean };

export type YanAgent = {
  /** Under Yan's name in the header. */
  subtitle: string;
  hello: string;
  starters: { text: string; tone: string }[];
  /** null when the agent has nothing to say; the chat then falls back to its own brain. */
  answer: (q: string) => AgentReply | null;
  run: (cmd: string) => RunResult | null;
  /**
   * The cloud brain for everything the rules above do not catch: who is asking,
   * a text snapshot of what they see, and the commands Claude may propose.
   */
  cloud?: { role: CloudRole; context: () => string; commands: CloudCommand[] };
};

/* ------------------------------------------------------------ Matching helpers */

export const low = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/** Verbs that ask Yan to open something, in EN / RU / VI. */
export const OPEN_RE = /\b(open|show|go to|take me)\b|открой|открыть|покажи|перейди|зайди|mở|xem|đi tới/;

/** Word stems of a query, long enough to mean something ("плове" finds "Плов"). */
export function stems(q: string) {
  return low(q)
    .split(/[^\p{L}\p{N}@]+/u)
    .filter((w) => w.length > 2)
    .map((w) => (w.length > 4 ? w.slice(0, Math.max(4, w.length - 2)) : w));
}

/** The best match among findable things (sections, people, venues, actions) for a query. */
export function bestFind(q: string, items: FindItem[]) {
  const ws = [...new Set([...stems(q.replace(OPEN_RE, " ")), ...stems(fold(q.replace(OPEN_RE, " ")))])];
  if (!ws.length) return null;
  let best: { it: FindItem; score: number } | null = null;
  for (const it of items) {
    // The label in all three languages: a question in English finds a section shown in Russian.
    const hay = `${everyLang(it.label)} ${everyLang(it.sub ?? "")} ${fold(it.keys ?? "")} ${low(it.label)}`;
    const score = ws.reduce((n, w) => n + (hay.includes(w) ? w.length : 0), 0);
    if (score > (best?.score ?? 0)) best = { it, score };
  }
  return best && best.score >= 3 ? best.it : null;
}

/** First whole number in a query (accepts "30%", "7 дней", "x3"). */
export const numIn = (q: string) => {
  const m = q.match(/\d+/);
  return m ? Number(m[0]) : NaN;
};

/** Text after a colon or after a trigger word: "напиши команде: …" → "…". */
export function tail(q: string, re: RegExp) {
  const c = q.indexOf(":");
  if (c >= 0) return q.slice(c + 1).trim();
  const m = q.match(re);
  return m ? q.slice((m.index ?? 0) + m[0].length).trim() : "";
}

/** Snapshot a store, change it, and hand back the undo. */
export function change<T>(store: { get: () => T; set: (v: T) => void }, next: (cur: T) => T) {
  const before = store.get();
  store.set(next(before));
  return () => store.set(before);
}
