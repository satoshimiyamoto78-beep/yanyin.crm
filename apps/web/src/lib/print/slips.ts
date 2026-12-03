import type { PrintDoc, PrintLine } from "./doc";

/*
 * The slips the apps print. Each takes plain data, so the waiter app, the
 * station screen and HQ build them the same way.
 */

const hm = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** A kitchen or bar ticket: big quantities and dish names, notes under each, held courses marked. */
export function kitchenTicket(a: {
  table: number | string;
  station: string;
  waiter?: string;
  at?: string;
  lines: { qty: number; name: string; note?: string; course?: number; held?: boolean }[];
  urgent?: boolean;
}): PrintDoc {
  const lines: PrintLine[] = [];
  for (const l of a.lines) {
    lines.push({ t: "text", l: `${l.qty} × ${l.name}`, size: "l", bold: true });
    if (l.note) lines.push({ t: "text", l: `  → ${l.note}`, size: "m" });
    if (l.held) lines.push({ t: "text", l: `  course ${l.course ?? 2}: wait for the call`, size: "s" });
  }
  return {
    flag: a.urgent ? "URGENT" : undefined,
    title: `Table ${a.table}`,
    sub: [a.station.toUpperCase(), a.waiter ? `@${a.waiter}` : "", a.at ?? hm()].filter(Boolean).join(" · "),
    lines: [{ t: "rule" }, ...lines, { t: "rule" }],
  };
}

/** The pre-check (bill) the waiter brings to the table. */
export function preCheck(a: {
  venue: string;
  table: number | string;
  waiter?: string;
  lines: { qty: number; name: string; total: string }[];
  subtotal: string;
  extras?: { label: string; amount: string }[];
  total: string;
  footer?: string;
}): PrintDoc {
  return {
    title: a.venue,
    sub: `Table ${a.table}${a.waiter ? ` · @${a.waiter}` : ""} · ${new Date().toLocaleDateString()} ${hm()}`,
    lines: [
      { t: "rule" },
      ...a.lines.map((l): PrintLine => ({ t: "text", l: `${l.qty} × ${l.name}`, r: l.total })),
      { t: "rule" },
      { t: "text", l: "Subtotal", r: a.subtotal },
      ...(a.extras ?? []).map((x): PrintLine => ({ t: "text", l: x.label, r: x.amount, size: "s" })),
      { t: "text", l: "Total", r: a.total, size: "l", bold: true },
    ],
    footer: a.footer ?? "Pre-check, not a fiscal receipt. Thank you!",
  };
}
