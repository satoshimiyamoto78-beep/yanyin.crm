"use client";

import {
  AlertTriangle,
  ChefHat,
  ClipboardCheck,
  Minus,
  PackageCheck,
  Phone,
  Plus,
  Truck,
} from "lucide-react";
import { useState } from "react";
import { haptic } from "@/lib/haptics";
import {
  expiryStore,
  movementsStore,
  prepsStore,
  purchasesStore,
  STOCK,
  stockStore,
  SUPPLIERS,
  type Prep,
  type Purchase,
  type Supplier,
} from "@/lib/demo-stock";
import { expensesStore } from "@/lib/demo-books";
import { logAction } from "@/lib/demo-settings";
import { Sheet } from "@/components/guest/ui";
import { compactMoney } from "@/components/crew/CrewApp";
import { useTr } from "@/components/crew/prefs";

/*
 * Stock in depth (docs/07 §96): receiving checked line by line (short, more,
 * a new price, the expiry date) that writes the supplier's bill to Finance;
 * preps made in batches from their own tech card; a count with the money
 * difference; and a card per supplier with their price list and orders.
 */

const r1 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number, u: string) => `${r1(n).toLocaleString("en-US")} ${u}`;

function Step({ value, onChange, step = 1 }: { value: number; onChange: (n: number) => void; step?: number }) {
  return (
    <span className="flex h-10 shrink-0 items-center gap-1 rounded-full bg-g-card p-1">
      <button type="button" aria-label="−" onClick={() => (haptic("tick"), onChange(Math.max(0, r1(value - step))))} className="press grid size-8 place-items-center rounded-full bg-g-fill">
        <Minus size={14} />
      </button>
      <span className="w-12 text-center text-[14px] font-bold tabular-nums">{r1(value)}</span>
      <button type="button" aria-label="+" onClick={() => (haptic("tick"), onChange(r1(value + step)))} className="press grid size-8 place-items-center rounded-full bg-g-fill">
        <Plus size={14} />
      </button>
    </span>
  );
}

