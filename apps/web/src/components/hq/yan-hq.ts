import type { MenuItem } from "@yanyin/domain";
import type { FindItem } from "@/components/system/Kit";
import type { ClosedOrder, FloorTable } from "@/lib/demo-floor";
import { saveStopList } from "@/lib/stoplist";
import { postNews } from "@/lib/news";
import { promosStore, logAction } from "@/lib/demo-settings";
import { STOCK, stockStore, purchasesStore, daysLeft, suggestQty } from "@/lib/demo-stock";
import { invitesStore } from "@/lib/demo-hr";
import { badgeStore, liveStore, QUEST_OPEN, recount, type BadgeRule, type GameBadge, type LiveQuest, type QuestOpen, type Tier } from "@/lib/demo-game";
import type { CloudCommand } from "@/lib/yan-cloud";
import { menuEdits } from "@/lib/menu-edits";
import { LIVE } from "@/lib/live";
import { saveQuest } from "@/lib/live-ops";
import { endsAt as questEnds } from "@/lib/yan-quest";
import { venueInsightText } from "./YanIdeas";
import { salesByDayText } from "@/lib/live-sales";
import { alertLines, financeLive } from "@/lib/live-finance";
import { gamesStore, normGames, type Games } from "@/lib/games";
import { OPEN_RE, bestFind, change, low, stems, tail, type AgentReply, type RunResult, type YanAgent } from "@/lib/yan-agent";

type Tr = (en: string, v?: Record<string, string | number>) => string;

const GAME_NAME: Record<keyof Games, string> = { roulette: "Food roulette", mystery: "Mystery dish", halves: "Pizza from halves", builders: "Builders" };

/** Everyone on the team, for "@all" posts. */
type Mate = { id: string; name: string; handle: string };


/* ------------------------------------------------- Quests and badges from words */

/** All numbers in a query; money ones ("100к", "50k", "200 000", "100 тыс") separately. */
function numbers(q: string) {
  const money: number[] = [];
  const plain: number[] = [];
  let xp: number | null = null;
  for (const m of q.matchAll(/(\d[\d\s]*\d|\d)\s*(к|k|тыс\p{L}*|000|₫|đ|донг\p{L}*|xp|опыт\p{L}*)?/giu)) {
    const n = Number(m[1]!.replace(/\s/g, ""));
    const u = (m[2] ?? "").toLowerCase();
    if (/^(xp|опыт)/.test(u)) xp = n;
    else if (/^(к|k|тыс)/.test(u)) money.push(n * 1000);
    else if (u === "000" || n >= 10000) money.push(u === "000" ? n * 1000 : n);
    else if (/^(₫|đ|донг)/.test(u)) money.push(n);
    else plain.push(n);
  }
  return { money, plain, xp };
}
const quoted = (q: string) => q.match(/[«"“']([^»"”']{3,40})[»"”']/)?.[1]?.trim();

type QuestDraft = Pick<LiveQuest, "title" | "mode" | "target" | "ends" | "xp" | "bonus" | "open" | "prize"> & { goal: "dishes" | "orders" | "reviews" | "speed" | "upsells" | "checklists" | "ontime" | "revenue" | "guests"; dish?: string };
type BadgeDraft = Pick<GameBadge, "name" | "text" | "tier" | "icon" | "rule">;
const GOAL_UNIT: Record<QuestDraft["goal"], string> = { dishes: "dishes", orders: "orders", reviews: "reviews", speed: "tickets", upsells: "upsells", checklists: "checklists", ontime: "shifts", revenue: "₫", guests: "guests" };
const GOAL_NAME: Record<QuestDraft["goal"], string> = { dishes: "Sell dishes", orders: "Serve orders", reviews: "5-star reviews", speed: "Fast tickets", upsells: "Upsells", checklists: "Clean checklists", ontime: "On time to shift", revenue: "Takings", guests: "Guests" };
const enc = (o: unknown) => encodeURIComponent(JSON.stringify(o));
const dec = <T,>(s: string): T | null => {
  try {
    return JSON.parse(decodeURIComponent(s)) as T;
  } catch {
    return null;
  }
};

/**
 * Yan for the venue owner and admin (docs/13, hq tools). Finds and opens any
 * section, person or action; reads sales, dishes and stock; advises; puts
 * dishes on and off the stop-list, switches and drafts promos, drafts purchase
 * orders, posts to the team and invites people. Money figures stay with the owner.
 */
