"use client";

import { useState } from "react";
import { currencyDigits } from "@yanyin/domain";
import { fromMinor, sym, toMinor, useCurrency } from "@/lib/currency";

/*
 * A money field in the venue's currency (ADR-038). It shows what the person
 * types ("12.5", "180000"), hands out integer minor units, and tidies the
 * text when the field is left ("12.50", "180,000"). The sign of the
 * currency goes next to it with <Sym />.
 */
export function MoneyInput({
  value,
  onChange,
  className,
  placeholder = "0",
  autoFocus,
  ariaLabel,
}: {
  /** Integer minor units; 0 shows the placeholder. */
  value: number;
  onChange: (minor: number) => void;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  ariaLabel?: string;
}) {
  const c = useCurrency();
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      inputMode={currencyDigits(c) ? "decimal" : "numeric"}
      value={text ?? fromMinor(value, c)}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,\s]/g, "");
        const n = toMinor(t, c);
        // Whole-unit currencies group digits as you type; decimals keep your text.
        setText(currencyDigits(c) ? t : null);
        onChange(n);
      }}
      onBlur={() => setText(null)}
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      className={className}
    />
  );
}

/** The currency sign: ₫, $, ¥ … */
export function Sym({ className }: { className?: string }) {
  const c = useCurrency();
  return <span className={className}>{sym(c)}</span>;
}
