import type { FindItem } from "@/components/system/Kit";
import {
  VENUES,
  announceStore,
  audit,
  featureStore,
  planStore,
  promoStore,
  settingsStore,
  venueControlStore,
  yanStore,
} from "@/lib/platform";
import { OPEN_RE, bestFind, change, low, numIn, stems, tail, type AgentReply, type RunResult, type YanAgent } from "@/lib/yan-agent";
import { LIVE } from "@/lib/live";
import { platformLive } from "@/lib/console-live";

type Tr = (en: string, v?: Record<string, string | number>) => string;

/**
 * Yan for the founder (docs/13, core tools). Finds and opens any section,
 * venue or action; reads MRR, Yan's cost and risky venues; advises; extends
 * trials, creates promo codes, pauses or resumes Yan, sets a venue's Yan cap,
 * switches features, drafts announcements, turns maintenance mode on or off.
 * Money and platform-wide switches need two confirmations. Venue data stays
 * closed: Yan sees only what the founder's console shows (ADR-025).
 */
export function coreAgent(d: { tr: Tr; money: (n: number) => string; find: FindItem[] }): YanAgent {
  const { tr, money } = d;
  const vIn = (q: string) => {
    const s = low(q);
    return VENUES.find((v) => s.includes(low(v.name)) || stems(v.name).some((w) => w.length > 3 && s.includes(w)) || s.includes(v.id));
  };
  const cap = (id: string) => venueControlStore.get()[id]?.yanCap ?? planStore.get()[VENUES.find((v) => v.id === id)!.plan].yan;
  const mrr = VENUES.reduce((n, v) => n + v.mrr, 0);
  const ai = VENUES.reduce((n, v) => n + v.ai, 0);

  const help: AgentReply = {
    text: [
      tr("I am Yan, an agent inside the platform. I act with your rights and every change goes to the platform journal."),
      tr("• Find and open: any section, venue or action (“open Zabey”, “show plans”)."),
      tr("• Analyse: MRR, Yan's cost against budgets, venues at risk, trials."),
      tr("• Advise: whom to call, which limits to set, where to give a discount."),
      tr("• Change, after you confirm: pause Yan, a venue's Yan limit, features, announcement drafts."),
      tr("• With two confirmations: trials, promo codes, maintenance mode."),
      tr("Venue data stays closed: I only see what your console shows."),
    ].join("\n"),
    next: [tr("How is the platform?"), tr("Who is at risk?"), tr("Yan's cost")],
  };

  const answer = (q: string): AgentReply | null => {
    const s = low(q);
    if (/what can you|умееш|что ты можешь|help|помощ|bạn làm được|giúp/.test(s)) return help;

    // "Open …" with a findable target wins over analysis.
    const opened = OPEN_RE.test(s) && !/(пауз|pause)/.test(s) ? bestFind(q, d.find) : null;
    if (opened)
      return { text: tr("Found it: {x}.", { x: opened.label }), acts: [{ cmd: `find:${opened.id}`, label: tr("Open {x}", { x: opened.label }), sub: opened.sub ?? opened.group, risk: "read" }] };

    // Yan's own switch and spend.
    if (/(пауз|выключи|останови|pause|stop|tắt).*(ян|yan)|(ян|yan).*(пауз|выключ|pause|off)/.test(s))
      return yanStore.get().on
        ? { text: tr("Yan stops answering in every venue until you switch him back on. Guests and staff see “Yan is resting”."), acts: [{ cmd: "yan:0", label: tr("Pause Yan everywhere"), sub: tr("All venues, all roles"), risk: "critical" }] }
        : { text: tr("Yan is paused already."), acts: [{ cmd: "yan:1", label: tr("Switch Yan back on"), risk: "change" }] };
    if (/(включи|запусти|resume|turn on|bật).*(ян|yan)/.test(s)) return { text: tr("Switch Yan back on in every venue?"), acts: [{ cmd: "yan:1", label: tr("Switch Yan back on"), risk: "change" }] };
    if (/(cost|spend|расход|траты|стоит|chi phí|лимит|limit|budget|бюджет)/.test(s) && /(yan|ян|ai|ии|лимит|limit|budget|бюджет)/.test(s)) {
      const v = vIn(q);
      const n = numIn(q.replace(/\d+\s*%/, ""));
      if (v && !Number.isNaN(n) && /лимит|limit|cap|giới hạn/.test(s)) {
        const val = n < 10_000 ? n * 1000 : n;
        return { text: tr("Yan's monthly limit for {v} becomes {sum}. At the limit he switches to short answers, never stops mid-shift.", { v: v.name, sum: money(val) }), acts: [{ cmd: `cap:${v.id}:${val}`, label: tr("Set the limit {sum}", { sum: money(val) }), sub: v.name, risk: "change" }] };
      }
      const rows = VENUES.filter((x) => x.ai > 0).sort((a, b) => b.ai / cap(b.id) - a.ai / cap(a.id));
      const hot = rows.find((x) => x.ai / cap(x.id) > 0.6);
      return {
        text:
          tr("Yan costs {sum} this month, {p}% of MRR. Alert at {a}%.", { sum: money(ai), p: mrr ? Math.round((ai / mrr) * 100) : 0, a: yanStore.get().alert }) +
          (hot ? " " + tr("{v} has used {p}% of its limit: keep an eye on it, or raise the limit if the venue pays for Pro.", { v: hot.name, p: Math.round((hot.ai / cap(hot.id)) * 100) }) : ""),
        facts: rows.slice(0, 4).map((x) => ({ label: x.name, value: `${money(x.ai)} / ${money(cap(x.id))}`, tone: x.ai / cap(x.id) > 0.6 ? "warn" : undefined })),
        acts: [{ cmd: "find:ai", label: tr("Open Yan settings"), risk: "read" }],
      };
    }

    // Trials: extend one by N days (money).
    if (/trial|триал|пробн|dùng thử/.test(s)) {
      const v = vIn(q) ?? VENUES.find((x) => x.status === "trial");
      const days = Number.isNaN(numIn(q)) ? 7 : numIn(q);
      const now = venueControlStore.get()[v?.id ?? ""]?.trialEnds;
      if (!v) return { text: tr("No venue is on a trial now.") };
      return {
        text: tr("{v} is on a trial until {d}. Its owner is active: an extension of {n} days usually turns a trial like this into a paid plan.", { v: v.name, d: now ?? "—", n: days }),
        facts: [{ label: tr("Plan"), value: v.plan }, { label: tr("Active"), value: tr(v.active) }, { label: tr("Staff"), value: String(v.staff) }],
        acts: [
          { cmd: `trial:${v.id}:${days}`, label: tr("Extend the trial by {n} days", { n: days }), sub: v.name, risk: "critical" },
          { cmd: `find:v:${v.id}`, label: tr("Open {x}", { x: v.name }), risk: "read" },
        ],
      };
    }

    // Promo codes (money).
    if (/промокод|promo code|\bcode\b|код|mã giảm/.test(s) && /созд|сдел|нов|create|make|new|tạo/.test(s)) {
      const nums = (q.match(/\d+/g) ?? []).map(Number);
      const off = Math.min(100, nums[0] ?? 30);
      const months = nums[1] ?? 3;
      const code = (q.match(/\b[A-Z][A-Z0-9]{3,}\b/)?.[0] ?? `YAN${off}`).toUpperCase();
      return {
        text: tr("A new code for owners: −{p}% for {m} months, 20 uses. You can switch it off any time in Plans.", { p: off, m: months }),
        facts: [{ label: tr("Code"), value: code }, { label: tr("Discount"), value: `−${off}%` }, { label: tr("Months"), value: String(months) }],
        acts: [{ cmd: `code:${code}:${off}:${months}`, label: tr("Create {c}", { c: code }), sub: tr("Changes what venues pay"), risk: "critical" }],
      };
    }

    // Maintenance mode (platform-wide).
    if (/maintenance|техработ|обслуживан|bảo trì/.test(s)) {
      const on = settingsStore.get().maintenance;
      return {
        text: on ? tr("Maintenance mode is on. Switch it off so every app works normally?") : tr("Every app shows the maintenance banner; orders keep working offline and sync after."),
        acts: [{ cmd: `maint:${on ? 0 : 1}`, label: on ? tr("Switch maintenance mode off") : tr("Switch maintenance mode on"), sub: tr("All venues"), risk: on ? "change" : "critical" }],
      };
    }

    // Announcement draft.
    if (/объявлен|announce|thông báo|сообщи всем|напиши всем/.test(s)) {
      const text = tail(q, /(объявление|announce(ment)?|thông báo|сообщи всем|напиши всем)/i);
      if (!text) return { text: tr("What should the announcement say? For example: “announcement: new kitchen screen is live”."), acts: [{ cmd: "find:announce", label: tr("Open announcements"), risk: "read" }] };
      return { text: tr("I will save it as a draft for owners in Vietnam. You publish it from Announcements."), facts: [{ label: tr("Text"), value: text }], acts: [{ cmd: `ann:${encodeURIComponent(text)}`, label: tr("Save the draft"), risk: "change" }] };
    }

    // Features: switch a stage.
    const f = Object.entries(featureStore.get()).find(([k, x]) => s.includes(low(k)) || stems(x.name).some((w) => w.length > 4 && s.includes(w)));
    if (f && /вкл|выкл|включ|выключ|beta|бета|turn|switch|on\b|off\b|bật|tắt/.test(s)) {
      const stage = /beta|бета/.test(s) ? "beta" : /выкл|выключ|off\b|tắt/.test(s) ? "off" : "on";
      return { text: tr("{f}: stage {s} for every venue on the plans that include it.", { f: tr(f[1].name), s: stage }), acts: [{ cmd: `feat:${f[0]}:${stage}`, label: tr("Set {f} to {s}", { f: tr(f[1].name), s: stage }), risk: "change" }] };
    }

    // Risk: inactive venues, setups stuck, free plans with staff.
    if (/risk|риск|отток|churn|неактив|проблем|кому позвон|rủi ro/.test(s)) {
      const r = VENUES.filter((v) => /day|yesterday/.test(v.active) || v.status === "setup");
      return {
        text: tr("{n} venue needs attention. My advice: call the owner, offer help with the setup or a free month.|{n} venues need attention. My advice: call the owners, offer help with the setup or a free month.", { n: r.length }),
        facts: r.map((v) => ({ label: v.name, value: v.status === "setup" ? tr("setup not finished") : tr("last active {t}", { t: tr(v.active) }), tone: "warn" })),
        acts: r.slice(0, 2).map((v) => ({ cmd: `find:v:${v.id}`, label: tr("Open {x}", { x: v.name }), sub: v.owner, risk: "read" as const })),
      };
    }

    // The platform at a glance.
    if (/platform|платформ|mrr|деньг|выручк|how is|как дела|итог|отч[её]т|report|tổng|doanh thu/.test(s)) {
      const by = (st: string) => VENUES.filter((v) => v.status === st).length;
      return {
        text: tr("The platform this month. Trials and setups are where the next MRR comes from."),
        facts: [
          { label: "MRR", value: money(mrr), tone: "good" },
          { label: "GMV", value: money(VENUES.reduce((n, v) => n + v.gmv, 0)) },
          { label: tr("Live"), value: String(by("live")) },
          { label: tr("Trial"), value: String(by("trial")), tone: "warn" },
          { label: tr("Setup"), value: String(by("setup")) },
          { label: tr("Yan's cost"), value: `${money(ai)} · ${mrr ? Math.round((ai / mrr) * 100) : 0}%` },
        ],
        acts: [{ cmd: "find:billing", label: tr("Open billing"), risk: "read" }],
        next: [tr("Who is at risk?"), LIVE ? tr("Show plans") : tr("Extend the trial for Phở An"), tr("Yan's cost")],
      };
    }

    const hit = bestFind(q, d.find);
    if (hit && (OPEN_RE.test(s) || stems(q).length <= 3))
      return { text: tr("Found it: {x}.", { x: hit.label }), acts: [{ cmd: `find:${hit.id}`, label: tr("Open {x}", { x: hit.label }), sub: hit.sub ?? hit.group, risk: "read" }] };
    return null;
  };

  const run = (cmd: string): RunResult | null => {
    const r = exec(cmd);
    const u = r?.undo;
    if (r && u) r.undo = () => (u(), audit("support", "Undone: {c} · via Yan", { c: cmd.split(":")[0]! }));
    return r;
  };
  const exec = (cmd: string): RunResult | null => {
    const [k, a = "", b = "", c = ""] = cmd.split(":");
    if (k === "find") {
      const it = d.find.find((x) => x.id === cmd.slice(5));
      if (!it) return null;
      it.onPick();
      return { done: tr("Opened"), close: true };
    }
    if (k === "yan") {
      const undo = change(yanStore, (cur) => ({ ...cur, on: a === "1" }));
      audit("yan", a === "1" ? "Yan switched on · via Yan" : "Yan paused everywhere · via Yan");
      return { done: a === "1" ? tr("Yan is on") : tr("Yan is paused"), undo };
    }
    if (k === "cap") {
      const undo = change(venueControlStore, (cur) => ({ ...cur, [a]: { ...cur[a], yanCap: Number(b) } }));
      audit("yan", "Yan limit {sum} · via Yan", { sum: money(Number(b)) }, { venue: a });
      return { done: tr("Limit set"), undo };
    }
    if (k === "trial") {
      const until = new Date(Date.now() + Number(b) * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      const undo = change(venueControlStore, (cur) => ({ ...cur, [a]: { ...cur[a], trialEnds: until } }));
      audit("money", "Trial extended to {d} · via Yan", { d: until }, { venue: a, sensitive: true });
      return { done: tr("Trial extended to {d}", { d: until }), undo };
    }
    if (k === "code") {
      const undo = change(promoStore, (cur) => [{ code: a, off: Number(b), months: Number(c), uses: 0, limit: 20, active: true }, ...cur.filter((p) => p.code !== a)]);
      audit("money", "Promo code {c} created · −{p}% for {m} months · via Yan", { c: a, p: Number(b), m: Number(c) }, { sensitive: true });
      return { done: tr("{c} is live", { c: a }), undo };
    }
    if (k === "maint") {
      const undo = change(settingsStore, (cur) => ({ ...cur, maintenance: a === "1" }));
      audit("settings", a === "1" ? "Maintenance mode on · via Yan" : "Maintenance mode off · via Yan");
      return { done: a === "1" ? tr("Maintenance mode is on") : tr("Maintenance mode is off"), undo };
    }
    if (k === "ann") {
      const text = decodeURIComponent(a);
      const undo = change(announceStore, (cur) => [{ id: `n${Date.now().toString(36)}`, text, audience: ["owners" as const], countries: ["VN"], level: "info" as const, at: tr("draft"), live: false }, ...cur]);
      audit("settings", "Announcement draft · via Yan");
      return { done: tr("Draft saved in Announcements"), undo };
    }
    if (k === "feat") {
      const f = featureStore.get()[a];
      if (!f) return null;
      const undo = change(featureStore, (cur) => ({ ...cur, [a]: { ...cur[a]!, stage: b as "off" | "beta" | "on" } }));
      audit("features", "{f}: stage {s} · via Yan", { f: f.name, s: b });
      return { done: tr("{f}: {s}", { f: tr(f.name), s: b }), undo };
    }
    return null;
  };

  const context = () => {
    // A live platform: the venues as the database counts them. Billing is not connected yet, so
    // there is no MRR or AI cost to report; Yan says so instead of quoting zeros.
    const p = LIVE ? platformLive.get() : null;
    if (p)
      return [
        `Platform now ${p.now.slice(0, 16)}. Billing is not connected yet: there is no MRR or AI cost data; never quote them.`,
        `Venues (id: name, city, plan, status, people, devices, tables, last activity, orders today / 30 days, takings 30 days, orders per day for 14 days oldest first): ${p.venues
          .filter((v) => v.status !== "deleted")
          .map((v) => `${v.slug}: ${v.name}, ${v.city ?? "?"}, ${v.plan}, ${v.status}, ${v.members} people, ${v.devices} devices, ${v.tables} tables, last ${v.lastSeen?.slice(0, 16) ?? "never"}, ${v.ordersToday}/${v.orders30} orders, ${v.gmv30} ${v.currency ?? ""}, [${v.orders14.join(",")}]`)
          .join("; ") || "none"}`,
        `Features: ${Object.entries(featureStore.get()).map(([k, f]) => `${k}: ${f.name} (${f.stage})`).join("; ")}`,
      ].join("\n");
    return [
      `Venues: ${VENUES.map((v) => `${v.id}: ${v.name}, ${v.city}, plan ${v.plan}, ${v.status}, MRR ${money(v.mrr)}, GMV ${money(v.gmv)}, AI cost ${money(v.ai)}, staff ${v.staff}, active ${v.active}, owner ${v.owner}`).join("; ")}`,
      `Total MRR ${money(mrr)}, AI cost ${money(ai)}.`,
      `Features: ${Object.entries(featureStore.get()).map(([k, f]) => `${k}: ${f.name} (${f.stage})`).join("; ")}`,
    ].join("\n");
  };
  const commands = [
    ...d.find.slice(0, 40).map((f) => ({ cmd: `find:${f.id}`, does: `open ${f.label}`, risk: "read" as const })),
    { cmd: "yan:<venueId>:<1|0>", does: "switch Yan on or off for a venue", risk: "change" as const },
    { cmd: "cap:<venueId>:<amount>", does: "set Yan's monthly limit for a venue", risk: "change" as const },
    { cmd: "trial:<venueId>", does: "extend a venue's trial by 14 days", risk: "change" as const },
    { cmd: "ann:<url-encoded text>", does: "save an announcement draft for owners", risk: "change" as const },
    { cmd: "feat:<featureId>:<stage>", does: "set a feature's rollout stage", risk: "change" as const },
  ];
  return {
    cloud: { role: "core", context, commands },
    subtitle: tr("agent · acts with your rights"),
    hello: tr("I can find, analyse, advise and change things on the platform. Changes wait for your confirmation."),
    starters: [
      { text: tr("How is the platform?"), tone: "text-g-blue" },
      { text: tr("Who is at risk?"), tone: "text-g-orange" },
      { text: tr("Yan's cost"), tone: "text-g-teal" },
      ...(LIVE
        ? VENUES.slice(0, 1).map((v) => ({ text: tr("Open {v}", { v: v.name }), tone: "text-g-blue" }))
        : [
            { text: tr("Extend the trial for Phở An"), tone: "text-g-green" },
            { text: tr("Create promo code 30% for 3 months"), tone: "text-g-green" },
            { text: tr("Open Zabey"), tone: "text-g-blue" },
          ]),
      { text: tr("What can you do?"), tone: "text-g-teal" },
    ],
    answer,
    run,
  };
}
