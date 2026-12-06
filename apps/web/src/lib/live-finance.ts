import { authRpc, failed } from "./auth";
import { createStore } from "./store";

/*
 * The owner's books from the venue's records (ADR-040): cost of products from
 * the stock write-offs, quest bonuses, discounts and cancelled dishes, and the
 * alerts the database raised (stock out or low, a bill the phone counted
 * differently). Read with the console; an admin without finance rights simply
 * gets nothing here.
 */

export type FinanceMonth = { month: string; food: number; drinks: number; bonus: number };
export type FinanceRefund = { at: string; bill: number; who: string; reason: string; kind: "discount" | "void"; amount: number };
export type FinanceAlert = {
  id: number;
  type: "stock.out" | "stock.low" | "payment.mismatch";
  at: string;
  data: { name?: string; unit?: string; qty?: number; min?: number; stopped?: string; sent?: number; due?: number; device?: string };
};
export type FinanceLive = { months: FinanceMonth[]; refunds: FinanceRefund[]; alerts: FinanceAlert[] };

export const financeLive = createStore<FinanceLive | null>("yanyin:finance-live", null, { live: null });

export async function loadFinance(location: string) {
  const r = await authRpc<FinanceLive>("hq_finance", { location });
  if (!failed(r)) financeLive.set(r);
  return r;
}

/** One month's recorded costs ("2026-11"), zero when nothing was written off. */
export const monthCosts = (key: string) => financeLive.get()?.months.find((m) => m.month === key);

/** The alerts as short lines for Yan and the overview. */
export function alertLines(): string[] {
  return (financeLive.get()?.alerts ?? []).map((a) =>
    a.type === "stock.out"
      ? `${a.at.slice(0, 16)} stock out: ${a.data.name} (${a.data.qty} ${a.data.unit})${a.data.stopped ? `, stopped dishes: ${a.data.stopped}` : ""}`
      : a.type === "stock.low"
        ? `${a.at.slice(0, 16)} stock low: ${a.data.name} ${a.data.qty} ${a.data.unit} (min ${a.data.min})`
        : `${a.at.slice(0, 16)} bill sum mismatch: the phone ${a.data.device} sent ${a.data.sent}, the bill was ${a.data.due} (recorded the bill)`,
  );
}
