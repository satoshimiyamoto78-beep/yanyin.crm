/**
 * E-invoices (Vietnam, Decree 123/2020 and the cash-register rules from 2025).
 * The database keeps the queue (public.einvoices); a provider adapter turns a
 * paid order into the provider's document and reports back. This module is
 * the shared shape: the document, the VAT split and the adapter contract.
 * No provider is chosen yet (MISA, Viettel, VNPT, BKAV are the candidates).
 */

export type EInvoiceBuyer = { name: string; taxCode: string; email: string; address?: string };

export type EInvoiceLine = {
  name: string;
  qty: number;
  /** Unit price before VAT, in minor units of the currency (VND has none). */
  unitPrice: number;
  /** VAT rate in percent: 0, 5, 8 or 10. -1 means not subject to VAT. */
  vatRate: number;
};

export type EInvoiceDoc = {
  kind: "pos" | "vat";
  seller: { name: string; taxCode: string; address?: string };
  buyer?: EInvoiceBuyer;
  currency: string;
  issuedAt: string;
  lines: (EInvoiceLine & { amount: number; vat: number })[];
  /** Totals per VAT rate, as the invoice prints them. */
  byRate: { rate: number; base: number; vat: number }[];
  base: number;
  vat: number;
  total: number;
  /** The venue's own reference: order id, so a retry never issues twice. */
  ref: string;
};

export const VN_VAT_RATES = [-1, 0, 5, 8, 10] as const;

export function taxCodeOk(code: string): boolean {
  return /^\d{10}(-\d{3})?$/.test(code) || /^\d{12}$/.test(code);
}

/**
 * Builds the document from priced lines. With `pricesIncludeVat` the line
 * prices are what the guest paid and the VAT is taken out of them.
 * Rounding: VAT per line in whole units; totals are sums of lines.
 */
export function buildEInvoice(input: {
  ref: string;
  kind?: "pos" | "vat";
  seller: EInvoiceDoc["seller"];
  buyer?: EInvoiceBuyer;
  currency?: string;
  issuedAt?: string;
  lines: EInvoiceLine[];
  pricesIncludeVat?: boolean;
}): EInvoiceDoc {
  if (!taxCodeOk(input.seller.taxCode)) throw new Error("einvoice: the seller's tax code is not valid");
  if (input.buyer && !taxCodeOk(input.buyer.taxCode)) throw new Error("einvoice: the buyer's tax code is not valid");
  const lines = input.lines
    .filter((l) => l.qty > 0)
    .map((l) => {
      if (!(VN_VAT_RATES as readonly number[]).includes(l.vatRate)) throw new Error(`einvoice: VAT rate ${l.vatRate} is not allowed`);
      const r = Math.max(0, l.vatRate);
      const gross = l.unitPrice * l.qty;
      const amount = input.pricesIncludeVat ? Math.round((gross * 100) / (100 + r)) : gross;
      const vat = input.pricesIncludeVat ? gross - amount : Math.round((amount * r) / 100);
      return { ...l, amount, vat };
    });
  const rates = new Map<number, { rate: number; base: number; vat: number }>();
  for (const l of lines) {
    const g = rates.get(l.vatRate) ?? { rate: l.vatRate, base: 0, vat: 0 };
    g.base += l.amount;
    g.vat += l.vat;
    rates.set(l.vatRate, g);
  }
  const base = lines.reduce((s, l) => s + l.amount, 0);
  const vat = lines.reduce((s, l) => s + l.vat, 0);
  return {
    kind: input.kind ?? (input.buyer ? "vat" : "pos"),
    seller: input.seller,
    buyer: input.buyer,
    currency: input.currency ?? "VND",
    issuedAt: input.issuedAt ?? new Date().toISOString(),
    lines,
    byRate: [...rates.values()].sort((a, b) => a.rate - b.rate),
    base,
    vat,
    total: base + vat,
    ref: input.ref,
  };
}

/** What every provider adapter implements (one per provider, server side). */
export interface EInvoiceProvider {
  readonly id: string;
  /** Issue the document. Must be idempotent on doc.ref. */
  issue(doc: EInvoiceDoc): Promise<{ ref: string; lookupCode?: string; url?: string }>;
  /** Cancel or replace an issued invoice (a refund). */
  cancel(ref: string, reason: string): Promise<void>;
}
