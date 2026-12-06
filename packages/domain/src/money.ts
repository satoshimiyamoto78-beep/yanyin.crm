import type { Currency, Lang } from "./types";

const LOCALES: Record<Lang, string> = {
  en: "en-US",
  ru: "ru-RU",
  vi: "vi-VN",
  ko: "ko-KR",
  zh: "zh-CN",
};

/* Amounts are integers in the currency's minor unit (cents, fen, diram). Where
   the minor unit is not used in practice (dong, sum, won, yen) the amount is
   whole units. */
const WHOLE = new Set(["VND", "UZS", "KRW", "JPY", "IDR", "KZT", "CLP", "ISK", "HUF", "TWD", "LAK", "KHR", "MMK", "IRR"]);
const digitCache = new Map<string, number>();

/** How many digits after the point the currency is kept in. */
export function currencyDigits(currency: Currency): number {
  const c = currency.toUpperCase();
  if (WHOLE.has(c)) return 0;
  let d = digitCache.get(c);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat("en", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      d = 2;
    }
    digitCache.set(c, d);
  }
  return d;
}

/** The sign people know: ₫, $, ¥, €, ₸; the code when there is none. */
export function currencySymbol(currency: Currency, lang: Lang = "en"): string {
  const c = currency.toUpperCase();
  if (c === "VND") return "₫";
  if (c === "UZS") return "сум";
  if (c === "TJS") return "сом";
  try {
    const part = new Intl.NumberFormat(LOCALES[lang] ?? "en-US", { style: "currency", currency: c, currencyDisplay: "narrowSymbol" })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return part?.value ?? c;
  } catch {
    return c;
  }
}

/** Symbols written before the number ($12.50, ¥80, €9.90); others after (180,000 ₫). */
const BEFORE = new Set(["$", "¥", "€", "£", "₩", "₹", "₱", "฿", "₺", "₪", "R$", "A$", "C$", "HK$", "S$", "NT$"]);

/** An amount (integer, minor units) as people read it: "180,000 ₫", "$12.50", "¥88.00". */
export function formatMoney(amount: number, currency: Currency, lang: Lang = "en"): string {
  const digits = currencyDigits(currency);
  const value = digits === 0 ? amount : amount / 10 ** digits;
  const formatted = new Intl.NumberFormat(LOCALES[lang] ?? "en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  const sym = currencySymbol(currency, lang);
  if (BEFORE.has(sym)) return value < 0 ? `−${sym}${formatted.replace(/^-/, "")}` : `${sym}${formatted}`;
  return `${formatted} ${sym}`;
}

/** Text typed into a money field ("12.5", "180 000") → integer minor units. */
export function parseMoney(text: string, currency: Currency): number {
  const digits = currencyDigits(currency);
  const clean = text.replace(/[^\d.,]/g, "");
  if (!digits) return Number(clean.replace(/[.,]/g, "")) || 0;
  const m = /^(\d*)(?:[.,](\d*))?$/.exec(clean.replace(/[.,](?=.*[.,])/g, ""));
  if (!m) return 0;
  const frac = (m[2] ?? "").slice(0, digits).padEnd(digits, "0");
  return Number(m[1] || "0") * 10 ** digits + Number(frac || "0");
}

/** Integer minor units → the text a money field shows ("12.50", "180,000"). */
export function moneyInput(amount: number, currency: Currency): string {
  if (!amount) return "";
  const digits = currencyDigits(currency);
  if (!digits) return amount.toLocaleString("en-US");
  return (amount / 10 ** digits).toFixed(digits);
}

/** Short form for tight UI, e.g. 180 000 ₫ → "180k". */
export function formatMoneyShort(amount: number, currency: Currency): string {
  if (!currencyDigits(currency)) {
    if (amount >= 1_000_000) return `${+(amount / 1_000_000).toFixed(1)}M`;
    if (amount >= 1_000) return `${Math.round(amount / 1_000)}k`;
  }
  const digits = currencyDigits(currency);
  return digits ? (amount / 10 ** digits).toFixed(amount % 10 ** digits ? digits : 0) : String(amount);
}
