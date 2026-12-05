import { createStore } from "./store";
import { RECIPES, STOCK, type StockItem } from "./demo-stock";

/*
 * Tech cards (техкарты): what one portion of a dish takes from stock, its
 * yield and the steps. Every sale writes the card off the stock (backend);
 * the cost of the card is the dish's cost price for margins and reports.
 */

export type TechLine = { item: string; qty: number };
export type TechCard = {
  lines: TechLine[];
  portion: number;
  /** How to cook it, written by hand by the chef or the brand barista. */
  steps: string;
  minutes: number;
  /** Who last wrote the method and when ("@chef_dima", "3 Dec"). */
  stepsBy?: string;
  stepsAt?: string;
  /** Plating photos the kitchen adds next to the menu photos. */
  photos?: string[];
};

/** The method for the seed dishes, as a chef would write it. */
const SEED_STEPS: Record<string, string> = {
  "caesar salad with chicken":
    "1. Tear the romaine by hand, dry it, chill the bowl.\n2. Slice the grilled chicken breast warm, 1 cm.\n3. Toss the leaves with 30 ml of dressing, add the croutons last so they stay crisp.\n4. Plate: leaves, chicken on top, cherry tomato halves, parmesan shaved over, the rest of the dressing on the side.",
  "caesar salad with shrimps":
    "1. Tear the romaine by hand, dry it, chill the bowl.\n2. Sear the shrimp 1 min a side, salt, a squeeze of lemon.\n3. Toss the leaves with 30 ml of dressing, croutons last.\n4. Plate: leaves, shrimp on top, parmesan shaved over, lemon wedge.",
  "samarkand plov":
    "1. Zirvak from the prep: heat, check the salt.\n2. Rice washed until the water is clear, laid flat over the zirvak, water 1.5 cm above.\n3. High heat until the water is gone, then a dome, holes to the bottom, lid, low heat 25 min.\n4. Serve: rice first, meat and carrot on top, a quail egg and garlic head on the side.",
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

export const techStore = createStore<Record<string, TechCard>>(
  "yanyin:techcards",
  {}, { sync: "venue" }
);

/** The saved card, else the seed recipe by the dish's English name, else an empty card. */
export function techCardFor(
  id: string,
  enName: string | undefined,
  saved: Record<string, TechCard>,
): TechCard {
  if (saved[id]) return saved[id];
  const name = norm(enName ?? "");
  // Match the recipe by the dish's name; never guess ingredients from the shelf.
  const r = RECIPES.find((x) => norm(x.dish) === name);
  if (!r) return { lines: [], portion: 0, steps: SEED_STEPS[name] ?? "", minutes: 10 };
  const lines = r.uses.map(([item, qty]) => ({ item, qty }));
  return {
    lines,
    portion: Math.round(lines.reduce((n, l) => n + (stockOf(l.item)?.unit === "pcs" ? 0 : l.qty * 1000), 0) * 0.9),
    steps: SEED_STEPS[name] ?? "",
    stepsBy: SEED_STEPS[name] ? "@chef_dima" : undefined,
    minutes: 12,
  };
}

export const stockOf = (id: string) =>
  STOCK.find((s) => s.id === id) as StockItem;
export const cardCost = (c: TechCard) =>
  Math.round(
    c.lines.reduce((n, l) => n + (stockOf(l.item)?.cost ?? 0) * l.qty, 0),
  );
/** Quantity as people read it: grams and millilitres for small amounts. */
export const qtyLabel = (
  qty: number,
  unit: string,
  tr: (s: string) => string,
) =>
  unit === "kg"
    ? `${Math.round(qty * 1000)} ${tr("g")}`
    : unit === "l"
      ? `${Math.round(qty * 1000)} ${tr("ml")}`
      : `${qty} ${tr("pcs")}`;
