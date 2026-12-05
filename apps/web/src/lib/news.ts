"use client";

import { createStore } from "./store";

/*
 * News and messages with @mentions (ADR-015). The admin console posts; each
 * post keeps the internal ids it reaches (resolved from the @IDs when sent),
 * so only those people see it. In the demo the feed lives in this browser's
 * storage and reaches the waiter app in another tab; on the backend it is a
 * table with a recipients join and realtime delivery.
 */

export type NewsPost = { id: string; by: string; text: string; at: string; to: string[]; read: string[] };

const KEY = "yanyin:news";

/** Two posts already in the feed this morning. */
export const SEED_NEWS: NewsPost[] = [
  { id: "n-seed-2", by: "staff-huong", text: "@all Briefing at 17:00 by the bar: new lemonades and the birthday at table 12.", at: "11:30", to: ["staff-linh", "staff-minh", "staff-thao", "staff-an", "staff-dima", "staff-lan"], read: ["staff-linh", "staff-thao", "staff-dima"] },
  { id: "n-seed-1", by: "staff-huong", text: "@thao_bar @an_bar the new syrups arrive at 14:00, please check the dates.", at: "10:05", to: ["staff-thao", "staff-an"], read: ["staff-thao", "staff-an"] },
];
// On a live console the feed is the venue's document and starts empty (ADR-035).
const feed = createStore<NewsPost[]>(KEY, SEED_NEWS, { sync: "venue" });
const read = feed.get;
const save = (posts: NewsPost[]) => feed.set(posts);

/** The whole feed, newest first. */
export function useNews(): NewsPost[] {
  return feed.use();
}

export function postNews(p: Omit<NewsPost, "id">) {
  save([{ ...p, id: `n${Date.now()}` }, ...read()]);
}

/** Marks a post read by one person. */
export function markRead(id: string, personId: string) {
  save(read().map((p) => (p.id === id && !p.read.includes(personId) ? { ...p, read: [...p.read, personId] } : p)));
}
