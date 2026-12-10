"use client";

import { AtSign, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { authRpc, checkInvite, failed, joinByCode, resetByCode, type Access } from "@/lib/auth";
import { haptic } from "@/lib/haptics";
import { saveHandle } from "@/lib/handles";
import { YourApps } from "./YourApps";
import { TextField, useStepHistory } from "@/components/system/Kit";
import { useTr } from "@/components/crew/prefs";
import { AuthFrame } from "./LoginApp";

/*
 * Joining a real venue by invitation (ADR-038). The owner makes a link in
 * hq → Team → Invite; it carries a one-time code. Here the person:
 *   1. sees which venue invites them (the code is checked, not used);
 *   2. enters their name, email and a password: the account is created and
 *      the code gives them the roles the owner chose;
 *   3. picks their @ID;
 *   4. sees their apps (ADR-050): the staff app on this phone for floor and
 *      station work, hq for console rights, both for an admin.
 * A reset link from the owner (kind "reset") asks only for a new password.
 * Nothing here is a demo: every step is a database call, and a failed one says why.
 */

export function JoinLive({ code }: { code: string }) {
  const tr = useTr();
  const { step, go: next, back } = useStepHistory();
  const [venue, setVenue] = useState<string | null | undefined>(undefined);
  const [bad, setBad] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [reset, setReset] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let alive = true;
    void checkInvite(code).then((r) => {
      if (!alive) return;
      if (failed(r)) setBad(r.error);
      else if (r.kind === "reset") {
        setReset(r.name ?? "");
        setVenue(r.venue ?? "");
      } else if (r.kind !== "venue") setBad("This code is not for a venue team");
      else setVenue(r.venue ?? "");
    });
    return () => {
      alive = false;
    };
  }, [code]);

  const signUp = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await joinByCode({ code, email: email.trim(), password, name: name.trim() });
    setBusy(false);
    if (failed(r)) return setError(r.error);
    haptic("success");
    setAccess(r);
    setHandle(r.handle ?? suggest(name));
    next(2);
  };

  const finish = async () => {
    if (busy || !access) return;
    setBusy(true);
    setError(null);
    const h = handle.trim().toLowerCase().replace(/^@/, "");
    const set = await authRpc<string>("set_my_handle", { handle: h });
    if (failed(set)) {
      setBusy(false);
      return setError(set.error);
    }
    saveHandle(access.userId, h);
    setAccess({ ...access, handle: h });
    setBusy(false);
    haptic("success");
    setDone(true);
  };

  const newPassword = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await resetByCode(code, password);
    setBusy(false);
    if (failed(r)) return setError(r.error);
    haptic("success");
    setAccess(r);
    setDone(true);
  };

  if (bad)
    return (
      bad === "No connection" ? (
        <AuthFrame step={0} onBack={() => {}} title={tr("No connection")} sub={tr("Check the internet and try again.")}>
          <button type="button" onClick={() => window.location.reload()} className="press mt-6 flex h-14 w-full items-center justify-center rounded-full bg-g-blue text-[16px] font-semibold text-white">
            {tr("Try again")}
          </button>
        </AuthFrame>
      ) : (
        <AuthFrame step={0} onBack={() => {}} title={tr("This invitation does not work")} sub={tr(bad)}>
          <p className="pt-6 text-[15px] leading-snug text-g-muted">{tr("Ask the owner or the admin for a new link: they make it in hq → Team → Invite.")}</p>
        </AuthFrame>
      )
    );
  if (done && access) return <YourApps access={access} />;
  if (venue === undefined)
    return (
      <main className="grid min-h-dvh place-items-center bg-g-bg">
        <LoaderCircle className="animate-spin text-g-blue" size={30} aria-label={tr("Loading…")} />
      </main>
    );

  if (reset !== null)
    return (
      <AuthFrame step={0} onBack={() => {}} title={reset ? tr("A new password for {name}", { name: reset }) : tr("A new password")} sub={tr("The owner sent you this link. It works once, for 24 hours.")}>
        <form className="grid gap-3 pt-6" onSubmit={(e) => e.preventDefault()}>
          <TextField value={password} onChange={setPassword} placeholder={tr("Password, 8 characters or more")} type="password" autoFocus maxLength={72} />
          <button
            type="submit"
            disabled={password.length < 8 || busy}
            onClick={(e) => (e.preventDefault(), void newPassword())}
            className="press mt-2 flex h-14 items-center justify-center gap-2 rounded-full bg-g-blue text-[16px] font-semibold text-white disabled:opacity-40"
          >
            {busy && <LoaderCircle size={18} className="animate-spin" />}
            {tr("Save and sign in")}
          </button>
          {error && <p className="rounded-[16px] bg-[#ff8a3d]/12 px-4 py-3 text-[14px] leading-snug font-medium text-[#c2410c]">{tr(error)}</p>}
        </form>
      </AuthFrame>
    );

  const titles = [
    venue ? tr("You are invited to {venue}", { venue }) : tr("You are invited to the team"),
    tr("Your account"),
    tr("Your @ID"),
  ];
  const subs = [
    tr("Make your account: it is yours, with your own orders, tips and quests."),
    tr("Email and a password, to sign in on any phone."),
    tr("This is how the team finds you and mentions you: in news, tasks and the shift chat."),
  ];
  const s = Math.min(step, 2);
  const okAccount = name.trim().length > 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && password.length >= 8;
  const okHandle = /^[a-z0-9_.]{3,24}$/.test(handle.trim().toLowerCase().replace(/^@/, ""));
  const button = (label: string, ok: boolean, onClick: () => void) => (
    <button
      type="submit"
      disabled={!ok || busy}
      onClick={(e) => (e.preventDefault(), onClick())}
      className="press mt-2 flex h-14 items-center justify-center gap-2 rounded-full bg-g-blue text-[16px] font-semibold text-white disabled:opacity-40"
    >
      {busy && <LoaderCircle size={18} className="animate-spin" />}
      {label}
    </button>
  );

  return (
    <AuthFrame step={s === 2 ? 0 : s} onBack={back} title={titles[s]!} sub={subs[s]!}>
      <form className="grid gap-3 pt-6" onSubmit={(e) => e.preventDefault()}>
        {s === 0 && (
          <>
            <TextField value={name} onChange={setName} placeholder={tr("Your name")} autoFocus maxLength={60} />
            {button(tr("Next"), name.trim().length > 1, () => next(1))}
          </>
        )}
        {s === 1 && (
          <>
            <TextField value={email} onChange={setEmail} placeholder="email@example.com" type="email" inputMode="email" autoFocus maxLength={200} />
            <TextField value={password} onChange={setPassword} placeholder={tr("Password, 8 characters or more")} type="password" maxLength={72} />
            {button(tr("Join the team"), okAccount, () => void signUp())}
          </>
        )}
        {s === 2 && (
          <>
            <TextField value={handle} onChange={setHandle} prefix={<AtSign size={18} />} autoFocus maxLength={25} />
            <p className="px-1 text-[13px] text-g-muted">{tr("3–24 characters: small letters, digits, dot or underscore.")}</p>
            {button(tr("Start working"), okHandle, () => void finish())}
          </>
        )}
        {error && <p className="rounded-[16px] bg-[#ff8a3d]/12 px-4 py-3 text-[14px] leading-snug font-medium text-[#c2410c]">{tr(error)}</p>}
      </form>
    </AuthFrame>
  );
}

function suggest(name: string) {
  const base = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20);
  return base.length >= 3 ? base : `${base}_team`.slice(0, 24);
}
