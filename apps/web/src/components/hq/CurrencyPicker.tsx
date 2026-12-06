"use client";

import { Check, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { currencySymbol, formatMoney } from "@yanyin/domain";
import { authRpc, failed } from "@/lib/auth";
import { cloudVenue } from "@/lib/venue-sync";
import { setCurrency, useCurrency } from "@/lib/currency";
import { LIVE } from "@/lib/live";
import { haptic } from "@/lib/haptics";
import { Sheet } from "@/components/guest/ui";
import { useTr } from "@/components/crew/prefs";

/*
 * The venue's currency (ADR-038): any ISO 4217 code the browser knows.
 * Live, the database keeps it on the organization (hq_set_currency) and
 * refuses a change once the venue has taken payments, so old sums never
 * change meaning. Prices stay as typed: change the currency before the menu.
 */

const TOP = ["VND", "USD", "EUR", "CNY", "KZT", "UZS", "TJS", "KGS", "RUB", "THB", "KRW", "JPY", "SGD", "AED", "TRY", "GBP"];

function allCodes(): string[] {
  try {
    const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("currency");
    if (list?.length) return [...new Set([...TOP, ...list])];
  } catch {
    /* an old browser: the main ones */
  }
  return TOP;
}

export function CurrencyPicker({ onClose, notify }: { onClose: () => void; notify: (t: string) => void }) {
  const tr = useTr();
  const current = useCurrency();
  const venue = cloudVenue.use();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([navigator.language || "en"], { type: "currency" });
    } catch {
      return null;
    }
  }, []);
  const codes = useMemo(() => allCodes(), []);
  const name = (c: string) => names?.of(c) ?? c;
  const s = q.trim().toLowerCase();
  const shown = s ? codes.filter((c) => c.toLowerCase().includes(s) || name(c).toLowerCase().includes(s)) : codes;

  const pick = async (code: string) => {
    if (busy || code === current) return;
    if (LIVE && venue) {
      setBusy(true);
      const r = await authRpc<string>("hq_set_currency", { location: venue.locationId, code });
      setBusy(false);
      if (failed(r)) return setErr(r.error);
    }
    setCurrency(code);
    haptic("success");
    notify(tr("Currency: {c}", { c: `${code} · ${currencySymbol(code)}` }));
    onClose();
  };

  return (
    <Sheet open onClose={onClose} label={tr("Currency")}>
      <div className="mx-auto max-w-[520px] px-5 pt-1 pb-10">
        <p className="text-[14px] leading-snug text-g-muted">
          {tr("Prices, bills, reports and payroll are in this currency. It can be changed until the first payment.")}
        </p>
        {err && <p className="mt-3 rounded-[16px] bg-[#ff8a3d]/12 px-4 py-3 text-[14px] leading-snug font-medium text-[#c2410c]">{tr(err)}</p>}
        <label className="mt-4 flex h-12 items-center gap-2 rounded-full bg-g-fill px-4">
          <Search size={17} className="text-g-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("Search: dollar, yuan, EUR…")}
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-g-faint"
          />
        </label>
        <div className="mt-3 overflow-hidden rounded-[22px] bg-g-fill">
          {shown.slice(0, 200).map((c) => (
            <button
              key={c}
              type="button"
              disabled={busy}
              onClick={() => void pick(c)}
              className="press flex w-full items-center gap-3 border-b border-g-line px-4 py-3 text-left last:border-0 disabled:opacity-60"
            >
              <span className="grid h-9 min-w-11 place-items-center rounded-full bg-g-card px-2 text-[14px] font-bold">{currencySymbol(c)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{name(c)}</span>
                <span className="block truncate text-[12.5px] text-g-muted tabular-nums">
                  {c} · {formatMoney(c === "VND" || c === "UZS" ? 180000 : 1250, c)}
                </span>
              </span>
              {c === current && <Check size={18} strokeWidth={2.6} className="text-g-blue" />}
            </button>
          ))}
          {!shown.length && <p className="px-4 py-3 text-[14px] text-g-muted">{tr("Nothing found")}</p>}
        </div>
      </div>
    </Sheet>
  );
}
