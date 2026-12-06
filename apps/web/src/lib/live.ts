/*
 * Live consoles (ADR-035). On the hq and core sites (NEXT_PUBLIC_SPLIT=1)
 * every screen shows the database: the demo rows are swapped for empty lists
 * that the boot loader and the document sync fill with real data. The demo
 * builds (artifacts, local dev) keep the demo data.
 */
const surface = process.env.NEXT_PUBLIC_SURFACE;
const site = process.env.NEXT_PUBLIC_SPLIT === "1" && typeof window !== "undefined";
/**
 * The waiter's phone and the station tablet on their working sites (ADR-037):
 * paired to a venue with a link from hq, they show only that venue's data.
 */
export const DEVICE_SITE = site && (surface === "crew" || surface === "kitchen");
// Only in the browser: the server prerender of a live site never reads the database.
export const LIVE = site && (surface === "hq" || surface === "core" || surface === "crew" || surface === "kitchen");
/** Which documents this site syncs: the venue's (hq) or the platform's (core). */
export const LIVE_SCOPE: "venue" | "platform" | null = !LIVE || DEVICE_SITE
  ? null
  : surface === "core"
    ? "platform"
    : "venue";

/** The demo value in a demo build, the empty one on a live site. */
export function demo<T>(value: T, empty: T): T {
  return LIVE ? empty : value;
}

/** Replace a module-level list in place, so every module that imported it sees the new rows. */
export function fill<T>(list: T[], rows: T[]) {
  list.splice(0, list.length, ...rows);
}

/** The time now as "HH:MM": the real one on a live console, the demo's 12:45 otherwise. */
export const clockNow = () => (LIVE ? new Date().toTimeString().slice(0, 5) : "12:45");

/** Minutes since midnight now: the real clock on a live site, the demo's 12:45 otherwise. */
export const nowMins = () => {
  if (!LIVE) return 12 * 60 + 45;
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

/** Day of the week, Monday = 0: the real one on a live site, the demo's Saturday otherwise. */
export const weekdayNow = () => (LIVE ? (new Date().getDay() + 6) % 7 : 5);

/** The part of the day for a page subtitle: the real one on a live site, the demo's lunch otherwise. */
export const daypart = () => {
  if (!LIVE) return "lunch";
  const h = new Date().getHours();
  return h < 11 ? "Morning" : h < 17 ? "lunch" : "Evening";
};