/** Receive a delivery: each line as ordered, change what really came and at what price. */
export function ReceiveSheet({
  order,
  unit,
  onClose,
  notify,
}: {
  order: Purchase;
  unit: (u: string) => string;
  onClose: () => void;
  notify: (t: string) => void;
}) {
  const tr = useTr();
  const sup = SUPPLIERS.find((s) => s.id === order.supplier)!;
  const [got, setGot] = useState<Record<string, number>>(Object.fromEntries(order.lines.map((l) => [l.item, l.qty])));
  const [price, setPrice] = useState<Record<string, number>>(Object.fromEntries(order.lines.map((l) => [l.item, STOCK.find((i) => i.id === l.item)!.cost])));
  const [days, setDays] = useState<Record<string, number>>({});
  const rows = order.lines.map((l) => {
    const it = STOCK.find((i) => i.id === l.item)!;
    const q = got[l.item] ?? 0;
    const p = price[l.item] ?? it.cost;
    return { l, it, q, p, short: r1(l.qty - q), dearer: p - it.cost };
  });
  const issues = rows.filter((r) => r.short !== 0 || r.dearer !== 0);
  const sum = rows.reduce((n, r) => n + r.q * r.p, 0);
  const receive = () => {
    const qty = { ...stockStore.get() };
    const moves = { ...movementsStore.get() };
    const exp = { ...expiryStore.get() };
    rows.forEach((r) => {
      qty[r.it.id] = r1((qty[r.it.id] ?? 0) + r.q);
      moves[r.it.id] = [{ at: tr("Now"), kind: "delivery", qty: r.q, note: `${sup.name} · ${order.id}${r.short ? ` · ${tr("short {n}", { n: fmt(r.short, unit(r.it.unit)) })}` : ""}` }, ...(moves[r.it.id] ?? [])];
      if (days[r.it.id]) exp[r.it.id] = days[r.it.id]!;
    });
    stockStore.set(qty);
    movementsStore.set(moves);
    expiryStore.set(exp);
    purchasesStore.set(purchasesStore.get().map((x) => (x.id === order.id ? { ...x, status: "received" } : x)));
    // The supplier's bill goes to Finance → Expenses, due by their terms.
    expensesStore.set([
      { id: `ex-${order.id}`, date: "2 Dec", due: "9 Dec", dueIn: 7, who: sup.name, line: "Food and drinks", amount: Math.round(sum), status: "due", doc: order.id, from: "purchase" },
      ...expensesStore.get(),
    ]);
    logAction("stock", `Received ${order.id} from ${sup.name} · ${compactMoney(sum)}${issues.length ? ` · ${issues.length} differences` : ""}`, true);
    haptic("success");
    notify(issues.length ? tr("Received with {n} differences · the claim is in the order", { n: issues.length }) : tr("Delivery received · stock updated"));
    onClose();
  };
  return (
    <Sheet
      open
      wide
      onClose={onClose}
      label={order.id}
      footer={
        <button type="button" onClick={receive} className="blue-grad press flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold tabular-nums">
          <PackageCheck size={18} /> {tr("Receive")} · {compactMoney(sum)}
        </button>
      }
    >
      <div className="grid gap-4 px-5 pt-1 pb-10">
        <div>
          <h2 className="text-[28px] leading-tight font-bold tracking-[-0.025em]">{sup.name}</h2>
          <p className="text-[14px] text-g-muted">
            {order.id} · {tr("check each line against the boxes")}
          </p>
        </div>
        <div className="grid gap-2">
          {rows.map((r) => (
            <div key={r.it.id} className="rounded-[22px] bg-g-fill p-3.5">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15.5px] font-semibold">{tr(r.it.name)}</span>
                  <span className="block text-[12.5px] text-g-muted tabular-nums">
                    {tr("ordered {q}", { q: fmt(r.l.qty, unit(r.it.unit)) })}
                  </span>
                </span>
                <Step value={r.q} onChange={(n) => setGot({ ...got, [r.it.id]: n })} step={r.it.unit === "pcs" ? 1 : 0.5} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12.5px]">
                <span className="flex h-8 items-center gap-1 rounded-full bg-g-card px-3 font-semibold tabular-nums">
                  {tr("price")}
                  <input
                    inputMode="numeric"
                    aria-label={tr("price")}
                    value={r.p.toLocaleString("en-US")}
                    onChange={(e) => setPrice({ ...price, [r.it.id]: Number(e.target.value.replace(/\D/g, "")) })}
                    className="w-20 bg-transparent text-right outline-none"
                  />
                  ₫
                </span>
                {[1, 3, 7, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={days[r.it.id] === d}
                    onClick={() => (haptic("tick"), setDays({ ...days, [r.it.id]: d }))}
                    className={`press h-8 rounded-full px-3 font-semibold ${days[r.it.id] === d ? "blue-grad" : "bg-g-card text-g-ink-2"}`}
                  >
                    {tr("keeps {n} d", { n: d })}
                  </button>
                ))}
              </div>
              {(r.short !== 0 || r.dearer !== 0) && (
                <p className="mt-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-g-orange">
                  <AlertTriangle size={13} />
                  {r.short > 0 && tr("short {n}", { n: fmt(r.short, unit(r.it.unit)) })}
                  {r.short < 0 && tr("more by {n}", { n: fmt(-r.short, unit(r.it.unit)) })}
                  {r.short !== 0 && r.dearer !== 0 && " · "}
                  {r.dearer !== 0 && tr("price {d} per unit", { d: `${r.dearer > 0 ? "+" : "−"}${compactMoney(Math.abs(r.dearer))}` })}
                </p>
              )}
            </div>
          ))}
        </div>
        <p className="px-1 text-[12.5px] text-g-muted">
          {tr("Stock goes up by what really came. The supplier's bill lands in Finance → Expenses; differences are kept for the claim.")}
        </p>
      </div>
    </Sheet>
  );
}

