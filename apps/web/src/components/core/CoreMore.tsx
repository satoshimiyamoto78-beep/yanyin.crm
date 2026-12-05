"use client";

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Globe2,
  PhoneCall,
  Plus,
  Server,
} from "lucide-react";
import { useState } from "react";
import { haptic } from "@/lib/haptics";
import { createStore } from "@/lib/store";
import { Sheet } from "@/components/guest/ui";
import { SectionTile } from "@/components/system/Kit";
import type { ArtName } from "@/components/system/Art";
import { useTr } from "@/components/crew/prefs";

/*
 * The founder's console, deeper (docs/07 §98): venue health (who is slipping
 * away before they cancel), country packs (what each country needs: money,
 * taxes, e-invoices, payments, languages) and incidents (what is down, who is
 * affected, the timeline). "More" on the phone lists every section.
 */

export type HealthVenue = {
  id: string;
  name: string;
  /** Orders per day, last 14 days. */
  orders: number[];
  staffActive: number;
  staff: number;
  lastSeen: string;
  setup: number;
};

/** 0–100 from activity trend, staff using the apps, setup done. */
export function healthOf(v: HealthVenue) {
  const a = v.orders.slice(-7).reduce((x, y) => x + y, 0);
  const b = v.orders.slice(0, 7).reduce((x, y) => x + y, 0) || 1;
  const trend = Math.min(1.2, a / b);
  const staff = v.staff ? v.staffActive / v.staff : 0;
  return Math.round(Math.min(100, trend * 45 + staff * 35 + (v.setup / 100) * 20));
}

