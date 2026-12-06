import { askCloud } from "./yan-cloud";

/*
 * «Создать Яном» in the quest editor (ADR-036): the owner says what they want
 * in their own words ("продать 20 пицц маргарита за неделю, командой, бонус
 * 100 тысяч") and Yan fills the editor. The cloud brain reads it first; when it
 * is not there (offline, no key), a small parser on the device does the same
 * for the usual phrasings, so the button always works. The owner still checks
 * the filled editor and publishes it: nothing goes live by itself.
 */

export type QuestGoal = "dishes" | "orders" | "revenue" | "guests";
export type QuestIdea = {
  title: string;
  goal: QuestGoal;
  /** The app's dish id, for a dish goal. */
  dish: string | null;
  target: number;
  mode: "solo" | "team" | "race";
  ends: "End of shift" | "End of week" | "End of month";
  repeat: "once" | "every shift" | "every week";
  xp: number;
  bonus: number;
  prize: string;
};
type Dish = { id: string; name: string };

const GOALS: QuestGoal[] = ["dishes", "orders", "revenue", "guests"];
const ENDS = ["End of shift", "End of week", "End of month"] as const;
const REPEATS = ["once", "every shift", "every week"] as const;
const roundXp = (n: number) => Math.min(1000, Math.max(50, Math.round(n / 50) * 50));

/** The dish the words name: the whole name first, then most of its long words. */
export function findDish(text: string, dishes: Dish[]): Dish | null {
  const t = text.toLowerCase();
  const whole = dishes.filter((d) => d.name && t.includes(d.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length);
  if (whole[0]) return whole[0];
  let best: { d: Dish; score: number } | null = null;
  for (const d of dishes) {
    const words = d.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);
    if (!words.length) continue;
    // A stem is enough: "пиццу маргариту" still finds "Пицца Маргарита".
    const hit = words.filter((w) => t.includes(w.slice(0, Math.max(4, w.length - 2)))).length;
    const score = hit / words.length;
    if (hit && score >= 0.5 && (!best || score > best.score)) best = { d, score };
  }
  return best?.d ?? null;
}

/** The on-device reading: numbers, the dish, who plays, until when. */
export function parseQuest(text: string, dishes: Dish[]): QuestIdea {
  const t = text.toLowerCase();
  const dish = findDish(t, dishes);
  const goal: QuestGoal = /выручк|касс|оборот|revenue|takings|doanh thu/.test(t)
    ? "revenue"
    : /гост|guest|khách/.test(t)
      ? "guests"
      : /чек|сч[её]т|заказ|bill|order|hóa đơn|đơn/.test(t) && !dish
        ? "orders"
        : "dishes";
  // Money: "100 тысяч", "100k", "100 000"; the first other number is the target.
  let bonus = 0;
  const money = t.match(/(\d[\d\s]*)\s*(тыс|k\b|к\b|nghìn|ngàn)/);
  if (money) bonus = Number(money[1]!.replace(/\s/g, "")) * 1000;
  const big = t.match(/(?:бонус|bonus|thưởng)\D{0,12}(\d[\d\s]{3,})/);
  if (!bonus && big) bonus = Number(big[1]!.replace(/\s/g, ""));
  const rest = money ? t.replace(money[0], " ") : t;
  const nums = [...rest.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
  const xpM = rest.match(/(\d+)\s*(xp|опыт)/);
  const target = Math.max(1, Math.round(nums.find((n) => !xpM || n !== Number(xpM[1])) ?? (goal === "revenue" ? 10_000_000 : 20)));
  const mode = /команд|вместе|всей|team|together|nhóm|cả đội/.test(t) ? "team" : /гонк|первы|кто быстр|race|first|đua/.test(t) ? "race" : "solo";
  const ends = /месяц|month|tháng/.test(t) ? "End of month" : /недел|week|tuần/.test(t) ? "End of week" : "End of shift";
  const repeat = /кажд\S* смен|every shift|mỗi ca/.test(t) ? "every shift" : /кажд\S* недел|every week|mỗi tuần/.test(t) ? "every week" : "once";
  const prize = /выходн|day off|ngày nghỉ/.test(t) ? "Day off" : /ужин|dinner|bữa tối/.test(t) ? "Dinner for two" : "";
  const title = dish ? dish.name : goal === "revenue" ? "Big takings" : goal === "guests" ? "Full house" : goal === "orders" ? "Bill rush" : "Dish rush";
  return {
    title,
    goal,
    dish: goal === "dishes" ? (dish?.id ?? null) : null,
    target,
    mode,
    ends,
    repeat,
    xp: xpM ? roundXp(Number(xpM[1])) : roundXp(goal === "revenue" ? 300 : target * 10),
    bonus,
    prize,
  };
}

/** Yan reads the request; the cloud first, the device parser when it is away. */
export async function draftQuest(text: string, dishes: Dish[], lang: "ru" | "vi" | "en"): Promise<QuestIdea> {
  const local = parseQuest(text, dishes);
  const reply = await askCloud({
    role: "owner",
    lang,
    q:
      "Turn this owner's request into one staff quest. Reply with JSON only, no other text: " +
      '{"title": short catchy name in the request\'s language, "goal": "dishes"|"orders"|"revenue"|"guests", ' +
      '"dish": the dish id from the list or null, "target": number, "mode": "solo"|"team"|"race", ' +
      '"ends": "End of shift"|"End of week"|"End of month", "repeat": "once"|"every shift"|"every week", ' +
      '"xp": 50-1000, "bonus": money in VND (0 if none), "prize": text or ""}.\nRequest: ' +
      text,
    history: [],
    context: `Dishes (id: name):\n${dishes.map((d) => `${d.id}: ${d.name}`).join("\n")}`,
    timeoutMs: 12000,
  });
  const raw = reply?.text.match(/\{[\s\S]*\}/)?.[0];
  if (!raw) return local;
  try {
    const j = JSON.parse(raw) as Partial<Record<keyof QuestIdea, unknown>>;
    const goal = GOALS.includes(j.goal as QuestGoal) ? (j.goal as QuestGoal) : local.goal;
    const dish = typeof j.dish === "string" && dishes.some((d) => d.id === j.dish) ? j.dish : local.dish;
    return {
      title: typeof j.title === "string" && j.title.trim() ? j.title.trim().slice(0, 60) : local.title,
      goal,
      dish: goal === "dishes" ? dish : null,
      target: Number(j.target) > 0 ? Math.round(Number(j.target)) : local.target,
      mode: j.mode === "team" || j.mode === "race" || j.mode === "solo" ? j.mode : local.mode,
      ends: ENDS.includes(j.ends as QuestIdea["ends"]) ? (j.ends as QuestIdea["ends"]) : local.ends,
      repeat: REPEATS.includes(j.repeat as QuestIdea["repeat"]) ? (j.repeat as QuestIdea["repeat"]) : local.repeat,
      xp: Number(j.xp) > 0 ? roundXp(Number(j.xp)) : local.xp,
      bonus: Number(j.bonus) >= 0 ? Math.round(Number(j.bonus)) : local.bonus,
      prize: typeof j.prize === "string" ? j.prize.slice(0, 40) : local.prize,
    };
  } catch {
    return local;
  }
}

/** When a quest's period ends, as an ISO time (the venue's day ends at midnight). */
export function endsAt(ends: QuestIdea["ends"], now = new Date()) {
  const d = new Date(now);
  d.setHours(23, 59, 0, 0);
  if (ends === "End of week") d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  if (ends === "End of month") d.setMonth(d.getMonth() + 1, 0);
  return d.toISOString();
}
