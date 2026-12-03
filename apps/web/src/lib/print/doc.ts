/*
 * What a printed slip says, independent of the printer: a kitchen ticket, a
 * pre-check, a receipt, a shift report or a test page. The renderer draws it
 * on a canvas at the paper width; the drivers deliver it.
 */

export type PrintLine =
  | { t: "text"; l: string; r?: string; size?: "s" | "m" | "l" | "xl"; bold?: boolean; center?: boolean }
  | { t: "rule"; dashed?: boolean }
  | { t: "gap"; h?: number };

export type PrintDoc = {
  /** Shown big at the top: "Table 7", "Bill", "Test page". */
  title: string;
  /** One line under the title: time, waiter, order number. */
  sub?: string;
  lines: PrintLine[];
  /** Small text at the bottom: venue, thanks, e-invoice code. */
  footer?: string;
  /** Inverted band at the top for urgent kitchen tickets. */
  flag?: string;
};

export const text = (l: string, r?: string, o: Omit<Extract<PrintLine, { t: "text" }>, "t" | "l" | "r"> = {}): PrintLine => ({ t: "text", l, r, ...o });
export const rule = (dashed = true): PrintLine => ({ t: "rule", dashed });
export const gap = (h = 8): PrintLine => ({ t: "gap", h });
