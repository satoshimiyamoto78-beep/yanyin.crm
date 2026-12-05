"use client";

import { Dices, Layers, Pizza, Search, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import type { Menu, MenuItem } from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { gamesStore, useGames, type Games } from "@/lib/games";
import { applyEdits, menuEdits } from "@/lib/menu-edits";
import { Sheet } from "@/components/guest/ui";
import { Group, Row, Switch, Tick } from "@/components/system/Kit";
import { useDish, useTr } from "@/components/crew/prefs";

/*
 * Guest games and builders (ADR-033): the owner turns each on or off, keeps
 * dishes out of the roulette and the mystery dish, picks which pizzas go into
 * halves and hides builder options (a flavour out of stock, a topping the
 * kitchen stopped). Saved to the venue and on every guest phone within 30 s.
 * Yan runs the same settings by command ("убери кальян из рулетки").
 */
export function GamesAdmin({ menu }: { menu: Menu }) {
  const tr = useTr();
  const dish = useDish();
  const slug = menu.venue.slug;
  const g = useGames(slug);
  const edits = menuEdits(slug).use();
  const published = useMemo(() => applyEdits(menu, edits), [menu, edits]);
  const items = useMemo(() => published.categories.flatMap((c) => c.items), [published]);
  const halves = items.find((i) => i.builder === "halves");
  const builders = items.filter((i) => i.builder === "pizza" || i.builder === "drink" || (i.modifierGroups.length > 0 && /hookah|кальян/i.test(`${i.name.en} ${i.name.ru}`)));
  const [picking, setPicking] = useState<"roulette" | "mystery" | null>(null);
  const [options, setOptions] = useState<MenuItem | null>(null);

  const set = (f: (x: Games) => Games) => gamesStore(slug).set(f(g));
  const flip = (k: keyof Games) => (on: boolean) => set((x) => ({ ...x, [k]: { ...x[k], on } }));
  const hiddenIn = (it: MenuItem) => it.modifierGroups.flatMap((m) => m.options).filter((o) => g.builders.hidden.includes(o.id)).length;

  return (
    <div className="grid gap-4">
      <p className="px-1 text-[13px] text-g-muted">{tr("What guests can play with in the menu. Changes reach every guest phone within half a minute.")}</p>
      <Group>
        <Row icon={Dices} title={tr("Food roulette")} sub={g.roulette.exclude.length ? tr("{n} dishes kept out", { n: String(g.roulette.exclude.length) }) : tr("Picks from the whole menu")} right={<Switch on={g.roulette.on} onChange={flip("roulette")} label={tr("Food roulette")} />} />
        {g.roulette.on && <Row title={tr("Dishes the roulette skips")} sub={tr("Expensive, slow or rare dishes")} onClick={() => setPicking("roulette")} />}
        <Row icon={Sparkles} title={tr("Mystery dish")} sub={g.mystery.exclude.length ? tr("{n} dishes kept out", { n: String(g.mystery.exclude.length) }) : tr("Picks from the whole menu")} right={<Switch on={g.mystery.on} onChange={flip("mystery")} label={tr("Mystery dish")} />} />
        {g.mystery.on && <Row title={tr("Dishes the mystery skips")} sub={tr("Expensive, slow or rare dishes")} onClick={() => setPicking("mystery")} />}
      </Group>

      {halves && (
        <Group title={tr("Pizza from halves")}>
          <Row icon={Pizza} title={tr("Halves in the menu")} sub={g.halves.options.length ? tr("{n} pizzas can be halves", { n: String(g.halves.options.length) }) : tr("Every pizza can be a half")} right={<Switch on={g.halves.on} onChange={flip("halves")} label={tr("Pizza from halves")} />} />
          {g.halves.on && (
            <div className="flex flex-wrap gap-2 px-2.5 pt-1 pb-3">
              {(halves.modifierGroups.find((m) => m.id === "left")?.options ?? []).map((o) => {
                const on = !g.halves.options.length || g.halves.options.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      haptic("tick");
                      const all = (halves.modifierGroups.find((m) => m.id === "left")?.options ?? []).map((x) => x.id);
                      const cur = g.halves.options.length ? g.halves.options : all;
                      const next = on ? cur.filter((x) => x !== o.id) : [...cur, o.id];
                      if (!next.length) return;
                      set((x) => ({ ...x, halves: { ...x.halves, options: next.length === all.length ? [] : next } }));
                    }}
                    className={`press h-9 rounded-full px-3.5 text-[13.5px] font-semibold ${on ? "blue-grad" : "bg-g-fill text-g-muted"}`}
                  >
                    {dish(o.name)}
                  </button>
                );
              })}
            </div>
          )}
        </Group>
      )}

      <Group title={tr("Builders")}>
        <Row icon={Layers} title={tr("Pizza and drink builders")} sub={tr("Guests build their own")} right={<Switch on={g.builders.on} onChange={flip("builders")} label={tr("Builders")} />} />
        {builders.map((it) => (
          <Row key={it.id} title={dish(it.name)} sub={hiddenIn(it) ? tr("{n} options hidden", { n: String(hiddenIn(it)) }) : tr("Every option shown")} onClick={() => setOptions(it)} />
        ))}
      </Group>

      {picking && (
        <DishPicker
          title={tr(picking === "roulette" ? "Dishes the roulette skips" : "Dishes the mystery skips")}
          items={items.filter((i) => !i.builder)}
          picked={g[picking].exclude}
          onChange={(exclude) => set((x) => ({ ...x, [picking]: { ...x[picking], exclude } }))}
          onClose={() => setPicking(null)}
        />
      )}
      {options && (
        <Sheet open onClose={() => setOptions(null)} label={dish(options.name)} title={false}>
          <div className="px-5 pt-1 pb-10">
            <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{dish(options.name)}</h2>
            <p className="mt-0.5 text-[14px] text-g-muted">{tr("Tap an option to hide it from guests: out of stock, or not made today.")}</p>
            {options.modifierGroups.map((m) => (
              <div key={m.id} className="mt-5">
                <p className="px-1 text-[13px] font-semibold tracking-[0.06em] text-g-muted uppercase">{dish(m.name)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.options.map((o) => {
                    const shown = !g.builders.hidden.includes(o.id);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={shown}
                        onClick={() => {
                          haptic("tick");
                          set((x) => ({ ...x, builders: { ...x.builders, hidden: shown ? [...x.builders.hidden, o.id] : x.builders.hidden.filter((h) => h !== o.id) } }));
                        }}
                        className={`press h-9 rounded-full px-3.5 text-[13.5px] font-semibold ${shown ? "bg-g-fill" : "bg-g-fill text-g-faint line-through"}`}
                      >
                        {dish(o.name)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function DishPicker({ title, items, picked, onChange, onClose }: { title: string; items: MenuItem[]; picked: string[]; onChange: (ids: string[]) => void; onClose: () => void }) {
  const tr = useTr();
  const dish = useDish();
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const list = items.filter((i) => !query || Object.values(i.name).some((v) => (v ?? "").toLowerCase().includes(query)));
  return (
    <Sheet open onClose={onClose} label={title} title={false}>
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{title}</h2>
        <p className="mt-0.5 text-[14px] text-g-muted">{tr("Ticked dishes never come up. {n} ticked.", { n: String(picked.length) })}</p>
        <label className="mt-4 flex h-12 items-center gap-2 rounded-full bg-g-fill px-4">
          <Search size={17} className="text-g-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Find a dish")} className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-g-faint" />
        </label>
        <div className="mt-3 grid gap-1">
          {list.map((i) => {
            const on = picked.includes(i.id);
            return (
              <button
                key={i.id}
                type="button"
                onClick={() => {
                  haptic("tick");
                  onChange(on ? picked.filter((x) => x !== i.id) : [...picked, i.id]);
                }}
                className="press flex items-center gap-3 rounded-[18px] px-2.5 py-2.5 text-left"
              >
                <Tick on={on} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{dish(i.name)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}
