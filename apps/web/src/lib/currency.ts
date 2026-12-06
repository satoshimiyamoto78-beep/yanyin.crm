"use client";

import { currencyDigits, currencySymbol, formatMoney, moneyInput, parseMoney } from "@yanyin/domain";
import { createStore } from "./store";

/*
 * The venue's currency on screen (ADR-038). Any ISO 4217 code: the owner picks
 * it in hq → Settings → Currency, the database keeps it on the organization,
 * and every app reads it from there (hq from the access, the waiter phone and
 * the station tablet from device_live, the guest menu from the menu). Amounts
 * are integers in the currency's minor unit (whole units for dong, sum, yen).
 * The demo is in dong.
 */

export const currencyStore = createStore<string>("yanyin:currency", "VND");

export const cur = () => currencyStore.get();
export const useCurrency = () => currencyStore.use();
export function setCurrency(code: string | null | undefined) {
  if (code && /^[A-Z]{3}$/.test(code) && code !== currencyStore.get()) currencyStore.set(code);
}

/** ₫, $, ¥, € … */
export const sym = (c = cur()) => currencySymbol(c);
/** 180,000 ₫ · $12.50 */
export const money = (n: number, c = cur()) => formatMoney(Math.round(n), c);
/** Money that fits a tile: 4.71M ₫, 256k ₫, $1.2k, $12.50. */
export function compactMoney(n: number, c = cur()) {
  const d = currencyDigits(c);
  const v = d ? n / 10 ** d : n;
  const s = sym(c);
  const abs = Math.abs(v);
  const num =
    abs >= 1e9
      ? `${(v / 1e9).toFixed(2).replace(/\.?0+$/, "")}B`
      : abs >= 1e6
        ? `${(v / 1e6).toFixed(abs >= 1e7 ? 1 : 2).replace(/\.?0+$/, "")}M`
        : abs >= (d ? 10_000 : 1_000)
          ? `${Math.round(v / 1e3)}k`
          : d
            ? v.toFixed(Number.isInteger(v) ? 0 : d)
            : String(Math.round(v));
  return formatMoney(0, c).startsWith(s) ? `${s}${num}` : `${num} ${s}`;
}
/** Typed text → integer minor units. */
export const toMinor = (text: string, c = cur()) => parseMoney(text, c);
/** Integer minor units → what a money field shows. */
export const fromMinor = (n: number, c = cur()) => moneyInput(n, c);
/** A number in the currency's major units (for charts and plain text). */
export const major = (n: number, c = cur()) => n / 10 ** currencyDigits(c);
