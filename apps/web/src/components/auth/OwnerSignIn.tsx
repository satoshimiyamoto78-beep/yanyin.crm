"use client";

import { ArrowRight, KeyRound, ShieldCheck, Ticket } from "lucide-react";
import { useState } from "react";
import { haptic } from "@/lib/haptics";
import { checkInvite, failed, joinByCode, loadAccess, signIn } from "@/lib/auth";
import { TextField, useStepHistory } from "@/components/system/Kit";
import { useTr } from "@/components/crew/prefs";
import { go as goTo } from "@/lib/surfaces";
import { AuthFrame } from "./LoginApp";

/*
 * The door to the real consoles (ADR-033): email and password for people who
 * already have an account, or a one-time invitation code for a new owner,
 * manager or the founder. Steps: 0 sign in · 1 enter the code · 2 create the
 * account for that code. The demo stays one tap away.
 */
export function OwnerSignIn({ surface, onDemo }: { surface: "hq" | "core"; onDemo?: () => void }) {
  const tr = useTr();
  const { step, go, back } = useStepHistory();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState<{ kind: "founder" | "venue"; venue: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (f: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const e = await f();
    setBusy(false);
    if (e) {
      haptic("light");
      setError(e);
    } else haptic("success");
  };

  const emailOk = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email.trim());
  const title = step === 0 ? tr(surface === "core" ? "Platform sign-in" : "Sign in to your venue") : step === 1 ? tr("Invitation code") : invite?.kind === "founder" ? tr("Founder account") : tr("Your account at {venue}", { venue: invite?.venue ?? "" });
  const sub =
    step === 0
      ? tr("Email and password. New here? Use the code you were given.")
      : step === 1
        ? tr("Ten characters, like ABCDE-12345. The founder or the venue owner gives it.")
        : tr("Your name, email and a password of 8 characters or more. The code is used once.");

  return (
    <AuthFrame step={step} onBack={() => (setError(""), back())} title={title} sub={sub}>
      {step === 0 && (
        <form
          className="grid gap-3 pt-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (!emailOk || password.length < 6) return;
            void run(async () => {
              const s = await signIn(email, password);
              if (failed(s)) return tr(s.error);
              await loadAccess();
              return null;
            });
          }}
        >
          <TextField value={email} onChange={setEmail} placeholder="name@venue.com" type="email" inputMode="email" autoFocus />
          <TextField value={password} onChange={setPassword} placeholder={tr("Password")} type="password" />
          {error && <p className="px-2 text-[13.5px] font-semibold text-[#e5484d]">{error}</p>}
          <button type="submit" disabled={!emailOk || password.length < 6 || busy} className="blue-grad press mt-1 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold transition-opacity disabled:opacity-40">
            {busy ? tr("Signing in…") : tr("Sign in")} <ArrowRight size={18} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            onClick={() => {
              haptic("light");
              setError("");
              go(1);
            }}
            className="press flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold"
          >
            <Ticket size={17} strokeWidth={2.2} className="text-g-blue" /> {tr("I have an invitation code")}
          </button>
          {onDemo && (
            <button type="button" onClick={onDemo} className="press mx-auto mt-2 block text-[14px] font-semibold text-g-blue">
              {tr("Look at the demo instead")}
            </button>
          )}
          <p className="mt-4 flex items-start gap-2.5 rounded-[24px] bg-g-fill px-4 py-3.5 text-[13px] leading-snug text-g-muted">
            <ShieldCheck size={18} strokeWidth={2} className="mt-px shrink-0 text-g-green" />
            {tr("Accounts are by invitation only. Forgot the password? Ask the founder for a new code.")}
          </p>
        </form>
      )}
      {step === 1 && (
        <form
          className="grid gap-3 pt-6"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await checkInvite(code);
              if (failed(r)) return tr(r.error);
              // A new-password link pasted here: it has its own page.
              if (r.kind === "reset") {
                window.location.href = goTo("join", `?code=${encodeURIComponent(code)}`);
                return null;
              }
              setInvite({ kind: r.kind, venue: r.venue });
              go(2);
              return null;
            });
          }}
        >
          <TextField value={code} onChange={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 11))} placeholder="ABCDE-12345" prefix={<KeyRound size={18} />} autoFocus />
          {error && <p className="px-2 text-[13.5px] font-semibold text-[#e5484d]">{error}</p>}
          <button type="submit" disabled={code.replace(/-/g, "").length < 10 || busy} className="blue-grad press mt-1 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold transition-opacity disabled:opacity-40">
            {busy ? tr("Checking…") : tr("Next")} <ArrowRight size={18} strokeWidth={2.2} />
          </button>
        </form>
      )}
      {step === 2 && (
        <form
          className="grid gap-3 pt-6"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await joinByCode({ code, email, password, name });
              return failed(r) ? tr(r.error) : null;
            });
          }}
        >
          <TextField value={name} onChange={setName} placeholder={tr("Your name")} autoFocus maxLength={80} />
          <TextField value={email} onChange={setEmail} placeholder="name@venue.com" type="email" inputMode="email" />
          <TextField value={password} onChange={setPassword} placeholder={tr("Password, 8+ characters")} type="password" />
          {error && <p className="px-2 text-[13.5px] font-semibold text-[#e5484d]">{error}</p>}
          <button type="submit" disabled={!emailOk || password.length < 8 || name.trim().length < 2 || busy} className="blue-grad press mt-1 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold transition-opacity disabled:opacity-40">
            {busy ? tr("Creating…") : tr("Create the account")} <ArrowRight size={18} strokeWidth={2.2} />
          </button>
          <p className="px-2 text-[12.5px] leading-snug text-g-muted">{tr("Already have an account? Enter its email and password here: the code adds this venue to it.")}</p>
        </form>
      )}
    </AuthFrame>
  );
}
