"use client";

import { Camera, Plus, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { useId, useState } from "react";
import { currencyDigits, type Menu, type Station } from "@yanyin/domain";
import { Sym } from "@/components/system/MoneyInput";
import { fromMinor, toMinor } from "@/lib/currency";
import { haptic } from "@/lib/haptics";
import { Sheet } from "@/components/guest/ui";
import { Field, TextArea, TextField } from "@/components/system/Kit";
import { MicButton } from "@/components/system/Voice";
import { useDish, usePrefs, useTr, type CrewLang } from "@/components/crew/prefs";
import type { ItemEdit, NewItem } from "@/lib/menu-edits";
import { ALLERGENS, DISH_TAGS, i18n, writeDish, type DishCard, type DishCat } from "@/lib/yan-dish";

/*
 * Add a dish with Yan (ADR-007, ADR-050). Up to three photos and a few words,
 * typed or spoken ("plov with lamb, 135k, not spicy"). Yan looks at the photos
 * and writes the whole card: names and descriptions in every menu language,
 * category, price (said or suggested next to similar dishes), station and
 * time, allergens, tags, weight, calories, and a tech card draft. What Yan is
 * not sure about comes as one-tap questions; anything else the owner asks in
 * words ("shorter", "it is vegetarian") and Yan revises only that. The owner
 * checks and adds: the dish lands with every field filled, and the method
 * goes to the tech card for the chef to correct.
 */

const seg = (on: boolean) =>
  `press h-9 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors ${on ? "bg-g-ink text-white [[data-scheme=dark]_&]:bg-white [[data-scheme=dark]_&]:text-[#0b0b0f]" : "bg-g-fill text-g-ink"}`;
const chip = (on: boolean) =>
  `press rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors ${on ? "bg-g-blue text-white" : "bg-g-fill text-g-ink"}`;

const ALLERGEN_LABEL: Record<string, string> = {
  gluten: "Gluten", dairy: "Dairy", egg: "Egg", nuts: "Nuts", peanuts: "Peanuts", fish: "Fish",
  shellfish: "Shellfish", soy: "Soy", sesame: "Sesame", celery: "Celery", mustard: "Mustard",
};
const TAG_LABEL: Record<string, string> = {
  halal: "Halal", vegetarian: "Vegetarian", vegan: "Vegan", gluten_free: "Gluten-free",
  signature: "Signature", sharing: "For sharing", non_alcoholic: "Non-alcoholic", new: "New",
};
const STATIONS: { id: Station; label: string }[] = [
  { id: "hot", label: "Hot kitchen" },
  { id: "cold", label: "Cold kitchen" },
  { id: "bar", label: "Bar" },
];
const SPICY = ["Not spicy", "Mild", "Hot", "Very hot"];

export type YanDishAdd = {
  item: NewItem;
  edit: ItemEdit;
  tech: { steps: string; minutes: number; portion: number };
};

export function AddWithYan({
  menu,
  categories,
  onClose,
  onAdd,
}: {
  menu: Menu;
  categories: DishCat[];
  onClose: () => void;
  onAdd: (a: YanDishAdd) => void;
}) {
  const tr = useTr();
  const dish = useDish();
  const lang = usePrefs().prefs.lang;
  const fileId = useId();
  const [photos, setPhotos] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [card, setCard] = useState<DishCard | null>(null);
  const [price, setPrice] = useState("");
  const [view, setView] = useState<CrewLang>(lang);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cloud, setCloud] = useState(false);
  const [asked, setAsked] = useState<string[]>([]);
  const cur = menu.venue.currency;

  const run = async (request?: string) => {
    haptic("light");
    setError(null);
    setBusy(request ? tr("Yan is changing the card…") : tr("Yan is looking at the dish…"));
    const draft = card ? { ...card, price: toMinor(price, cur) / 10 ** currencyDigits(cur) } : undefined;
    const r = await writeDish({ lang, note, photos, menu, categories, draft: request ? draft : undefined, ask: request });
    setBusy(null);
    if ("error" in r) {
      setError(tr(r.error));
      return;
    }
    haptic("success");
    setCloud(r.cloud);
    setCard(r.card);
    setPrice(fromMinor(toMinor(String(r.card.price), cur), cur));
    if (request) setAsk("");
  };
  const patch = (p: Partial<DishCard>) => card && setCard({ ...card, ...p });
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const answer = (q: string, a: string) => {
    setAsked((x) => [...x, q]);
    void run(`${q} ${a}`);
  };

  const add = () => {
    if (!card) return;
    const weight = card.weight > 0 ? card.weight : undefined;
    onAdd({
      item: {
        id: `new-${Date.now().toString(36)}`,
        categoryId: card.categoryId || categories[0]!.id,
        name: i18n(card.name),
        description: i18n(card.description),
        price: toMinor(price, cur),
        photo: photos[0],
        photos: photos.length ? photos : undefined,
      },
      edit: {
        station: card.station,
        cookMin: card.cookMin || undefined,
        tags: card.tags,
        allergens: card.allergens,
        weight,
        kcal: card.kcal > 0 ? card.kcal : undefined,
        spicy: Math.max(0, Math.min(3, card.spicy)) as 0 | 1 | 2 | 3,
      },
      tech: {
        steps: [
          card.method.trim(),
          card.ingredients.length ? `\n${tr("Ingredients (draft)")}: ${card.ingredients.map((i) => `${i.name} ${i.grams} g`).join(", ")}` : "",
        ].join(""),
        minutes: card.cookMin || 10,
        portion: weight ?? 0,
      },
    });
  };

  const questions = (card?.questions ?? []).filter((q) => !asked.includes(q.q));

  return (
    <Sheet
      open
      wide
      onClose={onClose}
      label={tr("Add a dish with Yan")}
      footer={
        card ? (
          <button
            type="button"
            disabled={!!busy || !toMinor(price, cur)}
            onClick={add}
            className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-60"
          >
            <Plus size={18} strokeWidth={2.6} /> {tr("Add to the menu")}
          </button>
        ) : (
          <button
            type="button"
            disabled={!!busy || (!photos.length && note.trim().length < 3)}
            onClick={() => void run()}
            className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-60"
          >
            <Sparkles size={18} strokeWidth={2.2} className={busy ? "animate-pulse" : ""} />
            {busy ?? tr("Write the card")}
          </button>
        )
      }
    >
      <div className="grid gap-5 px-5 pt-2 pb-10">
        <div>
          <h2 className="text-[28px] leading-tight font-bold tracking-[-0.025em]">
            {card ? tr("Check the card") : tr("A photo and a few words")}
          </h2>
          <p className="mt-1 text-[14px] text-g-muted">
            {card
              ? cloud
                ? tr("Yan looked at the photos and wrote it in every menu language. Fix anything, then add.")
                : tr("A demo card: sign in to the venue and Yan writes it from the photos.")
              : tr("Photograph the dish, say what it is and the price; Yan does the rest.")}
          </p>
        </div>

        {/* Photos: up to three, the first is the cover. */}
        <div className="grid grid-cols-3 gap-2.5">
          {photos.map((p, i) => (
            <div key={p} className="relative aspect-square overflow-hidden rounded-[18px] bg-g-fill">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
              <img src={p} alt="" className="size-full object-cover" />
              {i === 0 && (
                <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">
                  {tr("Cover")}
                </span>
              )}
              <button
                type="button"
                aria-label={tr("Remove")}
                onClick={() => setPhotos(photos.filter((x) => x !== p))}
                className="press absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/55 text-white"
              >
                <X size={14} strokeWidth={2.6} />
              </button>
            </div>
          ))}
          {photos.length < 3 && (
            <label
              htmlFor={fileId}
              className={`press grid cursor-pointer place-items-center rounded-[18px] bg-g-fill text-g-muted ${photos.length ? "aspect-square" : card ? "col-span-3 aspect-[3/1]" : "col-span-3 aspect-[16/9]"}`}
            >
              <span className="flex flex-col items-center gap-2">
                <span className="blue-grad grid size-12 place-items-center rounded-full">
                  <Camera size={22} strokeWidth={2} />
                </span>
                <span className="text-center text-[13.5px] font-semibold">
                  {photos.length ? tr("One more angle") : tr("Take a photo of the dish")}
                </span>
              </span>
            </label>
          )}
          <input
            id={fileId}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])].slice(0, 3 - photos.length);
              if (files.length) {
                haptic("success");
                setPhotos([...photos, ...files.map((f) => URL.createObjectURL(f))]);
              }
              e.target.value = "";
            }}
          />
        </div>

        {!card && (
          <Field label={tr("A few words")} hint={tr("Tap the mic and say it: what it is, the price, spicy or not")}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <TextArea value={note} onChange={setNote} placeholder={tr("Grilled lamb ribs with herbs, 290k")} rows={2} />
              </div>
              <MicButton lang={lang} label={tr("Speak")} size={48} onText={(t) => setNote(t)} />
            </div>
          </Field>
        )}

        {error && <p className="rounded-[16px] bg-[#e5484d]/10 px-4 py-3 text-[14px] font-semibold text-[#e5484d]">{error}</p>}

        {card && (
          <div className={`animate-rise grid gap-5 ${busy ? "pointer-events-none opacity-60" : ""}`}>
            {card.photoTip && (
              <p className="rounded-[16px] bg-g-fill px-4 py-3 text-[13.5px]">
                <b className="font-semibold">{tr("Photo tip")}:</b> {card.photoTip}
              </p>
            )}

            {questions.length > 0 && (
              <div className="grid gap-3 rounded-[20px] bg-g-blue/8 p-4">
                <p className="text-[13px] font-semibold text-g-blue">{tr("Yan is not sure about")}</p>
                {questions.map((q) => (
                  <div key={q.q}>
                    <p className="text-[15px] font-semibold">{q.q}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {q.answers.map((a) => (
                        <button key={a} type="button" onClick={() => answer(q.q, a)} className={chip(false)}>
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-1.5">
              {(["en", "ru", "vi"] as const).map((l) => (
                <button key={l} type="button" onClick={() => setView(l)} className={seg(view === l)}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <Field label={tr("Dish name")}>
              <TextField value={card.name[view]} onChange={(v) => patch({ name: { ...card.name, [view]: v } })} />
            </Field>
            <Field label={tr("Description")}>
              <TextArea value={card.description[view]} onChange={(v) => patch({ description: { ...card.description, [view]: v } })} />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label={tr("Price")} hint={card.priceFrom === "guess" && card.priceWhy ? `${tr("Yan suggests")}: ${card.priceWhy}` : undefined}>
                <TextField value={price} onChange={(v) => setPrice(v.replace(/[^\d.,]/g, ""))} inputMode="decimal" suffix={<Sym />} />
              </Field>
              <Field label={tr("Category")} hint={!card.categoryId && card.newCategory ? `${tr("Yan suggests a new one")}: ${card.newCategory}` : undefined}>
                <select
                  value={card.categoryId || categories[0]!.id}
                  onChange={(e) => patch({ categoryId: e.target.value })}
                  className="h-14 w-full rounded-full bg-g-fill px-5 text-[16px] outline-none focus:ring-2 focus:ring-g-blue/40"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {dish(c.name)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label={tr("Station")}>
              <div className="flex flex-wrap gap-1.5">
                {STATIONS.map((s) => (
                  <button key={s.id} type="button" onClick={() => patch({ station: s.id })} className={seg(card.station === s.id)}>
                    {tr(s.label)}
                  </button>
                ))}
              </div>
            </Field>

            <div className="grid grid-cols-3 gap-3">
              <Field label={tr("Minutes")}>
                <TextField value={String(card.cookMin || "")} onChange={(v) => patch({ cookMin: Number(v.replace(/\D/g, "")) || 0 })} inputMode="numeric" />
              </Field>
              <Field label={tr("Weight, g")}>
                <TextField value={String(card.weight || "")} onChange={(v) => patch({ weight: Number(v.replace(/\D/g, "")) || 0 })} inputMode="numeric" />
              </Field>
              <Field label={tr("kcal")}>
                <TextField value={String(card.kcal || "")} onChange={(v) => patch({ kcal: Number(v.replace(/\D/g, "")) || 0 })} inputMode="numeric" />
              </Field>
            </div>

            <Field label={tr("Spiciness")}>
              <div className="flex flex-wrap gap-1.5">
                {SPICY.map((s, i) => (
                  <button key={s} type="button" onClick={() => patch({ spicy: i })} className={seg(card.spicy === i)}>
                    {tr(s)}
                  </button>
                ))}
              </div>
            </Field>

            <Field label={tr("Allergens")} hint={tr("Yan marks only what the dish surely has. Check before adding.")}>
              <div className="flex flex-wrap gap-2">
                {ALLERGENS.map((a) => (
                  <button key={a} type="button" onClick={() => patch({ allergens: toggle(card.allergens, a) })} className={chip(card.allergens.includes(a))}>
                    {tr(ALLERGEN_LABEL[a]!)}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={tr("Tags")}>
              <div className="flex flex-wrap gap-2">
                {DISH_TAGS.map((t) => (
                  <button key={t} type="button" onClick={() => patch({ tags: toggle(card.tags, t) })} className={chip(card.tags.includes(t))}>
                    {tr(TAG_LABEL[t]!)}
                  </button>
                ))}
              </div>
            </Field>

            <Field label={tr("Tech card draft")} hint={tr("Goes to the tech card for the chef to correct.")}>
              {card.ingredients.length > 0 && (
                <p className="mb-2 px-1 text-[13.5px] text-g-muted">
                  {card.ingredients.map((i) => `${i.name} ${i.grams} g`).join(" · ")}
                </p>
              )}
              <TextArea value={card.method} onChange={(v) => patch({ method: v })} rows={4} />
            </Field>

            {/* Ask Yan to change something, in words or by voice. */}
            <div className="grid gap-2 rounded-[20px] bg-g-fill p-3">
              <p className="px-1 text-[13px] font-semibold text-g-muted">{tr("Ask Yan to change something")}</p>
              <div className="flex items-center gap-2">
                <input
                  value={ask}
                  onChange={(e) => setAsk(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && ask.trim() && void run(ask.trim())}
                  placeholder={tr("Shorter description; it is vegetarian")}
                  className="h-11 min-w-0 flex-1 rounded-full bg-g-card px-4 text-[15px] outline-none placeholder:text-g-faint focus:ring-2 focus:ring-g-blue/40"
                />
                <MicButton lang={lang} label={tr("Speak")} size={44} onText={(t) => setAsk(t)} />
                <button
                  type="button"
                  aria-label={tr("Send")}
                  disabled={!ask.trim()}
                  onClick={() => void run(ask.trim())}
                  className="blue-grad press grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-50"
                >
                  <Send size={18} strokeWidth={2.2} />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setCard(null);
                setAsked([]);
              }}
              className="press flex items-center justify-center gap-2 text-[14px] font-semibold text-g-muted"
            >
              <RotateCcw size={15} strokeWidth={2.2} /> {tr("Start over")}
            </button>
            {busy && <p className="text-center text-[14px] font-semibold text-g-blue">{busy}</p>}
          </div>
        )}
      </div>
    </Sheet>
  );
}