export function HealthView({ venues, onOpen }: { venues: HealthVenue[]; onOpen: (id: string) => void }) {
  const tr = useTr();
  const rows = [...venues].sort((a, b) => healthOf(a) - healthOf(b));
  return (
    <div className="grid gap-3">
      <p className="px-1 text-[13px] text-g-muted">
        {tr("Lowest first. A falling line, staff not opening the apps or an unfinished setup is where a venue starts to leave.")}
      </p>
      <div className="stagger grid gap-2 md:grid-cols-2">
        {rows.map((v) => {
          const h = healthOf(v);
          const max = Math.max(...v.orders, 1);
          const tone = h >= 70 ? "text-g-green" : h >= 45 ? "text-g-orange" : "text-[#e5484d]";
          const bar = h >= 70 ? "bg-g-green" : h >= 45 ? "bg-g-orange" : "bg-[#e5484d]";
          return (
            <button key={v.id} type="button" onClick={() => (haptic("light"), onOpen(v.id))} className="press rounded-[22px] bg-g-fill p-4 text-left">
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-[17px] font-bold">{v.name}</span>
                <span className={`shrink-0 text-[22px] font-bold tabular-nums ${tone}`}>{h}</span>
              </span>
              <span className="mt-2 flex h-10 items-end gap-[3px]">
                {v.orders.map((o, i) => (
                  <span key={i} className={`flex-1 rounded-full ${i >= 7 ? bar : "bg-g-line"}`} style={{ height: `${Math.max(8, (o / max) * 100)}%` }} />
                ))}
              </span>
              <span className="mt-2 block text-[12.5px] text-g-muted">
                {tr("{a} of {b} staff use the apps", { a: v.staffActive, b: v.staff })} · {tr("setup {p}%", { p: v.setup })} · {tr("last seen {t}", { t: tr(v.lastSeen) })}
              </span>
              {h < 45 && (
                <span className="mt-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-[#e5484d]">
                  <PhoneCall size={13} /> {tr("Call them this week")}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type Pack = {
  id: string;
  name: string;
  status: "live" | "building" | "planned";
  currency: string;
  vat: string;
  einvoice: string;
  payments: string[];
  langs: string[];
  fiscal: string;
  venues: number;
};
const PACKS: Pack[] = [
  { id: "vn", name: "Vietnam", status: "live", currency: "VND ₫", vat: "8% → 10% (2027)", einvoice: "MISA, Viettel, VNPT, BKAV", payments: ["VietQR", "MoMo", "ZaloPay", "Cards"], langs: ["vi", "en", "ru", "ko", "zh"], fiscal: "POS e-invoice per bill (Decree 70/2025)", venues: 5 },
  { id: "uz", name: "Uzbekistan", status: "building", currency: "UZS", vat: "12%", einvoice: "Soliq OFD (online cash register)", payments: ["Payme", "Click", "Uzum", "Cards"], langs: ["uz", "ru", "en"], fiscal: "Online cash register, fiscal receipt per bill", venues: 0 },
  { id: "tj", name: "Tajikistan", status: "planned", currency: "TJS", vat: "14%", einvoice: "Fiscal module of the Tax Committee", payments: ["Alif", "Dushanbe City", "Cards"], langs: ["tg", "ru", "en"], fiscal: "Fiscal receipt per bill", venues: 0 },
];

export function CountriesView() {
  const tr = useTr();
  const [open, setOpen] = useState<Pack | null>(null);
  return (
    <div className="grid gap-3">
      <p className="px-1 text-[13px] text-g-muted">
        {tr("A country pack is everything a venue there needs: currency, taxes, e-invoices, payments, languages. The core stays the same.")}
      </p>
      <div className="stagger grid gap-2 md:grid-cols-3">
        {PACKS.map((p) => (
          <button key={p.id} type="button" onClick={() => (haptic("light"), setOpen(p))} className="press rounded-[22px] bg-g-fill p-4 text-left">
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[18px] font-bold">
                <Globe2 size={18} className="text-g-blue" /> {tr(p.name)}
              </span>
              <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${p.status === "live" ? "chip-green" : p.status === "building" ? "chip-blue" : "chip-gray"}`}>
                {tr(p.status === "live" ? "Live" : p.status === "building" ? "Building" : "Planned")}
              </span>
            </span>
            <span className="mt-2 block text-[13px] text-g-muted">
              {p.currency} · {tr("VAT")} {p.vat}
            </span>
            <span className="mt-0.5 block truncate text-[13px] text-g-muted">{p.payments.join(" · ")}</span>
            <span className="mt-2 block text-[13px] font-semibold">{tr("{n} venues", { n: p.venues })}</span>
          </button>
        ))}
      </div>
      {open && (
        <Sheet open onClose={() => setOpen(null)} label={tr(open.name)}>
          <div className="grid gap-4 px-5 pt-1 pb-10">
            <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{tr(open.name)}</h2>
            <div className="overflow-hidden rounded-[22px] bg-g-fill">
              {(
                [
                  ["Currency", open.currency],
                  ["VAT", open.vat],
                  ["Receipts", tr(open.fiscal)],
                  ["E-invoices", open.einvoice],
                  ["Payments", open.payments.join(", ")],
                  ["Languages", open.langs.join(", ").toUpperCase()],
                ] as const
              ).map(([k, v], i) => (
                <div key={k} className={`flex items-start justify-between gap-3 px-4 py-3 ${i ? "border-t border-g-line" : ""}`}>
                  <span className="shrink-0 text-[14.5px] font-semibold">{tr(k)}</span>
                  <span className="text-right text-[14px] text-g-muted">{v}</span>
                </div>
              ))}
            </div>
            <p className="px-1 text-[12.5px] text-g-muted">
              {tr("A venue picks its country once, at setup; the pack switches on its money, taxes and payments.")}
            </p>
          </div>
        </Sheet>
      )}
    </div>
  );
}

type Incident = {
  id: string;
  title: string;
  service: string;
  status: "open" | "watching" | "resolved";
  started: string;
  venues: number;
  updates: { at: string; text: string }[];
};
const incidentsStore = createStore<Incident[]>("yanyin:core-incidents", [
  {
    id: "inc-12",
    title: "Viettel e-invoices slow",
    service: "E-invoices",
    status: "watching",
    started: "Today 11:20",
    venues: 1,
    updates: [
      { at: "11:20", text: "Viettel answers in 40 s instead of 2 s; bills queue and resend." },
      { at: "11:45", text: "Queue is draining; no bill lost." },
    ],
  },
  {
    id: "inc-11",
    title: "Kitchen screens reconnecting",
    service: "Realtime",
    status: "resolved",
    started: "28 Nov 19:05",
    venues: 3,
    updates: [
      { at: "19:05", text: "Station screens lost the live connection for 2 minutes." },
      { at: "19:07", text: "Reconnected; tickets were kept on the tablets and synced." },
    ],
  },
], { sync: "platform" });
const SERVICES = ["Ordering", "Station screens", "Payments (VietQR)", "E-invoices", "Yan", "Realtime"];

export function IncidentsView({ say }: { say: (t: string) => void }) {
  const tr = useTr();
  const list = incidentsStore.use();
  const [open, setOpen] = useState<Incident | null>(null);
  const down = new Set(list.filter((i) => i.status !== "resolved").map((i) => i.service));
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        {SERVICES.map((s) => {
          const bad = [...down].some((d) => s.startsWith(d) || d.startsWith(s.split(" ")[0]!));
          return (
            <span key={s} className="flex items-center gap-2 rounded-full bg-g-fill px-4 py-3 text-[14px] font-semibold">
              {bad ? <AlertTriangle size={16} className="shrink-0 text-g-orange" /> : <CheckCircle2 size={16} className="shrink-0 text-g-green" />}
              <span className="truncate">{tr(s)}</span>
            </span>
          );
        })}
      </div>
      <div className="grid gap-2">
        {list.map((i) => (
          <button key={i.id} type="button" onClick={() => (haptic("light"), setOpen(i))} className="press flex items-center gap-3 rounded-[22px] bg-g-fill p-4 text-left">
            <span className={`grid size-10 shrink-0 place-items-center rounded-full ${i.status === "resolved" ? "chip-green" : "chip-orange"}`}>
              {i.status === "resolved" ? <CheckCircle2 size={18} /> : <Activity size={18} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">{tr(i.title)}</span>
              <span className="block truncate text-[12.5px] text-g-muted">
                {tr(i.service)} · {tr(i.started)} · {tr("{n} venues affected", { n: i.venues })}
              </span>
            </span>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${i.status === "resolved" ? "chip-green" : i.status === "watching" ? "chip-blue" : "chip-red"}`}>
              {tr(i.status === "resolved" ? "Resolved" : i.status === "watching" ? "Watching" : "Open")}
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          incidentsStore.set([
            { id: `inc-${13 + list.length - 2}`, title: "New incident", service: "Ordering", status: "open", started: "Now", venues: 0, updates: [{ at: "now", text: "Opened by the platform owner." }] },
            ...list,
          ]);
          haptic("success");
          say(tr("Incident opened · venues see a notice in their console"));
        }}
        className="press flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold"
      >
        <Plus size={17} className="text-g-blue" /> {tr("Open an incident")}
      </button>
      {open && (
        <Sheet open onClose={() => setOpen(null)} label={tr(open.title)}>
          <div className="grid gap-4 px-5 pt-1 pb-10">
            <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em]">{tr(open.title)}</h2>
            <p className="text-[14px] text-g-muted">
              <Server size={14} className="mr-1 inline" /> {tr(open.service)} · {tr(open.started)}
            </p>
            <div className="grid gap-2">
              {open.updates.map((u, i) => (
                <p key={i} className="rounded-[20px] bg-g-fill p-3.5 text-[14px]">
                  <span className="font-semibold tabular-nums">{u.at}</span> · {tr(u.text)}
                </p>
              ))}
            </div>
            {open.status !== "resolved" && (
              <button
                type="button"
                onClick={() => {
                  incidentsStore.set(list.map((x) => (x.id === open.id ? { ...x, status: "resolved", updates: [...x.updates, { at: "now", text: "Resolved." }] } : x)));
                  haptic("success");
                  say(tr("Marked resolved"));
                  setOpen(null);
                }}
                className="blue-grad press h-12 rounded-full text-[15px] font-semibold"
              >
                {tr("Mark resolved")}
              </button>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** On the phone: every section of the console as tiles. */
export function MoreList({ items, onPick }: { items: { id: string; label: string; sub: string; art: ArtName }[]; onPick: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {items.map((i) => (
        <SectionTile key={i.id} art={i.art} title={i.label} sub={i.sub} onClick={() => onPick(i.id)} />
      ))}
    </div>
  );
}
