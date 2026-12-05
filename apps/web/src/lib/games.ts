"use client";

import type { Menu, MenuItem } from "@yanyin/domain";
import { createStore } from "./store";

/*
 * The venue's guest games and builders (ADR-033): what the owner turned on,
 * which dishes the roulette and the mystery dish may pick, which pizzas go
 * into halves, and which options (hookah flavours, toppings, syrups) are
 * hidden in the builders. Saved in locations.settings.games; every guest
 * phone pulls it with the menu (lib/venue-sync.ts).
 */

export type Games = {
  roulette: { on: boolean; exclude: string[] };
  mystery: { on: boolean; exclude: string[] };
  /** options: the halves allowed (option ids); empty means every pizza. */
  halves: { on: boolean; options: string[] };
  /** on: the pizza and drink builders; hidden: option ids hidden in every builder and hookah. */
  builders: { on: boolean; hidden: string[] };
};

export const DEFAULT_GAMES: Games = {
  roulette: { on: true, exclude: [] },
  mystery: { on: true, exclude: [] },
  halves: { on: true, options: [] },
  builders: { on: true, hidden: [] },
};

/** Any stored shape (old, partial, broken) becomes a full one. */
export function normGames(x: unknown): Games {
  const g = (x && typeof x === "object" ? x : {}) as Partial<Record<keyof Games, Record<string, unknown>>>;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string").slice(0, 500) : []);
  const on = (v: unknown) => v !== false;
  return {
    roulette: { on: on(g.roulette?.on), exclude: ids(g.roulette?.exclude) },
    mystery: { on: on(g.mystery?.on), exclude: ids(g.mystery?.exclude) },
    halves: { on: on(g.halves?.on), options: ids(g.halves?.options) },
    builders: { on: on(g.builders?.on), hidden: ids(g.builders?.hidden) },
  };
}

const stores = new Map<string, ReturnType<typeof createStore<Games>>>();
export const gamesStore = (slug: string) => {
  let s = stores.get(slug);
  if (!s) {
    s = createStore<Games>(`yanyin:games:${slug}`, DEFAULT_GAMES);
    stores.set(slug, s);
  }
  return s;
};
export const useGames = (slug: string) => normGames(gamesStore(slug).use());

const isBuilder = (i: MenuItem) => i.builder === "pizza" || i.builder === "drink";

/**
 * The menu as the guest sees it with the games settings: hidden builder
 * options gone, halves limited to the allowed pizzas, builders and halves
 * removed when turned off. Required groups keep at least one option.
 */
export function applyGames(menu: Menu, g: Games): Menu {
  const hidden = new Set(g.builders.hidden);
  const allowed = new Set(g.halves.options);
  if (!hidden.size && !allowed.size && g.builders.on && g.halves.on) return menu;
  const categories = menu.categories
    .map((c) => ({
      ...c,
      items: c.items
        .filter((i) => (i.builder === "halves" ? g.halves.on : isBuilder(i) ? g.builders.on : true))
        .map((i) => {
          if (!i.modifierGroups.length) return i;
          const modifierGroups = i.modifierGroups.map((gr) => {
            let options = gr.options.filter((o) => !hidden.has(o.id));
            if (i.builder === "halves" && allowed.size) options = options.filter((o) => allowed.has(o.id));
            if (!options.length) options = gr.options.slice(0, 1);
            if (options.length === gr.options.length) return gr;
            const def = options.some((o) => o.id === gr.defaultOptionId) ? gr.defaultOptionId : options[0]?.id;
            return { ...gr, options, defaultOptionId: def };
          });
          return modifierGroups.every((x, k) => x === i.modifierGroups[k]) ? i : { ...i, modifierGroups };
        }),
    }))
    .filter((c) => c.items.length);
  return { ...menu, categories };
}

/** The menu a game may pick from: excluded dishes out. */
export function gamePool(menu: Menu, exclude: string[]): Menu {
  if (!exclude.length) return menu;
  const out = new Set(exclude);
  return {
    ...menu,
    categories: menu.categories.map((c) => ({ ...c, items: c.items.filter((i) => !out.has(i.id)) })).filter((c) => c.items.length),
  };
}
