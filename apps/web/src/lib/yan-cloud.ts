import type { AgentReply, Risk } from "./yan-agent";

/*
 * The cloud brain (ADR-026): Claude behind the Supabase Edge Function "yan"
 * (packages/db/supabase/functions/yan). The apps ask it when their on-device
 * rules have no answer. It gets the question, the last turns, a snapshot of
 * what the person sees and the commands their role may run, and comes back
 * with text, proposed actions (cards the person confirms) and follow-ups.
 * Any failure (offline, no key yet, timeout) returns null and the app falls
 * back to its own brain, so Yan never goes silent.
 */

const URL = "https://jsakozxrtxoekbyuufcv.supabase.co/functions/v1/yan";
/** A publishable key: safe in the browser; the function also checks the origin. */
const KEY = "sb_publishable_E16DoK8cDJZVDR8EvYZLUQ_oePz2uoj";

let restUntil = 0;
/** True while the cloud brain is known to be unavailable (no key, refused). */
export const cloudResting = () => Date.now() < restUntil;

export type CloudRole = "crew" | "hq" | "owner" | "core" | "guest" | "kitchen";
export type CloudCommand = { cmd: string; does: string; risk: Risk };

export async function askCloud(a: {
  role: CloudRole;
  lang: "ru" | "vi" | "en";
  q: string;
  history: { from: "me" | "yan"; text: string }[];
  context: string;
  commands?: CloudCommand[];
  name?: string;
  timeoutMs?: number;
}): Promise<AgentReply | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  // No key yet, or the brain refused: the apps answer from their own rules for a while instead of waiting each time.
  if (Date.now() < restUntil) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), a.timeoutMs ?? 15000);
  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: KEY },
      body: JSON.stringify({
        role: a.role,
        lang: a.lang,
        q: a.q.slice(0, 2000),
        history: a.history.slice(-10).map((m) => ({ from: m.from, text: m.text.slice(0, 4000) })),
        context: a.context.slice(0, 24000),
        commands: a.commands ?? [],
        name: a.name,
      }),
      signal: ctl.signal,
    });
    if (!res.ok) {
      if (res.status === 503 || res.status === 403) restUntil = Date.now() + 10 * 60_000;
      else if (res.status === 429) restUntil = Date.now() + 30_000;
      return null;
    }
    const j = (await res.json()) as { text?: string; acts?: { cmd: string; label: string; sub?: string; risk: Risk }[]; next?: string[] };
    if (!j.text) return null;
    return { text: j.text, acts: j.acts?.length ? j.acts.map((x) => ({ ...x, sub: x.sub || undefined })) : undefined, next: j.next };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}
