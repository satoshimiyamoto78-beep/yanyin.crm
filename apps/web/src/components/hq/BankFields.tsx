"use client";

import { useEffect, useState } from "react";
import { BrandQr, Field, TextField } from "@/components/system/Kit";
import { useTr } from "@/components/crew/prefs";
import { LIVE } from "@/lib/live";
import { venueBank } from "@/lib/live-ops";
import { createStore } from "@/lib/store";
import { validVietQr, VIETQR_BANKS, vietQrPayload } from "@yanyin/domain";

type Bank = { bin: string; account: string; name: string };
/** Demo only: the sample venue's account, kept on this browser. */
const demoBank = createStore<Bank>("yanyin:demo-bank", { bin: "970436", account: "0071000123456", name: "SAMARKAND CO., LTD" });

/**
 * The account VietQR pays into. Guests and waiters build the QR from it on
 * their own phones, so the money goes straight to the venue's bank.
 */
export function BankFields({ notify }: { notify: (t: string) => void }) {
  const tr = useTr();
  const [b, setB] = useState<Bank>(() => (LIVE ? { bin: "", account: "", name: "" } : demoBank.get()));
  const [busy, setBusy] = useState(LIVE);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!LIVE) return;
    venueBank()
      .then((r) => r && setB({ bin: r.bin, account: r.account, name: r.name ?? "" }))
      .catch(() => setError(tr("Could not load. Check the connection.")))
      .finally(() => setBusy(false));
  }, [tr]);

  const ok = validVietQr(b);
  const save = async () => {
    if (!ok) return setError(tr("Pick the bank and enter the account number"));
    setError(null);
    setBusy(true);
    try {
      if (LIVE) await venueBank(b);
      else demoBank.set(b);
      notify(tr("Saved"));
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("Could not save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 grid gap-4">
      <p className="px-1 text-[14px] leading-snug text-g-muted">{tr("VietQR pays straight into this account. Guests and waiters show the QR with the exact amount and the table in the note.")}</p>
      <label className="block">
        <span className="mb-1.5 block px-1 text-[14px] font-semibold text-g-ink-2">{tr("Bank")}</span>
        <select
          value={b.bin}
          onChange={(e) => setB({ ...b, bin: e.target.value })}
          className="h-14 w-full rounded-full bg-g-fill px-5 text-[16px] outline-none"
        >
          <option value="">{tr("Pick the bank")}</option>
          {VIETQR_BANKS.map((k) => (
            <option key={k.bin} value={k.bin}>{k.name}</option>
          ))}
        </select>
      </label>
      <Field label={tr("Account number")}>
        <TextField value={b.account} onChange={(v) => setB({ ...b, account: v.replace(/\s/g, "") })} inputMode="numeric" maxLength={19} />
      </Field>
      <Field label={tr("Account holder")} hint={tr("As the bank shows it, in capitals without accents")}>
        <TextField value={b.name} onChange={(v) => setB({ ...b, name: v.toUpperCase() })} maxLength={50} />
      </Field>
      {error && <p className="px-1 text-[13px] font-medium text-[#e5484d]">{error}</p>}
      {ok && (
        <div className="flex items-center gap-4 rounded-[22px] bg-g-fill p-3.5">
          <span className="rounded-[14px] bg-[#fff] p-2 text-[#0b0b0f]">
            <BrandQr value={vietQrPayload({ ...b, amount: 10000, note: "TEST" })} size={96} label="VietQR" />
          </span>
          <span className="text-[13.5px] leading-snug text-g-muted">{tr("Test: scan with your banking app. It should show your account and 10,000 ₫. You don't have to pay.")}</span>
        </div>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void save()}
        className="press h-14 rounded-full bg-g-blue text-[16px] font-semibold text-white disabled:opacity-50"
      >
        {busy ? tr("Saving…") : tr("Save account")}
      </button>
    </div>
  );
}
