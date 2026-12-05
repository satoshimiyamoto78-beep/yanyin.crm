/*
 * Live consoles (ADR-035). On the hq and core sites (NEXT_PUBLIC_SPLIT=1)
 * every screen shows the database: the demo rows are swapped for empty lists
 * that the boot loader and the document sync fill with real data. The demo
 * builds (artifacts, local dev) keep the demo data.
 */
const surface = process.env.NEXT_PUBLIC_SURFACE;
// Only in the browser: the server prerender of a live site never reads the database.
export const LIVE =
  process.env.NEXT_PUBLIC_SPLIT === "1" &&
  (surface === "hq" || surface === "core") &&
  typeof window !== "undefined";
/** Which documents this site syncs: the venue's (hq) or the platform's (core). */
export const LIVE_SCOPE: "venue" | "platform" | null = !LIVE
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
