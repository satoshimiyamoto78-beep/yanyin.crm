"use client";

/*
 * Honest notices (ADR-038). Every change that goes to the database is a
 * "write": it is registered the moment the change is made (a debounced save
 * registers before its timer runs) and settles with null (saved) or an error
 * text. A screen that wants to say "Saved" asks `confirmed()` first: it
 * collects the writes started just before, waits for them, and only then the
 * green tick shows; if one failed, the screen says so instead. A write no
 * screen asked about still reports its failure through `onLostWrite`.
 */

type Write = { at: number; claimed: boolean; done: Promise<string | null>; result?: string | null };

const writes: Write[] = [];
const lost = new Set<(error: string) => void>();
const WINDOW = 1500;

/** Start a write; call the returned function with null when saved, or an error text. */
export function beginWrite(): (error: string | null) => void {
  let settle!: (e: string | null) => void;
  const w: Write = { at: Date.now(), claimed: false, done: new Promise((r) => (settle = r)) };
  writes.push(w);
  // Old settled writes are of no use to anyone.
  while (writes.length > 50 && writes[0]!.result !== undefined) writes.shift();
  let once = false;
  return (error) => {
    if (once) return;
    once = true;
    w.result = error;
    settle(error);
    // Give a screen a moment to claim it before reporting a failure nobody asked about.
    if (error)
      setTimeout(() => {
        if (!w.claimed) lost.forEach((f) => f(error));
      }, 400);
  };
}

/** Run a promise as a write: `isError` turns its result into null or an error text. */
export async function trackWrite<T>(p: Promise<T>, isError: (v: T) => string | null): Promise<T> {
  const end = beginWrite();
  try {
    const v = await p;
    end(isError(v));
    return v;
  } catch (e) {
    end((e as Error)?.message || "Something went wrong");
    throw e;
  }
}

/** Is anything still being saved? */
export const saving = () => writes.some((w) => w.result === undefined);

/**
 * The writes caused by the action just taken: started within the last 1.5 s
 * and not claimed by another notice. Waits a tick first, so a write the action
 * starts right after the notice is asked for is caught too. `pending` says if
 * any is still on its way; `result` settles with the first error, or null.
 */
export async function claimWrites(timeoutMs = 15_000): Promise<{ count: number; pending: boolean; result: Promise<string | null> }> {
  await new Promise((r) => setTimeout(r, 40));
  const since = Date.now() - WINDOW;
  const mine = writes.filter((w) => !w.claimed && w.at >= since);
  mine.forEach((w) => (w.claimed = true));
  const late = new Promise<string[]>((r) => setTimeout(() => r(["Not confirmed yet. Check the connection"]), timeoutMs));
  return {
    count: mine.length,
    pending: mine.some((w) => w.result === undefined),
    result: Promise.race([Promise.all(mine.map((w) => w.done)), late]).then((es) => es.find((e) => e) ?? null),
  };
}

/** Hear about failed writes no notice claimed (shown as an error island). */
export function onLostWrite(f: (error: string) => void) {
  lost.add(f);
  return () => void lost.delete(f);
}
