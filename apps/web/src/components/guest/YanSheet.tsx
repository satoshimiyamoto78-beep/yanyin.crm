"use client";
/* eslint-disable @next/next/no-img-element -- small local dish photos in a static export */

import { langOf, smallTalk } from "@/lib/yan-talk";
import { askCloud, cloudResting } from "@/lib/yan-cloud";
import { useStopList } from "@/lib/stoplist";
import { fold } from "@/components/crew/prefs";
import {
  allItems,
  formatMoney,
  t,
  type Category,
  type Lang,
  type Menu,
  type MenuItem,
} from "@yanyin/domain";
import {
  ArrowUp,
  BadgeCheck,
  Check,
  Flame,
  GlassWater,
  Leaf,
  Plus,
  Snowflake,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { ui, type UiKey } from "@/lib/ui-strings";
import { ArtTile } from "@/components/system/Art";
import { Sheet } from "./ui";
import { MicButton } from "@/components/system/Voice";

/**
 * Yan's mark: a flat disc in the Nomad blue gradient that slowly drifts inside,
 * with a flat white spark. No 3D shading.
 */
/**
 * Yan's face: a flat disc in the Nomad blue gradient that drifts slowly, with two
 * soft eyes that blink now and then and glance to the side. A character, not a logo.
 */
export function YanOrb({ size = 44 }: { size?: number }) {
  const eyeW = Math.max(3, size * 0.11);
  const eyeH = Math.max(6, size * 0.26);
  return (
    <span
      className="yan-orb relative grid shrink-0 place-items-center overflow-hidden rounded-full"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <span
        className="yan-eyes flex items-center"
        style={{ gap: size * 0.16, marginTop: -size * 0.04 }}
      >
        <span
          className="yan-eye block rounded-full bg-[#fff]"
          style={{ width: eyeW, height: eyeH }}
        />
        <span
          className="yan-eye block rounded-full bg-[#fff]"
          style={{ width: eyeW, height: eyeH }}
        />
      </span>
    </span>
  );
}

type Msg = {
  from: "guest" | "yan";
  text: string;
  items?: MenuItem[];
  pending?: boolean;
};

const QUESTIONS: [UiKey, LucideIcon][] = [
  ["yanQPopular", Flame],
  ["yanQVeg", Leaf],
  ["yanQHalal", BadgeCheck],
  ["yanQMild", Snowflake],
  ["yanQCheap", Wallet],
  ["yanQDrink", GlassWater],
];
const DRINKS = ["drink", "hot_drink", "alcohol", "hookah"];

const SPICY = /tom yum|spicy|chili|smashed cucumber|adjika|hot/i;

/**
 * Demo brain for Yan: answers from the menu itself with simple intent rules.
 * In production this is Claude with the venue menu as context (docs/02, engine).
 */
function answer(
  q: string,
  lang: Lang,
  items: MenuItem[],
  roleOf: Map<string, Category["role"]>,
  currency: Menu["venue"]["currency"],
): Omit<Msg, "from"> {
  // Without accents too: "khong cay" reads as "không cay".
  const s = `${q.toLowerCase()} ${fold(q)}`;
  const food = items.filter(
    (i) =>
      !["drink", "hot_drink", "alcohol", "hookah"].includes(
        roleOf.get(i.id) ?? "",
      ),
  );
  const pick = (list: MenuItem[], n = 4) =>
    [...list].sort((a, b) => Number(!!b.photo) - Number(!!a.photo)).slice(0, n);
  const num = s.match(/(\d[\d\s.,]*)\s*(k|к|тыс|000)?/);
  if (/veg|без мяса|chay|meat ?free/.test(s))
    return {
      text: ui(lang, "yanAVeg"),
      items: pick(
        food.filter(
          (i) => i.tags.includes("vegetarian") || i.tags.includes("vegan"),
        ),
      ),
    };
  if (/halal|халял/.test(s))
    return {
      text: ui(lang, "yanAHalal"),
      items: pick(food.filter((i) => i.tags.includes("halal"))),
    };
  if (/not spicy|nothing spicy|не остр|mild|không cay/.test(s))
    return {
      text: ui(lang, "yanAMild"),
      items: pick(food.filter((i) => !SPICY.test(i.name.en ?? ""))),
    };
  if (/drink|напит|đồ uống|pair/.test(s))
    return {
      text: ui(lang, "yanADrink"),
      items: pick(
        items.filter(
          (i) =>
            roleOf.get(i.id) === "drink" || roleOf.get(i.id) === "hot_drink",
        ),
      ),
    };
  if (num && /under|до|dưới|cheap|less/.test(s)) {
    let n = Number(num[1]!.replace(/[\s.,]/g, ""));
    if (num[2] || n < 1000) n *= 1000;
    return {
      text: ui(lang, "yanACheap").replace(
        "{n}",
        formatMoney(n, currency, lang),
      ),
      items: pick(
        food.filter((i) => i.price <= n).sort((a, b) => b.price - a.price),
      ),
    };
  }
  if (/popular|популяр|recommend|посовет|gọi nhiều|best/.test(s))
    return {
      text: ui(lang, "yanAPopular"),
      items: pick(food.filter((i) => i.photo)),
    };
  const words = [...new Set(fold(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2))];
  const hits = items.filter((i) =>
    words.some(
      (w) =>
        Object.values(i.name).some((n) => n && fold(n).includes(w)) ||
        Object.values(i.description ?? {}).some((d) => d && fold(d).includes(w)),
    ),
  );
  return hits.length
    ? { text: ui(lang, "yanAFound"), items: pick(hits) }
    : { text: ui(lang, "yanANone") };
}

export function YanSheet({
  open,
  onClose,
  menu,
  lang,
  onOpen,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  menu: Menu;
  lang: Lang;
  onOpen: (it: MenuItem) => void;
  onAdd: (it: MenuItem) => void;
}) {
  const items = useMemo(() => allItems(menu), [menu]);
  const roleOf = useMemo(
    () =>
      new Map(
        menu.categories.flatMap((c) =>
          c.items.map((i) => [i.id, c.role] as const),
        ),
      ),
    [menu],
  );
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const { currency } = menu.venue;
  const stop = useStopList();
  // The menu as the guest sees it, for the cloud brain: dish ids so it can show cards.
  const menuText = () =>
    [
      `Venue: ${menu.venue.name}. Prices in ${currency}.`,
      `Menu (dishId: category | name | price | tags | allergens | description): ${menu.categories
        .flatMap((c) =>
          c.items
            .filter((i) => !stop.includes(i.id))
            .map((i) => `${i.id}: ${t(c.name, "en")} | ${t(i.name, "en")} | ${formatMoney(i.price, currency, "en")}${i.tags.length ? ` | ${i.tags.join(",")}` : ""}${i.allergens?.length ? ` | allergens ${i.allergens.join(",")}` : ""}${i.description?.en ? ` | ${i.description.en.slice(0, 120)}` : ""}`),
        )
        .join("\n")}`,
      `Ran out today (never suggest): ${stop.map((id) => items.find((i) => i.id === id)).filter(Boolean).map((i) => t(i!.name, "en")).join(", ") || "none"}`,
    ].join("\n");
  // "show:<dishId>" puts a dish card under Yan's answer, with Add.
  const SHOW = [{ cmd: "show:<dishId>", does: "show a dish card the guest can add to the order (up to 3 per answer)", risk: "read" as const }];

  useEffect(() => {
    // Braces matter: scroll methods return a Promise in new Chromium, which React would treat as a cleanup.
    if (msgs.length)
      end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs]);

  const ask = (q: string) => {
    // One question at a time: the next waits for Yan's answer.
    if (!q.trim() || msgs.some((m) => m.pending)) return;
    haptic("light");
    setText("");
    const talk = smallTalk(q, { can: [] });
    // Yan answers in the language the guest wrote in, whatever language the menu is shown in.
    const said = langOf(q);
    const replyLang: Lang = said !== "en" ? said : /[a-z]/i.test(q) && !/[^\x00-\x7F]/.test(q) ? "en" : lang;
    const local = talk ? { text: talk.text } : answer(q, replyLang, items, roleOf, currency);
    const at = msgs.length + 1;
    // The answer bubble arrives blurred ("thinking"), then pulls into focus.
    setMsgs((m) => [...m, { from: "guest", text: q }, { from: "yan", text: "…", pending: true }]);
    // Greetings stay on the phone; questions go to Yan in the cloud (Claude with the menu), the rules answer offline.
    const reply: Promise<Omit<Msg, "from">> =
      talk || cloudResting()
        ? Promise.resolve(local)
        : askCloud({
            role: "guest",
            lang: replyLang === "vi" || replyLang === "ru" ? replyLang : "en",
            q,
            history: msgs.filter((m) => !m.pending && m.text && m.text !== "…").map((m) => ({ from: m.from === "guest" ? ("me" as const) : ("yan" as const), text: m.text })),
            context: menuText(),
            commands: SHOW,
          }).then((r) => {
            if (!r) return local;
            const shown = (r.acts ?? [])
              .map((x) => x.cmd.match(/^show:(.+)$/)?.[1])
              .map((id) => items.find((i) => i.id === id))
              .filter((i): i is MenuItem => !!i && !stop.includes(i.id));
            // No cards proposed: the dishes Yan names in the answer become the cards.
            const named = shown.length
              ? shown
              : items
                  .filter((i) => !stop.includes(i.id) && Object.values(i.name).some((n) => n && n.length > 2 && fold(r.text).includes(fold(n))))
                  .slice(0, 3);
            return { text: r.text, items: named.length ? named : undefined };
          });
    // At least a short beat of "thinking", so a local answer does not flash.
    const beat = new Promise((ok) => setTimeout(ok, 900));
    void Promise.all([reply, beat]).then(([a]) => setMsgs((m) => m.map((x, i) => (i === at ? { ...x, ...a, pending: false } : x))));
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      label={ui(lang, "yan")}
      footer={
        <>
          {msgs.length > 0 && (
            <div className="no-scrollbar -mx-5 mb-2.5 flex gap-1.5 overflow-x-auto px-5">
              {QUESTIONS.map(([k, Icon]) => (
                <Chip
                  key={k}
                  icon={Icon}
                  label={ui(lang, k)}
                  onClick={() => ask(ui(lang, k))}
                />
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
            className="flex items-center gap-2"
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={ui(lang, "yanPlaceholder")}
              aria-label={ui(lang, "yanPlaceholder")}
              className="h-12 min-w-0 flex-1 rounded-full bg-g-fill px-5 text-[16px] outline-none placeholder:text-g-faint focus:ring-2 focus:ring-g-blue/30"
            />
            <MicButton lang={lang} size={48} label="Voice" onText={(t) => setText(t)} />
            <button
              type="submit"
              aria-label="Send"
              disabled={!text.trim()}
              className="blue-grad press grid size-12 shrink-0 place-items-center rounded-full disabled:opacity-40"
            >
              <ArrowUp size={20} strokeWidth={2.25} />
            </button>
          </form>
        </>
      }
    >
      <div className="px-5 pt-2 pb-6">
        <div className="flex items-center gap-3.5">
          <YanOrb size={52} />
          <div>
            <h2 className="text-[24px] leading-tight font-bold tracking-[-0.02em]">
              Yan
            </h2>
            <p className="text-[14px] text-g-muted">{ui(lang, "yanRole")}</p>
          </div>
        </div>
        <p className="mt-6 max-w-[88%] rounded-[22px] rounded-tl-[8px] bg-g-fill px-4 py-3 text-[15px] leading-snug">
          {ui(lang, "yanHello")}
        </p>
        {!msgs.length && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {QUESTIONS.map(([k, Icon]) => (
              <Chip
                key={k}
                icon={Icon}
                label={ui(lang, k)}
                onClick={() => ask(ui(lang, k))}
              />
            ))}
          </div>
        )}

        <div className="mt-6 grid gap-3">
          {msgs.map((m, i) =>
            m.from === "guest" ? (
              <p
                key={i}
                className="animate-rise ml-auto max-w-[80%] rounded-[22px] rounded-tr-[8px] bg-g-ink px-4 py-3 text-[15px] leading-snug text-white"
              >
                {m.text}
              </p>
            ) : (
              <div
                key={i}
                data-loading={m.pending ? "true" : undefined}
                className="animate-rise max-w-[94%]"
                aria-busy={m.pending}
              >
                {m.pending && (
                  <p className="mb-1.5 text-[12px] font-medium text-g-blue">
                    {ui(lang, "yanThinking")}…
                  </p>
                )}
                <div className="rounded-[22px] rounded-tl-[8px] bg-g-fill px-4 py-3">
                  <p className="live text-[15px] leading-snug">{m.text}</p>
                  {!!m.items?.length && (
                    <div className="mt-2 divide-y divide-g-line">
                      {m.items.map((it) => {
                        const pic = it.photo ?? it.cover;
                        const done = added === `${i}-${it.id}`;
                        return (
                          <div
                            key={it.id}
                            className="flex items-center gap-3 py-2"
                          >
                            <button
                              onClick={() => onOpen(it)}
                              className="live grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-g-card"
                            >
                              {pic ? (
                                <img
                                  src={pic}
                                  alt=""
                                  className={
                                    it.cover
                                      ? "size-full object-cover"
                                      : "w-[88%] object-contain"
                                  }
                                />
                              ) : (
                                <ArtTile
                                  name={
                                    DRINKS.includes(roleOf.get(it.id) ?? "")
                                      ? "drink"
                                      : "salad"
                                  }
                                  size={34}
                                  bare
                                />
                              )}
                            </button>
                            <button
                              onClick={() => onOpen(it)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <span className="live block truncate text-[14.5px] font-semibold">
                                {t(it.name, lang)}
                              </span>
                              <span className="live block text-[12.5px] text-g-muted tabular-nums">
                                {formatMoney(it.price, currency, lang)}
                              </span>
                            </button>
                            <button
                              aria-label={`${ui(lang, "add")} ${t(it.name, lang)}`}
                              onClick={() => {
                                haptic("success");
                                onAdd(it);
                                setAdded(`${i}-${it.id}`);
                                setTimeout(
                                  () =>
                                    setAdded((x) =>
                                      x === `${i}-${it.id}` ? null : x,
                                    ),
                                  1400,
                                );
                              }}
                              className={`press grid size-8 shrink-0 place-items-center rounded-full transition-colors ${done ? "bg-g-green text-white" : "blue-grad"}`}
                            >
                              {done ? (
                                <Check size={15} strokeWidth={3} />
                              ) : (
                                <Plus size={16} strokeWidth={2.4} />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ),
          )}
          <div ref={end} />
        </div>
        <p className="mt-6 text-center text-[12px] text-g-faint">
          {ui(lang, "yanNote")}
        </p>
      </div>
    </Sheet>
  );
}

/** A suggested question: an icon in the brand blue and a short line, on a soft fill. */
function Chip({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="press flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-g-fill pr-3.5 pl-3 text-[13.5px] font-medium whitespace-nowrap"
    >
      <Icon size={15} strokeWidth={2.2} className="text-g-blue" />
      {label}
    </button>
  );
}