/** Preps: made in batches from their own tech card, used by the dishes. */
export function PrepsView({ unit, notify }: { unit: (u: string) => string; notify: (t: string) => void }) {
  const tr = useTr();
  const preps = prepsStore.use();
  const qty = stockStore.use();
  const [open, setOpen] = useState<Prep | null>(null);
  const [batches, setBatches] = useState(1);
  const make = (p: Prep, n: number) => {
    const next = { ...qty };
    const moves = { ...movementsStore.get() };
    p.uses.forEach(([id, q]) => {
      next[id] = r1((next[id] ?? 0) - q * n);
      moves[id] = [{ at: tr("Now"), kind: "sale", qty: -q * n, note: tr("Into the prep: {p}", { p: tr(p.name) }) }, ...(moves[id] ?? [])];
    });
    stockStore.set(next);
    movementsStore.set(moves);
    prepsStore.set(preps.map((x) => (x.id === p.id ? { ...x, qty: r1(x.qty + p.yields * n), madeAt: tr("Now") } : x)));
    logAction("stock", `Made ${n}× ${p.name}`, false, "staff-dima");
    haptic("success");
    notify(tr("{p}: +{q} · ingredients written off", { p: tr(p.name), q: fmt(p.yields * n, unit(p.unit)) }));
    setOpen(null);
  };
  return (
    <div className="grid gap-2">
      <p className="px-1 text-[13px] text-g-muted">
        {tr("A prep has its own tech card. Making a batch writes off its ingredients; dishes then use the prep.")}
      </p>
      <div className="stagger grid gap-2 md:grid-cols-2">
        {preps.map((p) => {
          const cost = p.uses.reduce((n, [id, q]) => n + q * (STOCK.find((i) => i.id === id)?.cost ?? 0), 0) / p.yields;
          return (
            <button key={p.id} type="button" onClick={() => (haptic("light"), setBatches(1), setOpen(p))} className="press flex items-center gap-3 rounded-[22px] bg-g-fill p-3.5 text-left">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-g-card text-g-blue">
                <ChefHat size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{tr(p.name)}</span>
                <span className="block truncate text-[12.5px] text-g-muted">
                  {tr("made {t}", { t: (p.madeAt ?? "—").replace(/\b(Today|Yesterday|Now)\b/g, (m) => tr(m)) })} · {tr("keeps {n} h", { n: p.keepsHours })} · {compactMoney(cost)}/{unit(p.unit)}
                </span>
              </span>
              <span className="shrink-0 text-[16px] font-bold tabular-nums">{fmt(p.qty, unit(p.unit))}</span>
            </button>
          );
        })}
      </div>
      {open && (
        <Sheet
          open
          onClose={() => setOpen(null)}
          label={tr(open.name)}
          footer={
            <button type="button" onClick={() => make(open, batches)} className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold tabular-nums">
              {tr("Make {n} batch|Make {n} batches", { n: batches })} · +{fmt(open.yields * batches, unit(open.unit))}
            </button>
          }
        >
          <div className="grid gap-4 px-5 pt-1 pb-10">
            <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em]">{tr(open.name)}</h2>
            <div className="flex items-center justify-between rounded-full bg-g-fill py-1.5 pr-1.5 pl-4 text-[15px] font-semibold">
              {tr("Batches")}
              <Step value={batches} onChange={(n) => setBatches(Math.max(1, n))} />
            </div>
            <div className="overflow-hidden rounded-[22px] bg-g-fill">
              {open.uses.map(([id, q], i) => {
                const it = STOCK.find((x) => x.id === id)!;
                const enough = (qty[id] ?? 0) >= q * batches;
                return (
                  <div key={id} className={`flex items-center justify-between gap-3 px-4 py-2.5 text-[15px] ${i ? "border-t border-g-line" : ""}`}>
                    <span className="font-medium">{tr(it.name)}</span>
                    <span className={`font-semibold tabular-nums ${enough ? "" : "text-[#e5484d]"}`}>
                      {fmt(q * batches, unit(it.unit))}
                      <span className="ml-1.5 text-[12px] font-medium text-g-muted">/ {fmt(qty[id] ?? 0, unit(it.unit))}</span>
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="px-1 text-[12.5px] text-g-muted">
              {tr("Gives {q}, keeps {n} hours. The kitchen sees what is left and when it expires.", { q: fmt(open.yields * batches, unit(open.unit)), n: open.keepsHours })}
            </p>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** A count: what should be on the shelf, what is, and the difference in money. */
export function CountView({ unit, notify }: { unit: (u: string) => string; notify: (t: string) => void }) {
  const tr = useTr();
  const qty = stockStore.use();
  const [fact, setFact] = useState<Record<string, number>>({});
  const rows = STOCK.map((it) => {
    const want = qty[it.id] ?? 0;
    const has = fact[it.id] ?? want;
    return { it, want, has, diff: r1(has - want), money: (has - want) * it.cost };
  });
  const counted = Object.keys(fact).length;
  const money = rows.reduce((n, r) => n + r.money, 0);
  const finish = () => {
    const next = { ...qty };
    const moves = { ...movementsStore.get() };
    rows.filter((r) => r.diff !== 0).forEach((r) => {
      next[r.it.id] = r.has;
      moves[r.it.id] = [{ at: tr("Now"), kind: "count", qty: r.diff, note: tr("Stock count") }, ...(moves[r.it.id] ?? [])];
    });
    stockStore.set(next);
    movementsStore.set(moves);
    logAction("stock", `Stock count · ${counted} items · ${money >= 0 ? "+" : "−"}${compactMoney(Math.abs(money))}`, true);
    setFact({});
    haptic("success");
    notify(tr("Count saved · the difference went to the report"));
  };
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3 rounded-[22px] bg-g-fill p-4">
        <ClipboardCheck size={22} className="shrink-0 text-g-blue" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">{tr("{a} of {b} counted", { a: counted, b: STOCK.length })}</span>
          <span className={`block text-[13px] font-semibold tabular-nums ${money < 0 ? "text-[#e5484d]" : money > 0 ? "text-g-green" : "text-g-muted"}`}>
            {tr("Difference")} {money >= 0 ? "+" : "−"}
            {compactMoney(Math.abs(money))}
          </span>
        </span>
        <button type="button" disabled={!counted} onClick={finish} className="blue-grad press h-10 shrink-0 rounded-full px-4 text-[14px] font-semibold">
          {tr("Finish")}
        </button>
      </div>
      <div className="overflow-hidden rounded-[22px] bg-g-fill">
        {rows.map((r, i) => (
          <div key={r.it.id} className={`flex items-center gap-3 px-4 py-2.5 ${i ? "border-t border-g-line" : ""}`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">{tr(r.it.name)}</span>
              <span className="block text-[12.5px] text-g-muted tabular-nums">
                {tr("should be {q}", { q: fmt(r.want, unit(r.it.unit)) })}
                {r.diff !== 0 && (
                  <span className={r.diff < 0 ? "font-semibold text-[#e5484d]" : "font-semibold text-g-green"}>
                    {" "}
                    · {r.diff > 0 ? "+" : ""}
                    {fmt(r.diff, unit(r.it.unit))} · {compactMoney(Math.abs(r.money))}
                  </span>
                )}
              </span>
            </span>
            <Step value={r.has} onChange={(n) => setFact({ ...fact, [r.it.id]: n })} step={r.it.unit === "pcs" ? 1 : 0.1} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A supplier's card: contact, delivery days, price list, orders. */
export function SupplierSheet({
  s,
  unit,
  onClose,
  onOrder,
}: {
  s: Supplier;
  unit: (u: string) => string;
  onClose: () => void;
  onOrder: (po: string) => void;
}) {
  const tr = useTr();
  const purchases = purchasesStore.use().filter((p) => p.supplier === s.id);
  const items = STOCK.filter((i) => i.supplier === s.id);
  const spent = purchases.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.qty * (STOCK.find((i) => i.id === l.item)?.cost ?? 0), 0), 0);
  return (
    <Sheet open wide onClose={onClose} label={s.name}>
      <div className="grid gap-4 px-5 pt-1 pb-10 md:grid-cols-2 md:items-start">
        <div className="grid gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-14 shrink-0 place-items-center rounded-full bg-g-fill text-g-blue">
              <Truck size={24} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[24px] leading-tight font-bold tracking-[-0.02em]">{s.name}</span>
              <span className="block text-[13px] text-g-muted">
                {tr("Brings on {d}", { d: tr(s.days) })}
              </span>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <a href={`tel:${s.phone.replace(/\s/g, "")}`} className="press flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[14.5px] font-semibold">
              <Phone size={16} className="text-g-blue" /> {tr("Call")}
            </a>
            <a href={`https://zalo.me/${s.phone.replace(/\D/g, "")}`} className="press flex h-12 items-center justify-center rounded-full bg-g-fill text-[14.5px] font-semibold">
              Zalo
            </a>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[20px] bg-g-fill p-3">
              <p className="text-[12px] font-semibold text-g-muted">{tr("Orders")}</p>
              <p className="text-[22px] font-bold tabular-nums">{purchases.length}</p>
            </div>
            <div className="rounded-[20px] bg-g-fill p-3">
              <p className="text-[12px] font-semibold text-g-muted">{tr("Bought")}</p>
              <p className="text-[22px] font-bold tabular-nums">{compactMoney(spent)}</p>
            </div>
          </div>
        </div>
        <div className="grid gap-3">
          <div>
            <p className="mb-1.5 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Price list")}</p>
            <div className="overflow-hidden rounded-[22px] bg-g-fill">
              {items.map((it, i) => (
                <div key={it.id} className={`flex items-center justify-between gap-3 px-4 py-2.5 text-[15px] ${i ? "border-t border-g-line" : ""}`}>
                  <span className="truncate font-medium">{tr(it.name)}</span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {compactMoney(it.cost)}/{unit(it.unit)}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Orders")}</p>
            <div className="grid gap-1.5">
              {purchases.map((p) => (
                <button key={p.id} type="button" onClick={() => onOrder(p.id)} className="press flex items-center justify-between rounded-full bg-g-fill px-4 py-3 text-left text-[14px]">
                  <span className="font-semibold">{p.id}</span>
                  <span className="text-g-muted">
                    {p.at} · {tr(p.status === "received" ? "Received" : p.status === "sent" ? "On the way" : "Draft")}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
