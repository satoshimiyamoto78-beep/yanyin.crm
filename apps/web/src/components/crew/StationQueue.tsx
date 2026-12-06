"use client";

import { useMemo, useState } from "react";
import { BellRing, BookOpen, Check, ChefHat, Clock, CookingPot, Hourglass, Layers, MessageSquareText, Search, TriangleAlert, Users } from "lucide-react";
import type { Menu, MenuItem } from "@yanyin/domain";
import type { FloorTable, LineState, TicketLine } from "@/lib/demo-floor";
import { haptic } from "@/lib/haptics";
import { saveStopList, useStopList } from "@/lib/stoplist";
import { packStationOf } from "@/lib/crew-roles";
import { TEAM } from "@/lib/demo-team";
import { Sheet } from "@/components/guest/ui";
import { ArtScene, type ArtName } from "@/components/system/Art";
import { useDish, useTr } from "./prefs";
import { DishInfo } from "@/components/kitchen/KdsParts";
import { venueStation, type KdsLine } from "@/lib/demo-kitchen";
import { logAction } from "@/lib/demo-settings";
import { nowMins } from "@/lib/live";

/*
 * The station pack of the staff app (ADR-027): the cook, the bartender or the
 * hookah master sees their station's queue on their own phone. It is the same
 * shared queue as the wall screen: tickets go to the station, the whole
 * station works them, nobody claims (ADR-014). Next to each dish: its table,
 * the waiter, the course, the note and the allergens; a tap on the table shows
 * the whole table read-only (what else it ordered, whether it asked for the
 * bill), without money.
 */

export type Pack = "bar" | "kitchen" | "hookah";

export const PACK_ART: Record<Pack, ArtName> = { bar: "drink", kitchen: "kitchen", hookah: "tray" };
export const PACK_QUEUE: Record<Pack, string> = { bar: "Bar queue", kitchen: "Kitchen queue", hookah: "Hookah queue" };

/** Minutes since a "HH:MM" time by the clock (the demo stays at 12:45). */
const ago = (t?: string) => {
  if (!t) return 0;
  const [h, m] = t.split(":").map(Number);
  return Math.max(0, nowMins() - ((h ?? 0) * 60 + (m ?? 0)));
};

/** The waiter of a table (demo: the hall is split between two waiters). */
const waiterOf = (no: number) => TEAM.find((p) => p.id === (no % 2 ? "staff-linh" : "staff-minh"));

type Filter = "all" | "new" | "cooking" | "ready";

