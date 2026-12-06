"use client";

import { ArrowDownRight, ArrowUpRight, ChevronDown, Sparkles, Tag, Target } from "lucide-react";
import { useMemo, useState } from "react";
import { haptic } from "@/lib/haptics";
import { LIVE } from "@/lib/live";
import { createStore } from "@/lib/store";
import { seedIds } from "@/lib/console-live";
import { hqSales, backOf } from "@/lib/live-sales";
import { dbQuests, dbStock, saveQuest } from "@/lib/live-ops";
import { promosStore } from "@/lib/demo-settings";
import { abc, ideas, insightText, spoilage, type Idea, type InSale } from "@/lib/yan-insights";
import { useTr } from "@/components/crew/prefs";

/*
 * «Ян предлагает» (ADR-036): Yan's analysis of the venue's own rows (bills,
 * shelf, tech cards) turned into cards. Each card says why, and starts
 * nothing until the owner taps it: a quest goes to the database, a promotion
 * to the venue's promotions. Hidden cards stay hidden on this device.
 */

const hidden = createStore<string[]>("yanyin:yan-ideas-off", []);

/** The analysis over the rows the console holds now. */
export function computeInsights(
  dishes: { id: string; name: string }[],
  sales = hqSales.get(),
  stock = dbStock.get(),
  quests = dbQuests.get(),
) {
  const appOf = (db: string) => seedIds.get(db) ?? db;
  const names = new Map(dishes.map((d) => [d.id, d.name]));
  const rows: InSale[] = sales.map((s) => ({ at: s.at, back: backOf(s.at), items: s.items, amount: s.amount }));
  const stats = abc(rows, (db) => names.get(appOf(db)) ?? null);
  const spoils = stock
    ? spoilage(
        stock.items.map((x) => ({ id: x.id, name: x.name, unit: x.unit, qty: Number(x.qty), perDay: Number(x.perDay), batches: x.batches.map((b) => ({ left: Number(b.left), expires: b.expires })) })),
        stock.cards.map((c) => ({ item: c.item, lines: c.lines.map((l) => ({ item: l.item, qty: Number(l.qty) })) })),
        stats,
      )
    : [];
  const busy = new Set<string>();
  for (const q of quests) {
    if (q.status !== "active") continue;
    if (q.item) busy.add(q.item);
    if (q.metric === "revenue") busy.add("revenue");
  }
  return { stats, spoils, ideas: ideas(stats, spoils, rows, appOf, busy) };
}
/** For the cloud brain's context. */
export const venueInsightText = (dishes: { id: string; name: string }[]) => {
  const x = computeInsights(dishes);
  return insightText(x.stats, x.spoils);
};

/** The analysis for the console, again whenever the rows change. */
export function useInsights(dishes: { id: string; name: string }[]) {
  const sales = hqSales.use();
  const stock = dbStock.use();
  const quests = dbQuests.use();
  return useMemo(() => computeInsights(dishes, sales, stock, quests), [sales, stock, quests, dishes]);
}

export function YanIdeas({ dishes, notify }: { dishes: { id: string; name: string }[]; notify: (t: string) => void }) {
  const tr = useTr();
  const off = hidden.use();
  const { stats, ideas: all } = useInsights(dishes);
  const [abcOpen, setAbcOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (!LIVE) return null;
  const list = all.filter((x) => !off.includes(x.id));
  const said = (s: [string, Record<string, string | number>]) => tr(s[0], s[1]);
  const accept = async (x: Idea) => {
    setBusy(x.id);
    try {
      if (x.kind === "quest") {
        await saveQuest({ ...x.quest, title: said(x.name), text: said(x.title) });
        notify(tr("Quest published · the team sees it on the quest board"));
      } else {
        promosStore.set([...promosStore.get(), { id: `pr-${x.id}`, name: said(x.name), text: said(x.text), ...x.promo }]);
        notify(tr("Promotion on · guests see it on the menu"));
      }
      haptic("success");
      hidden.set([...hidden.get(), x.id]);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const a = stats.filter((d) => d.cls === "A");
  if (!list.length && !stats.length) return null;
  return (
    <section className="rounded-[26px] bg-g-fill p-3.5">
      <p className="flex items-center gap-1.5 px-1 text-[13px] font-semibold text-g-blue">
        <Sparkles size={15} strokeWidth={2.2} /> {tr("Yan suggests")}
      </p>
      {list.length ? (
        <div className="stagger mt-2 grid gap-2 md:grid-cols-2">
          {list.map((x) => (
            <div key={x.id} className="rounded-[20px] bg-g-card p-3.5">
              <p className="flex items-start gap-2 text-[15px] leading-snug font-semibold">
                {x.kind === "quest" ? (
                  <Target size={17} className="mt-0.5 shrink-0 text-g-blue" />
                ) : (
                  <Tag size={17} className="mt-0.5 shrink-0 text-g-blue" />
                )}
                {said(x.title)}
              </p>
              <p className="mt-1 text-[13px] leading-snug text-g-muted">{said(x.why)}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busy === x.id}
                  onClick={() => void accept(x)}
                  className="press h-10 flex-1 rounded-full bg-g-blue text-[14px] font-semibold text-white disabled:opacity-50"
                >
                  {tr(x.kind === "quest" ? "Start the quest" : "Turn the promotion on")}
                </button>
                <button
                  type="button"
                  onClick={() => (haptic("light"), hidden.set([...off, x.id]))}
                  className="press h-10 rounded-full bg-g-fill px-4 text-[14px] font-semibold text-g-ink-2"
                >
                  {tr("Not now")}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 px-1 text-[13.5px] text-g-muted">{tr("Nothing to fix right now: sales and stock look fine.")}</p>
      )}
      {stats.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => (haptic("tick"), setAbcOpen(!abcOpen))}
            className="press mt-2 flex w-full items-center justify-between gap-2 rounded-[16px] px-1 py-2 text-left text-[13.5px] font-semibold"
          >
            <span>
              {tr("ABC for 30 days: {n} dishes make 80% of takings", { n: a.length })}
            </span>
            <ChevronDown size={16} className={`shrink-0 text-g-muted transition-transform ${abcOpen ? "rotate-180" : ""}`} />
          </button>
          {abcOpen && (
            <div className="animate-rise grid gap-0.5 overflow-hidden rounded-[18px] bg-g-card">
              {stats.map((d) => (
                <div key={d.id} className="flex items-center gap-2.5 px-3 py-2">
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-bold ${d.cls === "A" ? "bg-g-blue text-white" : d.cls === "B" ? "bg-g-blue/15 text-g-blue" : "bg-g-fill text-g-muted"}`}
                  >
                    {d.cls}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{d.name}</span>
                  <span className="text-[12.5px] text-g-muted tabular-nums">{Math.round(d.share * 1000) / 10}%</span>
                  {d.trend !== null && (
                    <span className={`flex w-14 items-center justify-end gap-0.5 text-[12.5px] font-semibold tabular-nums ${d.trend < 0 ? "text-[#e5484d]" : "text-[#1f9d55]"}`}>
                      {d.trend < 0 ? <ArrowDownRight size={13} /> : <ArrowUpRight size={13} />}
                      {Math.abs(d.trend)}%
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
