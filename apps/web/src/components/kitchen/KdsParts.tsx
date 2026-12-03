"use client";

import {
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImagePlus,
  LogOut,
  PackageX,
  PenLine,
  Scale,
  Timer,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { ScrollLock } from "@/lib/scroll-lock";
import { useState } from "react";
import type { MenuItem, Station } from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import {
  stockOf,
  techCardFor,
  techStore,
  type TechCard,
} from "@/lib/techcards";
import { TEAM } from "@/lib/demo-team";
import { logAction } from "@/lib/demo-settings";
import { VENUE_STATIONS, type KdsLine } from "@/lib/demo-kitchen";
import { ArtTile } from "@/components/system/Art";
import { NorthSky } from "@/components/system/NorthSky";
import { PersonPic } from "@/components/system/PersonPic";
import { useDish, useTr } from "@/components/crew/prefs";

/*
 * The station screen's parts (docs/07 §87): tickets packed like Tetris with
 * no holes, a dense ticket (table, where it came from, age as a thin bar on
 * the top edge, one row per dish with a small action), holding a dish opens
 * its tech card, the pass as a slim list, and the station picker.
 */

/** Why the kitchen cannot make a dish: the waiter sees the reason, the bill drops the dish. */
const CANT = [
  { id: "Ran out", icon: PackageX },
  { id: "Equipment broke", icon: Wrench },
  { id: "Product spoiled", icon: TriangleAlert },
  { id: "Other", icon: PenLine },
] as const;

/**
 * Held dish, the station's reference: the gallery (menu photos and the
 * kitchen's plating photos), portion, target time, the tech card with grams,
 * the method written by hand by the chef or the brand barista, what the guest
 * reads, the stop list and "cannot make it" with a reason. Full screen on a
 * phone or tablet, two columns on a desktop or a landscape tablet.
 */
export function DishInfo({
  line,
  item,
  station,
  out,
  onStop,
  onVoid,
  onClose,
}: {
  line: KdsLine;
  item?: MenuItem;
  station: Station;
  out: boolean;
  onStop: () => void;
  /** The kitchen cannot make it: the waiter gets the reason, the bill drops the dish. */
  onVoid?: (reason: string) => void;
  onClose: () => void;
}) {
  const tr = useTr();
  const dish = useDish();
  const name = dish(line.name);
  const saved = techStore.use();
  // The admin's tech card when it is filled in (Menu → dish → Tech card), else the seed one.
  const card = techCardFor(line.itemId, line.name.en, saved);
  const lines = card.lines
    .map((l) => ({ s: stockOf(l.item), q: l.qty }))
    .filter((c) => c.s);
  const grams =
    card.portion ||
    Math.round(
      lines.reduce((n, c) => n + (c.s.unit === "pcs" ? 0 : c.q * 1000), 0),
    );
  const target = station === "bar" ? 4 : station === "cold" ? 7 : 12;
  const photos = [
    ...new Set([
      ...(item?.photos ?? (item?.photo ? [item.photo] : [])),
      ...(card.photos ?? []),
    ]),
  ];
  const [shown, setShown] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.steps);
  // Who writes the method: the people of this station on shift (the chef, the brand barista).
  const writers = TEAM.filter(
    (p) =>
      p.onShift &&
      (station === "bar"
        ? p.roles.includes("bartender")
        : p.roles.includes("cook")),
  );
  const [writer, setWriter] = useState(writers[0]?.handle ?? "");
  const [cant, setCant] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [alsoStop, setAlsoStop] = useState(true);
  const save = (patch: Partial<TechCard>) =>
    techStore.set({ ...techStore.get(), [line.itemId]: { ...card, ...patch } });
  const canVoid = onVoid && !line.voided && line.state !== "ready";
  const unit = station === "bar" ? tr("ml") : tr("g");

  const head = (
    <div>
      <p className="text-[13px] font-semibold text-g-blue">
        {line.qty}× ·{" "}
        {tr(VENUE_STATIONS.find((v) => v.id === station)?.label ?? "")}
      </p>
      <h2 className="text-[28px] leading-tight font-bold tracking-[-0.025em] md:text-[34px]">
        {name}
      </h2>
      {line.note && (
        <p className="mt-1 text-[15px] font-semibold text-g-orange">
          {tr(line.note)}
        </p>
      )}
    </div>
  );

  const gallery = (
    <div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-[24px] bg-g-fill">
        {photos[shown] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={photos[shown]}
            src={photos[shown]}
            alt=""
            className="animate-fade absolute inset-0 size-full object-cover"
          />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-[14px] text-g-muted">
            {tr("No photo yet")}
          </span>
        )}
        {photos.length > 1 && (
          <span className="absolute right-3 bottom-3 rounded-full bg-black/55 px-2.5 py-1 text-[12px] font-semibold text-white tabular-nums">
            {shown + 1} / {photos.length}
          </span>
        )}
      </div>
      <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
        {photos.map((src, i) => (
          <button
            key={src}
            type="button"
            onClick={() => (haptic("tick"), setShown(i))}
            className={`press relative size-16 shrink-0 overflow-hidden rounded-[14px] ${i === shown ? "ring-2 ring-g-blue" : "opacity-80"}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" className="size-full object-cover" />
          </button>
        ))}
        {/* The kitchen's own plating photo: how it should look on the pass. */}
        <label
          className="press grid size-16 shrink-0 cursor-pointer place-items-center rounded-[14px] bg-g-fill text-g-blue"
          aria-label={tr("Add a plating photo")}
        >
          <ImagePlus size={20} strokeWidth={2} />
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              haptic("success");
              save({
                photos: [...(card.photos ?? []), URL.createObjectURL(f)],
              });
              logAction(
                "kitchen",
                "Plating photo added: {dish}",
                false,
                "staff-dima",
                {
                  dish: line.name.en ?? "",
                },
              );
              setShown(photos.length);
            }}
          />
        </label>
      </div>
    </div>
  );

  const guest = item?.description && (
    <section>
      <p className="px-1 text-[13px] font-semibold text-g-ink-2">
        {tr("What the guest reads")}
      </p>
      <p className="mt-1.5 rounded-[20px] bg-g-fill px-4 py-3 text-[14.5px] leading-snug text-g-ink-2">
        {dish(item.description)}
      </p>
    </section>
  );

  const facts = (
    <div className="grid grid-cols-3 gap-2">
      {(
        [
          [Scale, tr("Portion"), grams ? `${grams} ${unit}` : "—"],
          [Timer, tr("Target"), tr("{n} min", { n: target })],
          [
            Clock,
            tr("Total"),
            grams ? `${line.qty} × ${grams}` : `${line.qty}×`,
          ],
        ] as const
      ).map(([Icon, k, v]) => (
        <div key={k} className="rounded-[18px] bg-g-fill p-3">
          <Icon size={16} className="text-g-blue" />
          <p className="mt-1 text-[11.5px] font-semibold text-g-muted">{k}</p>
          <p className="text-[17px] font-bold tabular-nums">{v}</p>
        </div>
      ))}
    </div>
  );

  const techcard = (
    <section>
      <p className="px-1 text-[13px] font-semibold text-g-ink-2">
        {tr("Tech card · one portion")}
      </p>
      {lines.length ? (
        <div className="mt-1.5 overflow-hidden rounded-[20px] bg-g-fill">
          {lines.map((c, i) => (
            <div
              key={c.s.id}
              className={`flex items-center justify-between gap-3 px-4 py-2.5 text-[15px] ${i ? "border-t border-g-line" : ""}`}
            >
              <span className="font-medium">{tr(c.s.name)}</span>
              <span className="font-semibold tabular-nums">
                {c.s.unit === "kg"
                  ? `${Math.round(c.q * 1000)} ${tr("g")}`
                  : c.s.unit === "l"
                    ? `${Math.round(c.q * 1000)} ${tr("ml")}`
                    : `${c.q} ${tr("pcs")}`}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 rounded-[20px] bg-g-fill px-4 py-3 text-[14px] text-g-muted">
          {tr(
            "The tech card is not filled in yet. The admin adds it in Menu → dish → Tech card.",
          )}
        </p>
      )}
    </section>
  );

  const method = (
    <section>
      <div className="flex items-center justify-between px-1">
        <p className="text-[13px] font-semibold text-g-ink-2">
          {tr("How to cook it")}
        </p>
        {!editing && (
          <button
            type="button"
            onClick={() => (
              haptic("light"),
              setDraft(card.steps),
              setEditing(true)
            )}
            className="press flex h-8 items-center gap-1.5 rounded-full bg-g-fill px-3 text-[13px] font-semibold text-g-blue"
          >
            <PenLine size={14} strokeWidth={2.2} />{" "}
            {card.steps ? tr("Edit") : tr("Write")}
          </button>
        )}
      </div>
      {editing ? (
        <div className="mt-1.5 grid gap-2 rounded-[20px] bg-g-fill p-3">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={7}
            autoFocus
            placeholder={tr(
              "Step by step: prep, cooking, plating. Each step on its own line.",
            )}
            className="w-full resize-y rounded-[14px] bg-g-card px-3.5 py-3 text-[15px] leading-relaxed outline-none placeholder:text-g-faint"
          />
          {writers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] font-semibold text-g-muted">
                {tr("Written by")}
              </span>
              {writers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={writer === p.handle}
                  onClick={() => (haptic("tick"), setWriter(p.handle))}
                  className={`press h-8 rounded-full px-3 text-[13px] font-semibold ${writer === p.handle ? "blue-grad" : "bg-g-card"}`}
                >
                  @{p.handle}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="press h-11 flex-1 rounded-full bg-g-card text-[14px] font-semibold"
            >
              {tr("Cancel")}
            </button>
            <button
              type="button"
              onClick={() => {
                haptic("success");
                save({
                  steps: draft.trim(),
                  stepsBy: writer ? `@${writer}` : undefined,
                  stepsAt: new Date().toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                  }),
                });
                logAction(
                  "kitchen",
                  "Cooking method updated: {dish}",
                  false,
                  TEAM.find((p) => p.handle === writer)?.id ?? "staff-dima",
                  { dish: line.name.en ?? "" },
                );
                setEditing(false);
              }}
              className="blue-grad press h-11 flex-1 rounded-full text-[14px] font-semibold"
            >
              {tr("Save")}
            </button>
          </div>
        </div>
      ) : card.steps ? (
        <div className="mt-1.5 rounded-[20px] bg-g-fill px-4 py-3">
          <ol className="grid gap-2">
            {card.steps
              .split("\n")
              .filter((s) => s.trim())
              .map((s, i) => (
                <li key={i} className="flex gap-2.5 text-[15px] leading-snug">
                  <span className="blue-grad grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-bold">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">
                    {tr(s.replace(/^\d+[.)]\s*/, ""))}
                  </span>
                </li>
              ))}
          </ol>
          {card.stepsBy && (
            <p className="mt-3 text-[12.5px] text-g-muted">
              {tr("Written by {who}", { who: card.stepsBy })}
              {card.stepsAt ? ` · ${card.stepsAt}` : ""}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-1.5 rounded-[20px] bg-g-fill px-4 py-3 text-[14px] text-g-muted">
          {tr(
            "No method yet. The chef or the brand barista writes it here, step by step.",
          )}
        </p>
      )}
    </section>
  );

  const actions = (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => (haptic(out ? "light" : "success"), onStop())}
        className={`press flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-semibold ${out ? "bg-g-fill" : "chip-red"}`}
      >
        {out ? <Check size={17} /> : <Ban size={17} />}{" "}
        {tr(out ? "Back on" : "Ran out · stop-list")}
      </button>
      {canVoid &&
        (cant === null ? (
          <button
            type="button"
            onClick={() => (haptic("light"), setCant(""))}
            className="press flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold text-[#e5484d]"
          >
            <X size={17} /> {tr("Cannot make it")}
          </button>
        ) : (
          <div
            ref={(el) =>
              el?.scrollIntoView({ block: "nearest", behavior: "smooth" })
            }
            className="animate-fade grid gap-2 rounded-[22px] bg-g-fill p-3"
          >
            <p className="px-1 text-[13px] font-semibold text-g-ink-2">
              {tr("Why the kitchen cannot make it")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {CANT.map(({ id, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={cant === id}
                  onClick={() => (haptic("tick"), setCant(id))}
                  className={`press flex h-14 items-center gap-2 rounded-[16px] px-3 text-left text-[14px] font-semibold ${cant === id ? "bg-[#e5484d] text-white" : "bg-g-card"}`}
                >
                  <Icon size={18} strokeWidth={2} className="shrink-0" />{" "}
                  {tr(id)}
                </button>
              ))}
            </div>
            {cant === "Other" && (
              <textarea
                value={other}
                onChange={(e) => setOther(e.target.value)}
                rows={2}
                autoFocus
                placeholder={tr(
                  "What happened? The waiter reads it to the guest.",
                )}
                className="w-full resize-none rounded-[14px] bg-g-card px-3.5 py-3 text-[15px] outline-none placeholder:text-g-faint"
              />
            )}
            {cant === "Ran out" && !out && (
              <label className="flex items-center gap-2 px-1 text-[14px]">
                <input
                  type="checkbox"
                  checked={alsoStop}
                  onChange={(e) => setAlsoStop(e.target.checked)}
                  className="size-4 accent-[#2f5bff]"
                />
                {tr("Also put the dish on the stop list")}
              </label>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCant(null)}
                className="press h-11 flex-1 rounded-full bg-g-card text-[14px] font-semibold"
              >
                {tr("Cancel")}
              </button>
              <button
                type="button"
                disabled={!cant || (cant === "Other" && !other.trim())}
                onClick={() => {
                  haptic("success");
                  if (cant === "Ran out" && alsoStop && !out) onStop();
                  onVoid!(cant === "Other" ? other.trim() : cant!);
                }}
                className="press h-11 flex-1 rounded-full bg-[#e5484d] text-[14px] font-semibold text-white disabled:opacity-40"
              >
                {tr("Tell the waiter")}
              </button>
            </div>
          </div>
        ))}
    </div>
  );

  return createPortal(
    <div
      className="animate-fade fixed inset-0 z-[80] flex items-stretch justify-center bg-black/45 md:items-center md:p-6"
      role="dialog"
      aria-label={name}
      onClick={onClose}
    >
      <ScrollLock />
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-rise relative flex w-full flex-col overflow-hidden bg-g-bg text-g-ink md:h-[min(92dvh,880px)] md:max-w-[1180px] md:rounded-[32px] md:shadow-2xl"
      >
        <header className="flex shrink-0 items-center gap-2 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2 md:px-6 md:pt-5">
          <button
            type="button"
            aria-label={tr("Close")}
            onClick={onClose}
            className="press grid size-11 shrink-0 place-items-center rounded-full bg-g-fill"
          >
            <X size={20} strokeWidth={2.2} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] md:overflow-hidden">
          <div className="grid content-start gap-4 px-5 pb-4 md:overflow-y-auto md:px-6 md:pb-8">
            {head}
            {gallery}
            {guest}
          </div>
          <div className="grid content-start gap-4 px-5 pb-10 md:overflow-y-auto md:border-l md:border-g-line md:px-6 md:pt-1 md:pb-8">
            {facts}
            {techcard}
            {method}
            {actions}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** First run on a tablet, or switching: the stations with their load right now and who is on them. */
export function Picker({
  current,
  load,
  onPick,
  onClose,
  onUnpair,
}: {
  current: Station | null;
  load: (s: Station) => { queue: number; oldest: number; ready: number };
  onPick: (s: Station) => void;
  onClose?: () => void;
  onUnpair: () => void;
}) {
  const tr = useTr();
  return (
    <div className="min-h-dvh bg-white text-g-ink">
      <section className="relative isolate px-5 pt-[max(20px,env(safe-area-inset-top))] pb-16 text-white sm:px-8">
        <NorthSky />
        <div className="mx-auto flex max-w-[1040px] items-center gap-2">
          {onClose && (
            <button
              type="button"
              aria-label={tr("Back")}
              onClick={onClose}
              className="press grid size-10 place-items-center rounded-full bg-white/15"
            >
              <ChevronLeft size={22} strokeWidth={2} />
            </button>
          )}
          <span className="flex h-10 items-center gap-2 rounded-full bg-white/15 px-3.5 text-[14px] font-semibold">
            <span className="size-1.5 rounded-full bg-[#5ce0a0]" /> Samarkand ·{" "}
            {tr("Station screen")}
          </span>
          <button
            type="button"
            onClick={onUnpair}
            className="press ml-auto flex h-10 items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-[13px] font-semibold"
          >
            <LogOut size={15} strokeWidth={2.2} /> {tr("Unpair")}
          </button>
        </div>
        <div className="mx-auto mt-8 max-w-[1040px]">
          <h1 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">
            {tr("Which station is this screen?")}
          </h1>
          <p className="mt-1 text-[15px] text-white/75">
            {tr(
              "It only shows that station's dishes. Change it any time from the top bar.",
            )}
          </p>
        </div>
      </section>
      <div className="relative z-10 -mt-10 px-5 pb-10 sm:px-8">
        <div className="mx-auto grid max-w-[1040px] gap-3 md:grid-cols-3">
          {VENUE_STATIONS.map((s, i) => {
            const people = TEAM.filter(
              (p) =>
                p.onShift &&
                (p.stations.includes(s.id) ||
                  s.absorbs.some((a) => p.stations.includes(a))),
            );
            const l = load(s.id);
            const on = current === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onPick(s.id)}
                className={`press relative overflow-hidden rounded-[26px] bg-g-fill p-4 text-left shadow-[0_10px_30px_-18px_rgba(11,11,15,0.35)] animate-rise ${on ? "ring-2 ring-g-blue" : ""}`}
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <span className="flex items-center gap-3">
                  <ArtTile name={s.art} size={52} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[21px] leading-tight font-bold tracking-[-0.02em]">
                      {tr(s.label)}
                    </span>
                    <span className="block truncate text-[13px] text-g-muted">
                      {people.length
                        ? people.map((p) => `@${p.handle}`).join(" · ")
                        : tr("Nobody on shift")}
                    </span>
                  </span>
                  {on ? (
                    <span className="blue-grad grid size-8 shrink-0 place-items-center rounded-full">
                      <Check size={16} strokeWidth={2.8} />
                    </span>
                  ) : (
                    <ChevronRight size={18} className="shrink-0 text-g-faint" />
                  )}
                </span>
                <span className="mt-4 grid grid-cols-3 gap-1.5">
                  {[
                    [tr("In the queue"), String(l.queue), ""],
                    [
                      tr("Longest"),
                      l.oldest ? tr("{n} min", { n: l.oldest }) : "—",
                      l.oldest >= 15
                        ? "text-[#e5484d]"
                        : l.oldest >= 8
                          ? "text-g-orange"
                          : "",
                    ],
                    [
                      tr("At the pass"),
                      String(l.ready),
                      l.ready ? "text-g-green" : "",
                    ],
                  ].map(([k, v, c]) => (
                    <span
                      key={k}
                      className="rounded-[14px] bg-g-card px-2.5 py-2"
                    >
                      <span className="block truncate text-[11px] font-semibold text-g-muted">
                        {k}
                      </span>
                      <span
                        className={`block text-[18px] leading-tight font-bold tabular-nums ${c}`}
                      >
                        {v}
                      </span>
                    </span>
                  ))}
                </span>
                <span className="mt-3 flex -space-x-2">
                  {people.map((p) => (
                    <span
                      key={p.id}
                      className="relative grid size-8 place-items-center overflow-hidden rounded-full bg-g-card text-[12px] font-bold ring-2 ring-[var(--g-fill)]"
                    >
                      <PersonPic p={p} />
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
