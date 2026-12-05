"use client";

import { createStore } from "./store";

/*
 * The team's shared live data in the demo: who clocked in, tasks given with an
 * @assignee, and the shift chat. Admin console and waiter app read the same
 * stores, so a task set in one shows up in the other at once.
 */

export type Clock = { in?: string; out?: string };
export const clockStore = createStore<Record<string, Clock>>("yanyin:clock", {}, { sync: "venue", live: {} });

/** `area`: work of the hall or of a station; a person sees the tasks of the roles they hold. */
export type Task = { id: string; title: string; to: string; by: string; due?: string; at: string; done?: { at: string }; area?: "hall" | "station" };
export const tasksStore = createStore<Task[]>("yanyin:tasks-v2", [
  { id: "t-seed-1", title: "@linh change the tablecloth on table 12 before the birthday", to: "staff-linh", by: "staff-huong", due: "17:00", at: "11:40", area: "hall" },
  { id: "t-seed-3", title: "@linh label and date the prepped herbs before the rush", to: "staff-linh", by: "staff-huong", due: "16:30", at: "11:50", area: "station" },
  { id: "t-seed-2", title: "@thao_bar count the syrups after the delivery", to: "staff-thao", by: "staff-huong", due: "15:00", at: "10:10", done: { at: "14:20" } },
], { sync: "venue" });

/**
 * One message. `to` is the conversation: missing means the whole shift's chat;
 * a direct message carries dmKey(a, b) (the same key from either side).
 */
export type ChatMsg = { id: string; by: string; text: string; at: string; to?: string; /** Reactions: emoji → who put it. */ re?: Record<string, string[]> };
export const dmKey = (a: string, b: string) => `dm:${[a, b].sort().join("|")}`;
export const SHIFT_THREAD = "shift";
export const threadOf = (m: ChatMsg) => m.to ?? SHIFT_THREAD;
export const chatStore = createStore<ChatMsg[]>("yanyin:chat-v2", [
  { id: "c1", by: "staff-huong", text: "@all briefing at 17:00 by the bar", at: "11:31" },
  { id: "c2", by: "staff-thao", text: "@linh the lemonades for table 7 are on the pass", at: "12:38" },
  { id: "c3", by: "staff-minh", text: "Taking table 4 while @linh is on break", at: "12:41" },
  { id: "d1", by: "staff-huong", text: "Can you stay until 23:00 on Friday? Big booking at 20:00", at: "11:52", to: dmKey("staff-huong", "staff-linh") },
  { id: "d2", by: "staff-thao", text: "Thanks for the help with the ice earlier", at: "12:05", to: dmKey("staff-thao", "staff-linh") },
], { sync: "venue" });

/** How many messages of each conversation a person has seen, keyed "<person>:<thread>". */
export const chatSeenStore = createStore<Record<string, number>>("yanyin:chat-seen", {});

/** Messages in my conversations that others wrote after I last looked: per conversation and in all. */
export function unreadFor(me: string, msgs: ChatMsg[], seen: Record<string, number>) {
  const threads = new Map<string, ChatMsg[]>();
  for (const m of msgs) {
    const t = threadOf(m);
    if (t !== SHIFT_THREAD && !t.slice(3).split("|").includes(me)) continue;
    threads.set(t, [...(threads.get(t) ?? []), m]);
  }
  const per: Record<string, number> = {};
  let total = 0;
  for (const [t, list] of threads) {
    per[t] = list.slice(seen[`${me}:${t}`] ?? 0).filter((m) => m.by !== me).length;
    total += per[t];
  }
  return { total, per };
}

/** The demo clock: "HH:MM" now. */
export const nowHM = () => new Date().toTimeString().slice(0, 5);