export function hqAgent(d: {
  tr: Tr;
  owner: boolean;
  items: MenuItem[];
  dish: (n: MenuItem["name"]) => string;
  money: (n: number) => string;
  tables: FloorTable[];
  history: ClosedOrder[];
  stop: string[];
  team: Mate[];
  me: string;
  find: FindItem[];
  /** The venue whose menu and games Yan changes. */
  slug: string;
}): YanAgent {
  const { tr, items, dish, money, history } = d;
  const who = `Yan · ${d.owner ? "owner" : "admin"}`;
  const byId = (id: string) => items.find((i) => i.id === id);

  /** Sold today per dish, from closed bills and what is on open tables. */
  const sold = () => {
    const n: Record<string, number> = {};
    for (const o of history) for (const l of o.lines) n[l.itemId] = (n[l.itemId] ?? 0) + l.qty;
    for (const t of d.tables) for (const l of t.lines) n[l.itemId] = (n[l.itemId] ?? 0) + l.qty;
    return n;
  };
  /** A dish named in the query: the longest stem match wins. */
  const dishIn = (q: string) => {
    const ws = stems(q).filter((w) => !/^(стоп|stop|убер|сним|верн|постав|добав|remov|back|put|take|dừng|món)/.test(w));
    let best: { it: MenuItem; s: number } | null = null;
    for (const it of items) {
      const hay = low(Object.values(it.name).join(" "));
      const s = ws.reduce((n, w) => n + (hay.includes(w) ? w.length : 0), 0);
      if (s > (best?.s ?? 0)) best = { it, s };
    }
    return best && best.s >= 3 ? best.it : null;
  };
  const low3 = () =>
    STOCK.map((it) => ({ it, qty: stockStore.get()[it.id] ?? 0 }))
      .map((x) => ({ ...x, days: daysLeft(x.qty, x.it.perDay) }))
      .filter((x) => x.qty <= x.it.min || x.days < 2)
      .sort((a, b) => a.days - b.days);

  const help: AgentReply = {
    text: [
      tr("I am Yan, an agent inside the console. I act with your rights and every change goes to the journal."),
      tr("• Find and open: any section, person or action (“open stock”, “show Linh”)."),
      tr("• Analyse: today's sales, best and slow dishes, stock that runs out."),
      tr("• Advise: what to promote, what to order, what to put on the stop-list."),
      tr("• Change, after you confirm: stop-list, promos, purchase orders."),
      tr("• With two confirmations: posts to the team, invites."),
    ].join("\n"),
    next: [tr("How is today going?"), tr("What runs out?"), tr("What to promote?")],
  };

  const answer = (q: string): AgentReply | null => {
    const s = low(q);

    if (/what can you|умееш|что ты можешь|help|помощ|bạn làm được|giúp/.test(s)) return help;

    // Guest games: turn one on or off, keep a dish out of a game.
    const game: keyof Games | null = /рулет|roulette|vòng quay/.test(s) ? "roulette" : /сюрприз|мистер|mystery|загадоч|bí ẩn/.test(s) ? "mystery" : /половин|halves|nửa/.test(s) ? "halves" : /конструкт|builder/.test(s) ? "builders" : null;
    if (game) {
      const g = normGames(gamesStore(d.slug).get());
      const name = tr(GAME_NAME[game]);
      const it = game === "roulette" || game === "mystery" ? dishIn(q) : null;
      const out = /убер|исключ|без |не дава|не пред|remove|exclude|skip|bỏ/.test(s);
      const back = /верн|добав|включи .* в|allow|add .* back|thêm/.test(s);
      if (it && (out || back)) {
        const skipped = g[game as "roulette"].exclude.includes(it.id);
        if (out && !skipped)
          return { text: tr("{dish} will not come up in {game}.", { dish: dish(it.name), game: name }), acts: [{ cmd: `game-skip:${game}:${it.id}`, label: tr("Keep {dish} out of {game}", { dish: dish(it.name), game: name }), sub: tr("Guests see it within half a minute"), risk: "change" }] };
        if (back && skipped)
          return { text: tr("{dish} can come up in {game} again.", { dish: dish(it.name), game: name }), acts: [{ cmd: `game-allow:${game}:${it.id}`, label: tr("Let {dish} back into {game}", { dish: dish(it.name), game: name }), risk: "change" }] };
        return { text: skipped ? tr("{dish} is already kept out of {game}.", { dish: dish(it.name), game: name }) : tr("{dish} already takes part in {game}.", { dish: dish(it.name), game: name }) };
      }
      const off = /выключ|отключ|убер|спрят|turn off|disable|hide|tắt/.test(s);
      const on = /включ|верн|turn on|enable|show|bật/.test(s);
      if (off || on) {
        if (g[game].on === on) return { text: on ? tr("{game} is already on.", { game: name }) : tr("{game} is already off.", { game: name }) };
        return { text: on ? tr("Guests will see {game} again.", { game: name }) : tr("{game} disappears from the guest menu; settings stay.", { game: name }), acts: [{ cmd: `game:${game}:${on ? "on" : "off"}`, label: on ? tr("Turn {game} on", { game: name }) : tr("Turn {game} off", { game: name }), sub: tr("Guests see it within half a minute"), risk: "change" }] };
      }
      const skips = game === "roulette" || game === "mystery" ? g[game].exclude.map((id) => byId(id)).filter(Boolean).map((i) => dish(i!.name)) : [];
      return {
        text: [g[game].on ? tr("{game} is on.", { game: name }) : tr("{game} is off.", { game: name }), skips.length ? tr("Kept out: {list}.", { list: skips.join(", ") }) : ""].filter(Boolean).join(" "),
        acts: [{ cmd: "go:menu", label: tr("Open Menu → Games"), risk: "read" }],
        next: [g[game].on ? tr("Turn {game} off", { game: name }) : tr("Turn {game} on", { game: name })],
      };
    }

    // Menu: a new price, hide or show a dish.
    const priceMatch = /цен|стоим|price|giá|подним|снизь|сделай .* (\d)/.test(s);
    if (priceMatch) {
      const it = dishIn(q);
      const { money: m, plain } = numbers(q);
      const amount = m[0] ?? (plain[0] && plain[0] >= 1000 ? plain[0] : undefined);
      if (it && amount)
        return { text: tr("{dish}: {from} → {to}. Guests, waiters and the bill see the new price within half a minute.", { dish: dish(it.name), from: money(it.price), to: money(amount) }), acts: [{ cmd: `price:${it.id}:${amount}`, label: tr("Set {dish} to {to}", { dish: dish(it.name), to: money(amount) }), sub: tr("The old price goes to the price history"), risk: "change" }] };
      if (it) return { text: tr("{dish} costs {p}. Say the new price, e.g. “{dish} 120k”.", { dish: dish(it.name), p: money(it.price) }) };
    }
    if (/скрой|спрячь|убери из меню|hide|ẩn/.test(s) || /покажи снова|верни в меню|unhide|show again/.test(s)) {
      const it = dishIn(q);
      if (it) {
        const hide = /скрой|спрячь|убери|hide|ẩn/.test(s);
        return { text: hide ? tr("{dish} leaves the guest menu and the waiters' picker; nothing is deleted.", { dish: dish(it.name) }) : tr("{dish} comes back to the menu.", { dish: dish(it.name) }), acts: [{ cmd: `${hide ? "hide" : "show"}:${it.id}`, label: hide ? tr("Hide {dish}", { dish: dish(it.name) }) : tr("Show {dish}", { dish: dish(it.name) }), risk: "change" }] };
      }
    }

    // Stop-list: put on, take off, or show.
    if (/стоп|stop|hết món|dừng/.test(s)) {
      const it = dishIn(q);
      const off = /убер|сним|верн|remove|take off|back|bỏ|mở lại/.test(s);
      if (it) {
        const on = d.stop.includes(it.id);
        if (off || on)
          return on
            ? { text: tr("{dish} is on the stop-list now. Take it off so guests and waiters see it again?", { dish: dish(it.name) }), acts: [{ cmd: `stop-off:${it.id}`, label: tr("Take {dish} off the stop-list", { dish: dish(it.name) }), sub: tr("Guests and waiters see it at once"), risk: "change" }] }
            : { text: tr("{dish} is not on the stop-list.", { dish: dish(it.name) }) };
        return { text: tr("I will hide {dish} from the guest menu and the waiters' picker until you take it off.", { dish: dish(it.name) }), acts: [{ cmd: `stop-on:${it.id}`, label: tr("Put {dish} on the stop-list", { dish: dish(it.name) }), sub: tr("Hidden from guests and waiters at once"), risk: "change" }] };
      }
      const now = d.stop.map(byId).filter(Boolean) as MenuItem[];
      return {
        text: now.length ? tr("On the stop-list now: {list}.", { list: now.map((i) => dish(i.name)).join(", ") }) : tr("The stop-list is empty. Name a dish and I will put it there."),
        acts: [{ cmd: "go:menu", label: tr("Open the menu"), risk: "read" }],
        next: [tr("What runs out?")],
      };
    }

    // "Open …" with a findable target wins over analysis.
    const opened = OPEN_RE.test(s) ? bestFind(q, d.find) : null;
    if (opened)
      return { text: tr("Found it: {x}.", { x: opened.label }), acts: [{ cmd: `find:${opened.id}`, label: tr("Open {x}", { x: opened.label }), sub: opened.sub ?? opened.group, risk: "read" }] };

    // Stock: what runs out, with a purchase order draft.
    if (/stock|склад|законч|заканч|кончает|закуп|run(s)? out|order more|kho|hết hàng|nhập hàng/.test(s)) {
      const l = low3();
      if (!l.length) return { text: tr("Stock is fine: everything lasts at least two more days."), acts: [{ cmd: "go:stock", label: tr("Open stock"), risk: "read" }] };
      return {
        text: tr("{n} item runs low. I can draft a purchase order for five days ahead; you check it and send it.|{n} items run low. I can draft a purchase order for five days ahead; you check it and send it.", { n: l.length }),
        facts: l.slice(0, 4).map((x) => ({ label: tr(x.it.name), value: x.days < 1 ? tr("ends today") : tr("{n} day left|{n} days left", { n: Math.floor(x.days) }), tone: x.days < 1 ? "bad" : "warn" })),
        acts: [
          { cmd: "po", label: tr("Draft a purchase order"), sub: l.slice(0, 3).map((x) => `${tr(x.it.name)} ${suggestQty(x.it, x.qty)} ${x.it.unit}`).join(" · "), risk: "change" },
          { cmd: "go:stock", label: tr("Open stock"), risk: "read" },
        ],
      };
    }

    // Promote: slow dishes and a promo draft.
    if (/promot|продвин|акци|promo|скидк|khuyến mãi|quảng bá|đẩy/.test(s)) {
      const toggle = promosStore.get().find((p) => s.includes(low(p.name)) || stems(p.name).some((w) => s.includes(w)));
      if (toggle && /вкл|выкл|включ|выключ|turn|switch|on\b|off\b|bật|tắt/.test(s)) {
        const on = /выкл|off\b|tắt|stop/.test(s) ? false : !/вкл|включ|turn on|bật/.test(s) ? !toggle.on : true;
        return { text: on ? tr("“{p}” starts working right away, by its schedule.", { p: tr(toggle.name) }) : tr("“{p}” stops until you switch it back on.", { p: tr(toggle.name) }), acts: [{ cmd: `promo:${toggle.id}:${on ? 1 : 0}`, label: on ? tr("Switch on “{p}”", { p: tr(toggle.name) }) : tr("Switch off “{p}”", { p: tr(toggle.name) }), risk: "change" }] };
      }
      const n = sold();
      const slow = items.filter((i) => !d.stop.includes(i.id) && i.price > 0).sort((a, b) => (n[a.id] ?? 0) - (n[b.id] ?? 0)).slice(0, 2);
      const pick = slow[0];
      return {
        text:
          tr("Today these sell least: {list}.", { list: slow.map((i) => `${dish(i.name)} (${n[i.id] ?? 0})`).join(", ") }) +
          " " +
          (pick ? tr("My advice: a quiet-hours offer, −15% on {dish} from 15:00 to 17:00, and ask the waiters to offer it with drinks.", { dish: dish(pick.name) }) : ""),
        facts: promosStore.get().map((p) => ({ label: tr(p.name), value: p.on ? tr("Switched on") : tr("Switched off"), tone: p.on ? "good" : undefined })),
        acts: pick ? [{ cmd: `promo-new:${pick.id}`, label: tr("Create the offer for {dish}", { dish: dish(pick.name) }), sub: tr("−15% · 15:00–17:00 · every day · starts switched off"), risk: "change" }] : [],
        next: [tr("Write to the team")],
      };
    }

    // Post to the team: a mailing, so two confirmations.
    if (/напиши команд|сообщи команд|объяв|write to the team|tell the team|post to|announce|nhắn cả|thông báo/.test(s)) {
      const text = tail(q, /(напиши команде|сообщи команде|объявление|write to the team|tell the team|announce|thông báo)/i);
      if (!text) return { text: tr("What should I write? For example: “write to the team: briefing at 17:00 by the bar”.") };
      return { text: tr("I will post this to everyone on the team, from you:"), facts: [{ label: "@all", value: text }], acts: [{ cmd: `post:${encodeURIComponent(text)}`, label: tr("Post to the whole team"), sub: tr("{n} people get a notification", { n: d.team.length - 1 }), risk: "critical" }] };
    }

    // Invite: access, so two confirmations.
    if (/пригласи|invite|mời/.test(s)) {
      const phone = q.match(/\+?\d[\d\s-]{7,}/)?.[0]?.trim() ?? "";
      const role = /повар|cook|đầu bếp/.test(s) ? "cook" : /бармен|bar/.test(s) ? "bartender" : "waiter";
      const name = q.replace(/\+?\d[\d\s-]{7,}/, "").replace(/пригласи|invite|mời|официант\p{L}*|повар\p{L}*|бармен\p{L}*|waiter|cook|bartender|phục vụ|đầu bếp|pha chế/giu, "").replace(/[,:]/g, " ").trim().split(/\s+/)[0] ?? "";
      if (!name) return { text: tr("Who should I invite? For example: “invite waiter Anna +84 905 000 111”."), acts: [{ cmd: "go:team", label: tr("Open the team"), risk: "read" }] };
      return { text: tr("I will send an invite. The person signs in with the code and lands in the team with this role."), facts: [{ label: tr("Name"), value: name }, { label: tr("Role"), value: tr(role) }, { label: tr("Phone"), value: phone || "—" }], acts: [{ cmd: `invite:${encodeURIComponent(name)}:${role}:${encodeURIComponent(phone)}`, label: tr("Send the invite"), sub: tr("Gives access to the venue"), risk: "critical" }] };
    }

    // Quests: Yan drafts one from plain words; the admin confirms. Nobody is assigned: people take it up.
    if (/квест|quest|nhiệm vụ|челлендж|challenge/.test(s) && !/badge|бейдж|значок|ачивк|huy hiệu/.test(s)) {
      const it = dishIn(q);
      const goal: QuestDraft["goal"] = /отзыв|review|đánh giá|звезд|star/.test(s) ? "reviews" : /быстр|fast|скорост|nhanh/.test(s) ? "speed" : /допрод|upsell|bán thêm/.test(s) ? "upsells" : /чек-?лист|checklist/.test(s) ? "checklists" : /вовремя|опозд|on time|đúng giờ/.test(s) ? "ontime" : it ? "dishes" : /заказ|order|đơn/.test(s) ? "orders" : "dishes";
      const n = numbers(q);
      const target = n.plain.find((x) => x > 0 && x < 1000) ?? (goal === "reviews" ? 5 : 10);
      const ends = /недел|week|tuần/.test(s) ? "End of week" : /месяц|month|tháng/.test(s) ? "End of month" : "End of shift";
      const mode: LiveQuest["mode"] = /команд|team|cả đội|вместе|together/.test(s) ? "team" : /гонк|race|перв|first|đua/.test(s) ? "race" : "solo";
      const open: QuestOpen = /кухн|kitchen|повар|bếp/.test(s) ? "kitchen" : /бар(?!ан)|bar\b|pha chế/.test(s) ? "bar" : /зал|hall|официант|waiter|sảnh|phục vụ/.test(s) ? "hall" : "all";
      const prize = /выходн|day off|ngày nghỉ/.test(s) ? "Day off" : /ужин|dinner|bữa tối/.test(s) ? "Dinner for two" : undefined;
      const dishName = goal === "dishes" && it ? dish(it.name) : undefined;
      const title = quoted(q) ?? (dishName ? tr("{dish} challenge", { dish: dishName }) : tr(GOAL_NAME[goal]));
      const draft: QuestDraft = { title, goal, dish: it && goal === "dishes" ? it.id : undefined, mode, target, ends, xp: n.xp ?? 150, bonus: n.money[0], open, prize };
      return {
        text: tr("Here is the quest. It appears for {who}, and each person decides whether to take it.", { who: tr(QUEST_OPEN[open]).toLowerCase() }),
        facts: [
          { label: tr("Name"), value: title },
          { label: tr("Goal"), value: `${dishName ?? tr(GOAL_NAME[goal])} · ${target} ${tr(GOAL_UNIT[goal])}` },
          { label: tr("Format"), value: tr(mode === "solo" ? "Solo" : mode === "team" ? "Team" : "Race") },
          { label: tr("Until"), value: tr(ends) },
          { label: tr("Reward"), value: [`+${draft.xp} XP`, draft.bonus ? money(draft.bonus) : "", prize ? tr(prize) : ""].filter(Boolean).join(" · "), tone: "good" },
        ],
        acts: [
          { cmd: `quest-new:${enc(draft)}`, label: tr("Publish the quest"), sub: tr("Shows on the team's quest board at once"), risk: "change" },
          { cmd: "go:quests", label: tr("Open quests to adjust"), risk: "read" },
        ],
        next: [tr("Make it a team quest"), tr("Add a day off as the prize")],
      };
    }

    // Badges: an achievement people earn by a rule, or one the admin awards by hand.
    if (/badge|бейдж|значок|ачивк|достижени|huy hiệu/.test(s) && /созда|сдела|нов|добав|придума|create|make|new|add|tạo/.test(s)) {
      const n = numbers(q);
      const target = n.plain.find((x) => x > 0 && x < 10000) ?? 10;
      const metric: Extract<BadgeRule, { kind: "count" }>["metric"] | null = /допрод|upsell|bán thêm/.test(s) ? "upsells" : /быстр|fast|nhanh/.test(s) ? "fast_tickets" : /отзыв|review|звезд|star|đánh giá/.test(s) ? "five_stars" : /чек-?лист|checklist/.test(s) ? "checklists_clean" : /смен|shift|ca làm/.test(s) ? "shifts" : /блюд|dish|продаж|sell|món/.test(s) ? "dishes" : null;
      const period = /за смен|per shift|in a shift|trong ca/.test(s) ? "shift" : /недел|week|tuần/.test(s) ? "week" : "ever";
      const tier: Tier = /бронз|bronze|đồng/.test(s) ? "bronze" : /серебр|silver|bạc/.test(s) ? "silver" : /сапфир|sapphire/.test(s) ? "sapphire" : /алмаз|бриллиант|diamond|kim cương/.test(s) ? "diamond" : "gold";
      const icon = metric === "upsells" ? "crown" : metric === "fast_tickets" ? "zap" : metric === "five_stars" ? "star" : metric === "checklists_clean" ? "shield" : metric === "shifts" ? "flame" : metric === "dishes" ? "target" : "heart";
      const name = quoted(q) ?? tr(metric === "upsells" ? "Upsell master" : metric === "fast_tickets" ? "Quick hands" : metric === "five_stars" ? "Guest favourite" : metric === "checklists_clean" ? "Clean closer" : metric === "shifts" ? "Iron shift" : metric === "dishes" ? "Top seller" : "Team spirit");
      const rule: BadgeRule = metric ? { kind: "count", metric, target, period } : { kind: "manual" };
      const how = metric ? tr("{n} {what} {when}", { n: target, what: tr(metric === "upsells" ? "upsells" : metric === "fast_tickets" ? "tickets under a minute" : metric === "five_stars" ? "five-star reviews" : metric === "checklists_clean" ? "clean closing checklists" : metric === "shifts" ? "shifts" : "dishes sold"), when: tr(period === "shift" ? "in one shift" : period === "week" ? "in a week" : "in total") }) : tr("Awarded by the admin by hand");
      const draft: BadgeDraft = { name, text: how, tier, icon, rule };
      return {
        text: tr("Here is the badge. People earn it themselves when they reach the rule; nobody is made to chase it."),
        facts: [
          { label: tr("Name"), value: name },
          { label: tr("How to earn"), value: how },
          { label: tr("Tier"), value: tr(tier[0]!.toUpperCase() + tier.slice(1)) },
        ],
        acts: [
          { cmd: `badge-new:${enc(draft)}`, label: tr("Create the badge"), sub: tr("The team sees it in their collection"), risk: "change" },
          { cmd: "go:quests", label: tr("Open badges to adjust"), risk: "read" },
        ],
      };
    }

    // Analysis: today, sales, best dishes, a report.
    if (/today|сегодня|выручк|продаж|sales|итог|отч[её]т|report|doanh thu|hôm nay|báo cáo|лучш|best|top|хит/.test(s)) {
      const n = sold();
      const top = Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, k]) => (byId(id) ? `${dish(byId(id)!.name)} ×${k}` : "")).filter(Boolean);
      const taken = history.reduce((x, o) => x + o.subtotal, 0);
      const guests = history.reduce((x, o) => x + o.guests, 0);
      const busy = d.tables.filter((t) => t.status !== "free" && t.status !== "reserved").length;
      const facts = [
        ...(d.owner ? [{ label: tr("Taken"), value: money(taken), tone: "good" as const }, { label: tr("Average bill"), value: history.length ? money(Math.round(taken / history.length)) : "—" }] : []),
        { label: tr("Closed bills"), value: String(history.length) },
        { label: tr("Guests"), value: String(guests) },
        { label: tr("Open tables"), value: String(busy) },
        { label: tr("Waiting for the bill"), value: String(d.tables.filter((t) => t.status === "bill").length), tone: "warn" as const },
      ];
      const l = low3();
      return {
        text: [
          tr("Here is today so far."),
          top.length ? tr("Best sellers: {list}.", { list: top.join(", ") }) : "",
          l.length ? tr("Watch the stock: {list} runs low.", { list: l.slice(0, 2).map((x) => tr(x.it.name)).join(", ") }) : "",
          d.owner ? "" : tr("Money figures are in the owner's reports."),
        ].filter(Boolean).join("\n"),
        facts,
        acts: d.owner ? [{ cmd: "go:reports", label: tr("Open reports"), risk: "read" }] : [{ cmd: "go:orders", label: tr("Open orders and bills"), risk: "read" }],
        next: [tr("What to promote?"), tr("What runs out?")],
      };
    }

    // Find and open anything findable.
    const hit = bestFind(q, d.find);
    if (hit && (OPEN_RE.test(s) || stems(q).length <= 3))
      return { text: tr("Found it: {x}.", { x: hit.label }), acts: [{ cmd: `find:${hit.id}`, label: tr("Open {x}", { x: hit.label }), sub: hit.sub ?? hit.group, risk: "read" }] };
    return null;
  };

  const run = (cmd: string): RunResult | null => {
    const r = exec(cmd);
    const u = r?.undo;
    if (r && u) r.undo = () => (u(), logAction("settings", "Undone: {c} · via Yan", false, who, { c: cmd.split(":")[0]! }));
    return r;
  };
  const exec = (cmd: string): RunResult | null => {
    const [k, a = "", b = "", c = ""] = cmd.split(":");
    if (k === "find" || k === "go") {
      const id = cmd.slice(k.length + 1);
      const it = d.find.find((x) => x.id === id);
      if (!it) return null;
      it.onPick();
      return { done: tr("Opened"), close: true };
    }
    if (k === "game" && (a in GAME_NAME)) {
      const key = a as keyof Games;
      const on = b === "on";
      const undo = change(gamesStore(d.slug), (cur) => {
        const g = normGames(cur);
        return { ...g, [key]: { ...g[key], on } };
      });
      logAction("menu", on ? "Game «{g}» on · via Yan" : "Game «{g}» off · via Yan", false, who, { g: GAME_NAME[key] });
      return { done: on ? tr("{game} is on", { game: tr(GAME_NAME[key]) }) : tr("{game} is off", { game: tr(GAME_NAME[key]) }), undo };
    }
    if ((k === "game-skip" || k === "game-allow") && (a === "roulette" || a === "mystery")) {
      const it = byId(b);
      if (!it) return null;
      const undo = change(gamesStore(d.slug), (cur) => {
        const g = normGames(cur);
        const ex = g[a].exclude.filter((x) => x !== b);
        return { ...g, [a]: { ...g[a], exclude: k === "game-skip" ? [...ex, b] : ex } };
      });
      logAction("menu", k === "game-skip" ? "{dish} kept out of «{g}» · via Yan" : "{dish} back in «{g}» · via Yan", false, who, { dish: dish(it.name), g: GAME_NAME[a] });
      return { done: k === "game-skip" ? tr("{dish} will not come up in {game}", { dish: dish(it.name), game: tr(GAME_NAME[a]) }) : tr("{dish} is back in {game}", { dish: dish(it.name), game: tr(GAME_NAME[a]) }), undo };
    }
    if (k === "option-hide" || k === "option-show") {
      const undo = change(gamesStore(d.slug), (cur) => {
        const g = normGames(cur);
        const h = g.builders.hidden.filter((x) => x !== a);
        return { ...g, builders: { ...g.builders, hidden: k === "option-hide" ? [...h, a] : h } };
      });
      logAction("menu", k === "option-hide" ? "Builder option hidden · via Yan" : "Builder option shown · via Yan", false, who);
      return { done: k === "option-hide" ? tr("Hidden from guests") : tr("Shown to guests again"), undo };
    }
    if (k === "price" || k === "hide" || k === "show" || k === "rename" || k === "describe") {
      const it = byId(a);
      if (!it) return null;
      const price = Number(b);
      if (k === "price" && !(price > 0 && price < 1e10)) return null;
      const text = k === "rename" || k === "describe" ? decodeURIComponent(b).trim().slice(0, k === "rename" ? 80 : 400) : "";
      if ((k === "rename" || k === "describe") && !text) return null;
      const lang = /[а-яё]/i.test(text) ? "ru" : /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệịỉĩọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]/i.test(text) ? "vi" : "en";
      const undo = change(menuEdits(d.slug), (cur) => {
        const x = cur.items[a] ?? {};
        const next =
          k === "price" ? { ...x, price } : k === "hide" ? { ...x, hidden: true } : k === "show" ? { ...x, hidden: false } : k === "rename" ? { ...x, name: { ...(x.name ?? {}), [lang]: text } } : { ...x, description: { ...(x.description ?? {}), [lang]: text } };
        const prices = k === "price" ? { ...(cur.prices ?? {}), [a]: [...(cur.prices?.[a] ?? []), { at: new Date().toISOString(), from: x.price ?? it.price, to: price, by: "Yan" }] } : cur.prices;
        return { ...cur, items: { ...cur.items, [a]: next }, ...(prices ? { prices } : {}) };
      });
      logAction("menu", k === "price" ? "{dish}: new price {p} · via Yan" : k === "hide" ? "{dish} hidden · via Yan" : k === "show" ? "{dish} shown · via Yan" : "{dish} edited · via Yan", false, who, { dish: dish(it.name), p: k === "price" ? money(price) : "" });
      return {
        done: k === "price" ? tr("{dish} costs {p} now", { dish: dish(it.name), p: money(price) }) : k === "hide" ? tr("{dish} is hidden", { dish: dish(it.name) }) : k === "show" ? tr("{dish} is in the menu again", { dish: dish(it.name) }) : tr("Saved"),
        undo,
      };
    }
    if (k === "stop-on" || k === "stop-off") {
      const it = byId(a);
      if (!it) return null;
      const before = d.stop;
      saveStopList(k === "stop-on" ? [...before.filter((x) => x !== a), a] : before.filter((x) => x !== a));
      logAction("menu", k === "stop-on" ? "{dish} on the stop-list · via Yan" : "{dish} off the stop-list · via Yan", false, who, { dish: dish(it.name) });
      return { done: k === "stop-on" ? tr("{dish} is on the stop-list", { dish: dish(it.name) }) : tr("{dish} is back on the menu", { dish: dish(it.name) }), undo: () => saveStopList(before) };
    }
    if (k === "promo") {
      const p = promosStore.get().find((x) => x.id === a);
      if (!p) return null;
      const undo = change(promosStore, (cur) => cur.map((x) => (x.id === a ? { ...x, on: b === "1" } : x)));
      logAction("settings", b === "1" ? "Promo «{p}» switched on · via Yan" : "Promo «{p}» switched off · via Yan", false, who, { p: p.name });
      return { done: b === "1" ? tr("“{p}” is on", { p: tr(p.name) }) : tr("“{p}” is off", { p: tr(p.name) }), undo };
    }
    if (k === "promo-new") {
      const it = byId(a);
      if (!it) return null;
      const name = `${dish(it.name)} −15%`;
      const undo = change(promosStore, (cur) => [{ id: `pr${Date.now().toString(36)}`, name, text: tr("−15% on {dish} in quiet hours", { dish: dish(it.name) }), days: [0, 1, 2, 3, 4, 5, 6], from: "15:00", to: "17:00", on: false }, ...cur]);
      logAction("settings", "Promo «{p}» drafted · via Yan", false, who, { p: name });
      return { done: tr("Offer drafted, switched off. Turn it on in Settings → Promos."), undo };
    }
    if (k === "po") {
      const l = low3();
      const lines = l.map((x) => ({ item: x.it.id, qty: suggestQty(x.it, x.qty) })).filter((x) => x.qty > 0);
      if (!lines.length) return { done: tr("Nothing to order") };
      const id = `PO-${String(143 + purchasesStore.get().length).padStart(4, "0")}`;
      const sup = STOCK.find((x) => x.id === lines[0]!.item)!.supplier;
      const undo = change(purchasesStore, (cur) => [{ id, supplier: sup, status: "draft" as const, at: tr("Today"), lines }, ...cur]);
      logAction("stock", "Purchase order {id} drafted · via Yan", false, who, { id });
      return { done: tr("Draft {id} is in Stock → Purchases", { id }), undo };
    }
    if (k === "quest-new") {
      const q = dec<QuestDraft>(a);
      if (!q) return null;
      if (LIVE) {
        // A live venue: the database keeps the quest and counts it from paid bills.
        const metric = q.goal === "dishes" ? (q.dish ? "dish" : "items") : q.goal === "orders" ? "bills" : q.goal === "revenue" ? "revenue" : q.goal === "guests" ? "guests" : null;
        if (!metric) return { done: tr("This goal is not counted automatically yet: pick dishes, bills, takings or guests") };
        void saveQuest({
          title: q.title,
          mode: q.mode,
          metric,
          dish: q.dish,
          target: q.target,
          unit: GOAL_UNIT[q.goal],
          xp: q.xp,
          bonus: q.bonus,
          prize: q.prize,
          open: q.open,
          endsAt: questEnds(q.ends as "End of shift"),
          source: "yan",
        }).catch(() => {});
        logAction("team", "Quest «{q}» published · via Yan", false, who, { q: q.title });
        return { done: tr("Quest “{q}” is on the board", { q: q.title }) };
      }
      const counted = q.goal === "dishes" || q.goal === "orders" || q.goal === "reviews" || q.goal === "speed";
      const names = items.map((i) => dish(i.name));
      const di = q.dish ? items.findIndex((i) => i.id === q.dish) : -1;
      const now = counted ? recount(q.goal as "dishes", di >= 0 ? di : null, (i) => names[i] ?? "") : { players: [], feed: [] };
      const dishName = di >= 0 ? names[di] : undefined;
      const quest: LiveQuest = {
        id: `vq-${Date.now().toString(36)}`,
        title: q.title,
        text: `${dishName ?? tr(GOAL_NAME[q.goal])} · ${q.target} ${tr(GOAL_UNIT[q.goal])}`,
        icon: q.goal === "speed" ? "timer" : q.goal === "reviews" ? "star" : q.mode === "team" ? "users" : "target",
        mode: q.mode,
        target: q.target,
        unit: GOAL_UNIT[q.goal],
        ends: q.ends,
        left: q.ends === "End of shift" ? "11 h" : q.ends === "End of week" ? "1 day" : "16 days",
        xp: q.xp,
        bonus: q.bonus,
        players: now.players,
        feed: now.feed,
        open: q.open,
        prize: q.prize,
        starts: "now",
        repeat: "once",
      };
      const undo = change(liveStore, (cur) => [quest, ...cur]);
      logAction("team", "Quest «{q}» published · via Yan", false, who, { q: q.title });
      return { done: tr("Quest “{q}” is on the board", { q: q.title }), undo };
    }
    if (k === "badge-new") {
      const b = dec<BadgeDraft>(a);
      if (!b) return null;
      const undo = change(badgeStore, (cur) => [...cur, { id: `vb-${Date.now().toString(36)}`, ...b, earned: [] }]);
      logAction("team", "Badge «{b}» created · via Yan", false, who, { b: b.name });
      return { done: tr("Badge “{b}” created", { b: b.name }), undo };
    }
    if (k === "post") {
      const text = decodeURIComponent(a);
      const before = localStorage.getItem("yanyin:news");
      postNews({ by: d.me, text: `@all ${text}`, at: new Date().toTimeString().slice(0, 5), to: d.team.filter((p) => p.id !== d.me).map((p) => p.id), read: [] });
      logAction("team", "Post to the whole team · via Yan", false, who);
      return {
        done: tr("Posted to the team"),
        undo: () => {
          try {
            if (before === null) localStorage.removeItem("yanyin:news");
            else localStorage.setItem("yanyin:news", before);
            window.dispatchEvent(new Event("yanyin:news"));
          } catch {
            /* stays posted */
          }
        },
      };
    }
    if (k === "invite") {
      const name = decodeURIComponent(a);
      const undo = change(invitesStore, (cur) => [{ id: `i${Date.now().toString(36)}`, name, phone: decodeURIComponent(c), role: b, sent: tr("Today"), status: "sent" as const }, ...cur]);
      logAction("team", "Invite sent to {name} ({role}) · via Yan", true, who, { name, role: b });
      return { done: tr("Invite sent to {name}", { name }), undo };
    }
    return null;
  };

  const commands: CloudCommand[] = [
    ...d.find.slice(0, 40).map((f) => ({ cmd: `find:${f.id}`, does: `open ${f.label}${f.group ? ` (${f.group})` : ""}`, risk: "read" as const })),
    { cmd: "stop-on:<dishId>", does: "put a dish on the stop-list", risk: "change" },
    { cmd: "stop-off:<dishId>", does: "take a dish off the stop-list", risk: "change" },
    { cmd: "promo-new:<dishId>", does: "draft a −15% quiet-hours offer for a dish (switched off)", risk: "change" },
    { cmd: "po", does: "draft a purchase order for stock that runs low", risk: "change" },
    { cmd: "price:<dishId>:<new price in whole dong>", does: "change a dish's price for guests, waiters and bills", risk: "change" },
    { cmd: "hide:<dishId>", does: "hide a dish from the guest menu and the waiters (not deleted)", risk: "change" },
    { cmd: "show:<dishId>", does: "show a hidden dish again", risk: "change" },
    { cmd: "rename:<dishId>:<url-encoded new name>", does: "rename a dish (in the language the name is written in)", risk: "change" },
    { cmd: "describe:<dishId>:<url-encoded text>", does: "write a dish's description for guests", risk: "change" },
    { cmd: "game:<roulette|mystery|halves|builders>:<on|off>", does: "turn a guest game or the builders on or off", risk: "change" },
    { cmd: "game-skip:<roulette|mystery>:<dishId>", does: "keep a dish out of the roulette or the mystery dish", risk: "change" },
    { cmd: "game-allow:<roulette|mystery>:<dishId>", does: "let a dish back into the roulette or the mystery dish", risk: "change" },
    { cmd: "option-hide:<optionId>", does: "hide an option in a builder or hookah (flavour, topping, syrup)", risk: "change" },
    { cmd: "option-show:<optionId>", does: "show a hidden builder option again", risk: "change" },
    { cmd: "post:<url-encoded text>", does: "post a message to the whole team", risk: "critical" },
    { cmd: "invite:<url-encoded name>:<waiter|cook|bartender>:<url-encoded phone>", does: "invite a person to the team", risk: "critical" },
    { cmd: "quest-new:<url-encoded JSON {title,goal:dishes|orders|revenue|guests (live venues count only these; reviews|speed|upsells|checklists|ontime in the demo),dish?:dishId,mode:solo|team|race,target,ends:'End of shift'|'End of week'|'End of month',xp,bonus?,open:all|hall|kitchen|bar,prize?}>", does: "publish a voluntary quest people may take up", risk: "change" },
    { cmd: "badge-new:<url-encoded JSON {name,text,tier:bronze|silver|gold|sapphire|diamond,icon:crown|zap|users|shield|star|flame|cake|target|timer|glass|heart,rule:{kind:'manual'}|{kind:'count',metric:upsells|fast_tickets|five_stars|checklists_clean|shifts|dishes,target,period:shift|week|ever}}>", does: "create a badge people earn", risk: "change" },
  ];
  const context = () => {
    const n = sold();
    const l = low3();
    return [
      `Role: ${d.owner ? "owner" : "admin"}. Today: ${history.length} closed bills${d.owner ? `, taken ${money(history.reduce((x, o) => x + o.subtotal, 0))}` : ""}.`,
      `Tables: ${d.tables.map((t) => `#${t.no} ${t.status}`).join(", ")}`,
      `Sold today: ${Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([id, k]) => `${byId(id) ? dish(byId(id)!.name) : id}×${k}`).join(", ") || "nothing yet"}`,
      `Stop-list: ${d.stop.map((id) => (byId(id) ? dish(byId(id)!.name) : id)).join(", ") || "empty"}`,
      `Low stock: ${l.map((x) => `${x.it.name} (${x.qty} ${x.it.unit}, ${x.days.toFixed(1)} days)`).join(", ") || "none"}`,
      `Team: ${d.team.map((p) => `${p.name} @${p.handle}`).join(", ")}`,
      ...(LIVE ? [`Yan's analysis (from the database):\n${venueInsightText(items.map((i) => ({ id: i.id, name: dish(i.name) })))}`] : []),
      // Money by day is the owner's: the admin's Yan never sees it.
      ...(LIVE && d.owner ? [`Closed bills by day (last 30 days, venue time):\n${salesByDayText(30)}`] : []),
      // What the database raised in the last 3 days: stock out or low, a bill the phone counted differently.
      ...(LIVE ? [`Alerts (last 3 days): ${alertLines().join("; ") || "none"}`] : []),
      // The books from real records: product cost by month, bonuses, discounts and cancelled dishes.
      ...(LIVE && d.owner
        ? (() => {
            const f = financeLive.get();
            if (!f) return [];
            const months = f.months.map((m) => `${m.month}: kitchen products ${money(m.food)}, bar products ${money(m.drinks)}, quest bonuses ${money(m.bonus)}`).join("; ");
            const disc = f.refunds.filter((r) => r.kind === "discount");
            const voids = f.refunds.filter((r) => r.kind === "void");
            const sum = (rs: typeof disc) => money(rs.reduce((x, r) => x + r.amount, 0));
            return [
              `Recorded costs by month (stock write-offs at cost price): ${months || "nothing written off yet"}`,
              `Last 90 days: ${disc.length} discounts for ${sum(disc)}, ${voids.length} cancelled dishes for ${sum(voids)}. Latest: ${f.refunds.slice(0, 8).map((r) => `${r.at.slice(0, 10)} bill #${r.bill} ${r.kind} ${money(r.amount)} (${r.reason})`).join("; ") || "none"}`,
            ];
          })()
        : []),
      `Quests running: ${liveStore.get().map((q) => `${q.title} (${q.mode}, ${q.target} ${q.unit}, ${q.ends})`).join("; ") || "none"}`,
      `Badges: ${badgeStore.get().map((b) => `${b.name} [${b.tier}]`).join(", ")}`,
      `Menu (id: name, price${d.owner ? "" : ""}, flags): ${items.map((i) => `${i.id}: ${dish(i.name)}, ${money(i.price)}${menuEdits(d.slug).get().items[i.id]?.hidden ? ", hidden" : ""}`).join("; ")}`,
      (() => {
        const g = normGames(gamesStore(d.slug).get());
        const nm = (ids: string[]) => ids.map((id) => (byId(id) ? dish(byId(id)!.name) : id)).join(", ") || "none";
        return `Guest games: roulette ${g.roulette.on ? "on" : "off"} (kept out: ${nm(g.roulette.exclude)}); mystery dish ${g.mystery.on ? "on" : "off"} (kept out: ${nm(g.mystery.exclude)}); pizza from halves ${g.halves.on ? "on" : "off"}; builders ${g.builders.on ? "on" : "off"}; hidden builder options: ${g.builders.hidden.join(", ") || "none"}`;
      })(),
      `Builder and hookah options (optionId: name): ${items.filter((i) => i.builder || i.modifierGroups.length > 2).flatMap((i) => i.modifierGroups.flatMap((m) => m.options.map((o) => `${o.id}: ${dish(i.name)} / ${dish(o.name)}`))).slice(0, 200).join("; ")}`,
    ].join("\n");
  };

  return {
    cloud: { role: d.owner ? "owner" : "hq", context, commands },
    subtitle: tr("agent · acts with your rights"),
    hello: tr("I can find, analyse, advise and change things in the venue. Changes wait for your confirmation."),
    starters: [
      { text: tr("How is today going?"), tone: "text-g-blue" },
      { text: tr("What runs out?"), tone: "text-g-orange" },
      { text: tr("What to promote?"), tone: "text-g-green" },
      { text: tr("Put lagman on the stop-list"), tone: "text-g-red" },
      { text: tr("Open stock"), tone: "text-g-teal" },
      { text: tr("Write to the team: briefing at 17:00"), tone: "text-g-blue" },
      { text: tr("Make a quest: 10 lemonades by the end of the week, bonus 100k"), tone: "text-g-orange" },
      { text: tr("What can you do?"), tone: "text-g-teal" },
    ],
    answer,
    run,
  };
}