export function StationQueue({
  pack,
  tables,
  menu,
  itemById,
  onState,
  onCallWaiter,
}: {
  pack: Pack;
  tables: FloorTable[];
  menu: Menu;
  itemById: Map<string, MenuItem>;
  onState: (table: number, line: TicketLine, state: LineState) => void;
  onCallWaiter: (table: number) => void;
}) {
  const tr = useTr();
  const dish = useDish();
  const [filter, setFilter] = useState<Filter>("all");
  const [peek, setPeek] = useState<number | null>(null);
  const [info, setInfo] = useState<TicketLine | null>(null);
  const mine = (l: TicketLine) => {
    const it = itemById.get(l.itemId);
    return !!it && !l.cancelled && l.state !== "served" && packStationOf(menu, it) === pack;
  };
  const groups = tables
    .map((x) => ({ x, lines: x.lines.filter(mine).sort((a, b) => ago(b.at ?? x.since) - ago(a.at ?? x.since)) }))
    .filter((g) => g.lines.length)
    .map((g) => ({ ...g, wait: Math.max(...g.lines.filter((l) => !l.held).map((l) => ago(l.at ?? g.x.since)), 0) }))
    .sort((a, b) => b.wait - a.wait);
  const all = groups.flatMap((g) => g.lines.filter((l) => !l.held));
  const count = (s: LineState) => all.filter((l) => l.state === s).reduce((n, l) => n + l.qty, 0);
  const shown = groups
    .map((g) => ({ ...g, lines: filter === "all" ? g.lines : g.lines.filter((l) => !l.held && l.state === filter) }))
    .filter((g) => g.lines.length);
  const table = tables.find((x) => x.no === peek) ?? null;

  return (
    <div className="px-5 pt-[max(14px,env(safe-area-inset-top))]">
      <ArtScene
        name={PACK_ART[pack]}
        layout="row"
        focal={60}
        className="rounded-[28px] p-5"
        footer={
          <div className="mt-4 grid grid-cols-4 gap-1.5">
            {(
              [
                ["new", Hourglass, tr("New"), String(count("new")), "text-g-blue"],
                ["cooking", CookingPot, tr("In work"), String(count("cooking")), "text-g-orange"],
                ["ready", Check, tr("Ready"), String(count("ready")), "text-g-green"],
                ["all", Clock, tr("Max wait"), tr("{n} min", { n: groups[0]?.wait ?? 0 }), (groups[0]?.wait ?? 0) >= 15 ? "text-g-orange" : "text-g-muted"],
              ] as const
            ).map(([id, Icon, label, value, tone]) => (
              <button
                key={label}
                type="button"
                aria-pressed={filter === id}
                onClick={() => (haptic("tick"), setFilter(filter === id ? "all" : id))}
                className={`press min-w-0 rounded-[14px] px-2 py-2 text-left ${filter === id && id !== "all" ? "bg-g-card ring-2 ring-g-blue/40" : "bg-g-card/70"}`}
              >
                <span className="flex items-center gap-1 text-[11px] text-g-muted">
                  <Icon size={12} strokeWidth={2.4} className={tone} /> <span className="truncate">{label}</span>
                </span>
                <span className="block truncate text-[15px] font-semibold tabular-nums">{value}</span>
              </button>
            ))}
          </div>
        }
      >
        <span className="block pl-1">
          <span className="block text-[28px] leading-tight font-bold tracking-[-0.03em]">{tr(PACK_QUEUE[pack])}</span>
          <span className="mt-0.5 block text-[13.5px] text-g-muted">{tr("One queue for the whole station · nobody claims")}</span>
        </span>
      </ArtScene>

      {shown.length ? (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-2.5">
          {shown.map(({ x, lines, wait }) => {
            const w = waiterOf(x.no);
            return (
              <section key={x.no} className="rounded-[22px] bg-g-fill p-3">
                <header className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => (haptic("light"), setPeek(x.no))}
                    className={`press flex w-12 shrink-0 flex-col items-center rounded-full py-1.5 ${wait >= 15 ? "chip-orange" : "bg-g-card"}`}
                    aria-label={tr("Table {n}", { n: x.no })}
                  >
                    <span className="text-[9px] leading-none font-semibold uppercase opacity-80">{tr("Table")}</span>
                    <span className="text-[19px] leading-tight font-bold tabular-nums">{x.no}</span>
                  </button>
                  <button type="button" onClick={() => (haptic("light"), setPeek(x.no))} className="min-w-0 flex-1 text-left">
                    <span className="flex items-center gap-1.5 text-[14.5px] font-semibold">
                      <span className="truncate">@{w?.handle ?? "linh"}</span>
                      <span className="flex shrink-0 items-center gap-0.5 text-[12.5px] font-medium text-g-muted">
                        <Users size={12} strokeWidth={2.4} /> {x.guests}
                      </span>
                      {x.status === "bill" && <span className="chip-blue shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold">{tr("Bill asked")}</span>}
                    </span>
                    <span className={`flex items-center gap-1 text-[12.5px] tabular-nums ${wait >= 15 ? "font-semibold text-g-orange" : "text-g-muted"}`}>
                      <Clock size={12} strokeWidth={2.4} /> {tr("waiting up to {n} min", { n: wait })}
                    </span>
                  </button>
                  {lines.some((l) => l.state === "ready") && (
                    <button
                      type="button"
                      onClick={() => (haptic("success"), onCallWaiter(x.no))}
                      className="press flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-g-card px-3 text-[13px] font-semibold"
                    >
                      <BellRing size={14} strokeWidth={2.2} /> {tr("Call")}
                    </button>
                  )}
                </header>
                <div className="mt-2.5 divide-y divide-g-line rounded-[16px] bg-g-card px-3">
                  {lines.map((l) => (
                    <QueueLine key={l.id} line={l} item={itemById.get(l.itemId)} since={x.since} name={dish(itemById.get(l.itemId)?.name)} onState={(s) => onState(x.no, l, s)} onInfo={() => (haptic("light"), setInfo(l))} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 rounded-[22px] bg-g-fill px-5 py-8 text-center">
          <ChefHat size={26} strokeWidth={1.8} className="mx-auto text-g-faint" />
          <p className="mt-2 text-[15px] font-semibold">{filter === "all" ? tr("The queue is empty") : tr("Nothing here right now")}</p>
          <p className="mt-0.5 text-[13px] text-g-muted">{tr("New tickets for your station appear here at once, with a sound.")}</p>
        </div>
      )}

      {info && itemById.get(info.itemId) && (
        <TechCardPage item={itemById.get(info.itemId)!} menu={menu} line={info} onClose={() => setInfo(null)} />
      )}
      {table && <TableContext table={table} menu={menu} itemById={itemById} pack={pack} onClose={() => setPeek(null)} />}
    </div>
  );
}

/**
 * The station's reference for one dish on a phone: the same tech card as the
 * wall screen (photos, grams or ml, the method, allergens, stop-list), read-only
 * for prices. Opened from a queue line or from the station's dish list.
 */
function TechCardPage({ item, menu, line, onClose }: { item: MenuItem; menu: Menu; line?: TicketLine; onClose: () => void }) {
  const stop = useStopList();
  const out = stop.includes(item.id);
  const kds: KdsLine = {
    id: line?.id ?? `ref-${item.id}`,
    itemId: item.id,
    name: item.name,
    qty: line?.qty ?? 1,
    station: venueStation(menu, item),
    state: line?.state === "cooking" ? "making" : line?.state === "ready" ? "ready" : "new",
    note: line?.note,
  };
  return (
    <DishInfo
      line={kds}
      item={item}
      station={kds.station}
      out={out}
      onStop={() => {
        saveStopList(out ? stop.filter((x) => x !== item.id) : [...stop, item.id]);
        logAction("kitchen", out ? "Back on the menu: {dish}" : "Stop-list: {dish}", false, "staff-linh", { dish: item.name.en ?? "" });
      }}
      onClose={onClose}
    />
  );
}

/** One dish of the queue: what, how many, the note and allergens, and the one next step. */
function QueueLine({ line: l, item, since, name, onState, onInfo }: { line: TicketLine; item?: MenuItem; since?: string; name: string; onState: (s: LineState) => void; onInfo: () => void }) {
  const tr = useTr();
  const m = ago(l.at ?? since);
  const next: { to: LineState; label: string; cls: string } | null = l.held
    ? null
    : l.state === "new"
      ? { to: "cooking", label: tr("Start"), cls: "chip-blue" }
      : l.state === "cooking"
        ? { to: "ready", label: tr("Ready"), cls: "blue-grad" }
        : null;
  return (
    <div className={`flex min-w-0 items-center gap-2.5 py-2.5 ${l.held ? "opacity-55" : ""}`}>
      <span className="grid w-8 shrink-0 place-items-center text-[17px] font-bold tabular-nums">{l.qty}×</span>
      <button type="button" onClick={onInfo} aria-label={`${name} · ${tr("Tech card")}`} className="min-w-0 flex-1 text-left">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[14.5px] leading-snug font-semibold">{name}</span>
          <BookOpen size={13} strokeWidth={2.2} className="shrink-0 text-g-faint" />
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-g-muted">
          {l.held ? (
            <span className="flex items-center gap-1">
              <Layers size={11} strokeWidth={2.4} /> {tr("Course {n} · waits for the waiter", { n: l.course ?? 2 })}
            </span>
          ) : (
            <span className={`tabular-nums ${m >= 15 ? "font-semibold text-g-orange" : ""}`}>
              {l.at ?? since} · {tr("{n} min", { n: m })}
            </span>
          )}
          {l.note && (
            <span className="flex min-w-0 items-center gap-1 font-semibold text-g-orange">
              <MessageSquareText size={11} strokeWidth={2.4} className="shrink-0" /> <span className="truncate">{l.note}</span>
            </span>
          )}
          {!!item?.allergens?.length && (
            <span className="flex items-center gap-1">
              <TriangleAlert size={11} strokeWidth={2.4} /> {item.allergens.map((a) => tr(a)).join(", ")}
            </span>
          )}
        </span>
      </button>
      {next ? (
        <button type="button" onClick={() => (haptic(next.to === "ready" ? "success" : "tick"), onState(next.to))} className={`press h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold ${next.cls}`}>
          {next.label}
        </button>
      ) : l.state === "ready" ? (
        <button type="button" onClick={() => (haptic("tick"), onState("cooking"))} aria-label={tr("Back to work")} className="press flex h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-g-green">
          <Check size={14} strokeWidth={2.8} /> {tr("On the pass")}
        </button>
      ) : null}
    </div>
  );
}

/** The whole table, read-only for the station: guests, waiter, every dish across stations, notes, bill asked. No money. */
function TableContext({ table: x, menu, itemById, pack, onClose }: { table: FloorTable; menu: Menu; itemById: Map<string, MenuItem>; pack: Pack; onClose: () => void }) {
  const tr = useTr();
  const dish = useDish();
  const w = waiterOf(x.no);
  const lines = x.lines.filter((l) => !l.cancelled);
  const STATE: Record<LineState, [string, string]> = {
    new: [tr("New"), "chip-blue"],
    cooking: [tr("In work"), "chip-orange"],
    ready: [tr("Ready"), "chip-green"],
    served: [tr("Served"), "bg-g-fill text-g-muted"],
  };
  const STATION: Record<Pack, string> = { bar: tr("Bar"), kitchen: tr("Kitchen"), hookah: tr("Hookah") };
  return (
    <Sheet open onClose={onClose} label={tr("Table {n}", { n: x.no })} title={false}>
      <div className="px-5 pt-1 pb-8">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">{tr("Table {n}", { n: x.no })}</h2>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {[
            [tr("Waiter"), `@${w?.handle ?? "linh"}`],
            [tr("Guests"), String(x.guests)],
            [tr("Seated"), x.since ?? "—"],
          ].map(([k, v]) => (
            <span key={k} className="min-w-0 rounded-[14px] bg-g-fill px-3 py-2">
              <span className="block truncate text-[11.5px] text-g-muted">{k}</span>
              <span className="block truncate text-[15px] font-semibold tabular-nums">{v}</span>
            </span>
          ))}
        </div>
        {x.status === "bill" && <p className="chip-blue mt-2 rounded-[14px] px-3 py-2 text-[13.5px] font-semibold">{tr("The table asked for the bill: finish their dishes first")}</p>}
        <p className="mt-5 mb-1.5 px-1 text-[12px] font-semibold tracking-[0.06em] text-g-muted uppercase">{tr("Everything the table ordered")}</p>
        <div className="divide-y divide-g-line rounded-[18px] bg-g-fill px-3.5">
          {lines.map((l) => {
            const it = itemById.get(l.itemId);
            const st = it ? packStationOf(menu, it) : "kitchen";
            const [label, cls] = STATE[l.state];
            return (
              <div key={l.id} className={`flex items-center gap-2.5 py-2.5 ${st === pack ? "" : "opacity-70"}`}>
                <span className="w-7 shrink-0 text-[15px] font-bold tabular-nums">{l.qty}×</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-semibold">{dish(it?.name)}</span>
                  <span className="block truncate text-[12px] text-g-muted">
                    {STATION[st]}
                    {l.course && l.course > 1 ? ` · ${tr("course {n}", { n: l.course })}` : ""}
                    {l.note ? ` · ${l.note}` : ""}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${l.held ? "bg-g-card text-g-muted" : cls}`}>{l.held ? tr("Held") : label}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-3 px-1 text-[12.5px] text-g-faint">{tr("Prices and the bill are for the waiter and the admin.")}</p>
      </div>
    </Sheet>
  );
}

/** The station's stop-list on the phone: the dishes this station makes, one switch each. Guests and waiters see it at once. */
export function StopListView({ pack, menu }: { pack: Pack; menu: Menu }) {
  const tr = useTr();
  const dish = useDish();
  const stop = useStopList();
  const [q, setQ] = useState("");
  const [card, setCard] = useState<MenuItem | null>(null);
  const cats = useMemo(
    () =>
      menu.categories
        .map((c) => ({ c, items: c.items.filter((i) => i.price > 0 && packStationOf(menu, i) === pack) }))
        .filter((g) => g.items.length),
    [menu, pack],
  );
  const needle = q.trim().toLowerCase();
  const off = cats.flatMap((g) => g.items).filter((i) => stop.includes(i.id));
  const toggle = (id: string) => {
    haptic("tick");
    saveStopList(stop.includes(id) ? stop.filter((x) => x !== id) : [...stop, id]);
  };
  return (
    <div className="px-5 pt-[max(14px,env(safe-area-inset-top))]">
      <ArtScene name="stop" layout="row" focal={60} className="rounded-[28px] p-5">
        <span className="block pl-1">
          <span className="block text-[28px] leading-tight font-bold tracking-[-0.03em]">{tr("Stop-list")}</span>
          <span className="mt-0.5 block text-[13.5px] text-g-muted">
            {off.length ? tr("{n} dish is off|{n} dishes are off", { n: off.length }) : tr("Everything is available")} · {tr("guests see it at once")}
          </span>
        </span>
      </ArtScene>
      <label className="mt-4 flex h-11 items-center gap-2 rounded-full bg-g-fill px-4">
        <Search size={17} className="shrink-0 text-g-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Find a dish")} aria-label={tr("Find a dish")} className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-g-muted" />
      </label>
      {cats.map(({ c, items }) => {
        const rows = needle ? items.filter((i) => dish(i.name).toLowerCase().includes(needle)) : items;
        if (!rows.length) return null;
        return (
          <section key={c.id} className="mt-4">
            <p className="mb-1.5 px-1 text-[12px] font-semibold tracking-[0.06em] text-g-muted uppercase">{dish(c.name)}</p>
            <div className="divide-y divide-g-line rounded-[18px] bg-g-fill px-3.5">
              {rows.map((i) => {
                const out = stop.includes(i.id);
                return (
                  <div key={i.id} className="flex min-h-12 items-center gap-2 py-1.5">
                    <button type="button" onClick={() => (haptic("light"), setCard(i))} aria-label={`${dish(i.name)} · ${tr("Tech card")}`} className="press flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left">
                      <span className={`truncate text-[14.5px] font-semibold ${out ? "text-g-faint line-through" : ""}`}>{dish(i.name)}</span>
                      <BookOpen size={13} strokeWidth={2.2} className="shrink-0 text-g-faint" />
                    </button>
                    <button type="button" role="switch" aria-checked={!out} aria-label={dish(i.name)} onClick={() => toggle(i.id)} className={`press shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${out ? "chip-orange" : "chip-green"}`}>
                      {out ? tr("Ran out") : tr("Available")}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {card && <TechCardPage item={card} menu={menu} onClose={() => setCard(null)} />}
    </div>
  );
}
