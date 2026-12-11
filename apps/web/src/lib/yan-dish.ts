"use client";

import { currencyDigits, type I18nText, type Menu, type Station } from "@yanyin/domain";

export type DishCat = { id: string; name: I18nText };
import { liveSession, shrinkPhoto } from "./auth";

/*
 * Yan writes a dish card (ADR-050). The menu editor sends up to three photos
 * (shrunk to a 1280 px JPEG here, so a phone photo of 6 MB goes as ~150 KB)
 * and the owner's words, typed or spoken, plus the venue's categories and
 * dishes as context. The Edge Function "yan-dish" asks Claude and returns a
 * draft card; a second call with the draft and a request revises it.
 * Signed out or in the demo, a small local writer fills the card instead so
 * the flow still shows what it does.
 */

const URL = "https://jsakozxrtxoekbyuufcv.supabase.co/functions/v1/yan-dish";
const KEY = "sb_publishable_E16DoK8cDJZVDR8EvYZLUQ_oePz2uoj";

export const ALLERGENS = ["gluten", "dairy", "egg", "nuts", "peanuts", "fish", "shellfish", "soy", "sesame", "celery", "mustard"] as const;
export const DISH_TAGS = ["halal", "vegetarian", "vegan", "gluten_free", "signature", "sharing", "non_alcoholic", "new"] as const;

export type DishCard = {
  name: { en: string; ru: string; vi: string };
  description: { en: string; ru: string; vi: string };
  categoryId: string;
  newCategory: string;
  /** In the currency's major units (VND: 135000). */
  price: number;
  priceFrom: "note" | "guess";
  priceWhy: string;
  station: Station;
  cookMin: number;
  weight: number;
  kcal: number;
  spicy: number;
  allergens: string[];
  tags: string[];
  ingredients: { name: string; grams: number }[];
  method: string;
  questions: { q: string; answers: string[] }[];
  photoTip: string;
};

export type DishAsk = {
  lang: "en" | "ru" | "vi";
  note: string;
  /** Local photo addresses (blob: or https:). */
  photos: string[];
  menu: Menu;
  categories: DishCat[];
  draft?: DishCard;
  ask?: string;
};

export type DishResult = { card: DishCard; cloud: boolean } | { error: string };

/** A picked photo → base64 JPEG of at most 1280 px, without the data: prefix. */
async function toBase64(src: string): Promise<string | null> {
  try {
    const blob = await (await fetch(src)).blob();
    const small = await shrinkPhoto(new File([blob], "dish.jpg", { type: blob.type }), 1280);
    const buf = new Uint8Array(await small.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  } catch {
    return null;
  }
}

const ERRORS: Record<string, string> = {
  "sign-in": "Sign in to the venue to use Yan",
  busy: "Yan is busy, try again in a minute",
  empty: "Add a photo or a few words",
  "no-key": "Yan is not connected yet",
};

export async function writeDish(a: DishAsk): Promise<DishResult> {
  const s = await liveSession();
  if (!s) return { card: demoCard(a), cloud: false };
  const photos = (await Promise.all(a.photos.slice(0, 3).map(toBase64))).filter((p): p is string => !!p);
  const dishes = a.menu.categories.flatMap((c) =>
    c.items.slice(0, 40).map((i) => `${c.name.en ?? c.id} · ${i.name.en ?? ""} · ${i.price / 10 ** currencyDigits(a.menu.venue.currency)}`),
  );
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 60_000);
  try {
    const r = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: KEY, authorization: `Bearer ${s.access}` },
      body: JSON.stringify({
        lang: a.lang,
        note: a.note.slice(0, 1000),
        photos,
        currency: a.menu.venue.currency,
        categories: a.categories.map((c) => ({ id: c.id, name: c.name.en ?? c.id })),
        dishes: dishes.slice(0, 300),
        draft: a.draft,
        ask: a.ask?.slice(0, 500),
      }),
      signal: ctl.signal,
    });
    const j = (await r.json().catch(() => ({}))) as { card?: DishCard; error?: string };
    if (r.ok && j.card) return { card: j.card, cloud: true };
    return { error: ERRORS[j.error ?? ""] ?? "Yan could not write the card, try again" };
  } catch {
    return { error: navigator.onLine === false ? "No connection" : "Yan could not write the card, try again" };
  } finally {
    clearTimeout(t);
  }
}

/** The demo writer: reads the price and a few words, so the flow can be tried without a venue. */
function demoCard(a: DishAsk): DishCard {
  if (a.draft) {
    const d = { ...a.draft, questions: [] };
    const ask = (a.ask ?? "").toLowerCase();
    if (/vegetar|вегетар|chay/.test(ask)) d.tags = [...new Set([...d.tags, "vegetarian"])];
    if (/halal|халял/.test(ask)) d.tags = [...new Set([...d.tags, "halal"])];
    if (/spicy|остр|cay/.test(ask)) d.spicy = Math.min(3, d.spicy + 1);
    if (/mild|не остр|không cay/.test(ask)) d.spicy = 0;
    return d;
  }
  const words = a.note.trim() || "Grilled lamb ribs with herbs, 290k";
  const k = /(\d+)\s*k\b/i.exec(words)?.[1];
  const price = k ? Number(k) * 1000 : 250000;
  const base = words.replace(/,?\s*\d+\s*k\b/i, "").trim();
  const title = base.charAt(0).toUpperCase() + base.slice(1);
  const cat = a.categories.find((c) => /grill|shashlik|kebab/i.test(c.name.en ?? "")) ?? a.categories[0];
  return {
    name: { en: title, ru: title, vi: title },
    description: {
      en: `${title}. Cooked to order, served with fresh herbs and flatbread.`,
      ru: `${title}. Готовим под заказ, подаём со свежей зеленью и лепёшкой.`,
      vi: `${title}. Nấu theo yêu cầu, ăn kèm rau thơm và bánh mì.`,
    },
    categoryId: cat?.id ?? "",
    newCategory: "",
    price,
    priceFrom: k ? "note" : "guess",
    priceWhy: k ? "" : "Next to the other grill dishes",
    station: "hot",
    cookMin: 18,
    weight: 350,
    kcal: 650,
    spicy: 0,
    allergens: [],
    tags: ["new"],
    ingredients: [
      { name: "lamb ribs", grams: 300 },
      { name: "onion", grams: 40 },
      { name: "herbs", grams: 10 },
    ],
    method: "1. Marinate the ribs.\n2. Grill over coals 12–15 min, turning.\n3. Serve with onion, herbs and flatbread.",
    questions: [
      { q: "Is it halal?", answers: ["Yes, halal", "No"] },
      { q: "How spicy?", answers: ["Not spicy", "Mild", "Hot"] },
    ],
    photoTip: "",
  };
}

/** The card's text in the menu's language map, keeping only the languages Yan wrote. */
export const i18n = (t: DishCard["name"]): I18nText => ({ en: t.en, ru: t.ru, vi: t.vi });
