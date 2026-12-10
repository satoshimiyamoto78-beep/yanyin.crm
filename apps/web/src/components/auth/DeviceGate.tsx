"use client";

import { startStaff } from "@/lib/staff-sync";
import { Check, Link2, LoaderCircle, QrCode, Settings2 } from "lucide-react";
import { canConsole, canFloor, failed, signInAccess } from "@/lib/auth";
import { TextField } from "@/components/system/Kit";
import { pairThisPhone } from "./YourApps";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Menu } from "@yanyin/domain";
import { DEVICE_SITE } from "@/lib/live";
import { deviceToken, forgetDevice } from "@/lib/live-station";
import { FLOOR_KEY } from "@/lib/live-floor";
import { deviceLive, deviceMe, keepDevice, loadDevice, type DeviceLive } from "@/lib/device-live";
import { haptic } from "@/lib/haptics";
import { startPulse } from "@/lib/pulse";
import { saveHandle, useHandles } from "@/lib/handles";
import { CrewPrefsProvider, useTr } from "@/components/crew/prefs";
import { PersonPic } from "@/components/system/PersonPic";
import { AuthFrame } from "./LoginApp";

/*
 * The working sites of the waiter's phone and the station tablet (ADR-037).
 * No demo there: a device shows a venue only once the owner has paired it
 * from hq (Settings → Devices) with a link. The phone then asks who works on
 * it, and every screen reads the venue from the database. In a demo build
 * (the artifacts, local dev) the demo opens as before.
 */

type Kind = "floor" | "station";
const KEY: Record<Kind, string> = { floor: FLOOR_KEY, station: "yanyin:device" };

const mounted = () => () => {};
const useMounted = () => useSyncExternalStore(mounted, () => true, () => false);

export function DeviceGate({
  kind,
  menu,
  demo,
  children,
}: {
  kind: Kind;
  menu: Menu;
  /** The demo app, for demo builds. */
  demo: ReactNode;
  /** The live app, once the device is paired (and, on a phone, the person picked). */
  children: (d: DeviceLive, me: string) => ReactNode;
}) {
  const ready = useMounted();
  if (!ready) return <Waiting />;
  if (!DEVICE_SITE) return <>{demo}</>;
  return (
    <CrewPrefsProvider>
      <Boot kind={kind} menu={menu}>
        {children}
      </Boot>
    </CrewPrefsProvider>
  );
}

function Boot({ kind, menu, children }: { kind: Kind; menu: Menu; children: (d: DeviceLive, me: string) => ReactNode }) {
  const [token] = useState(() => deviceToken(KEY[kind]));
  const [state, setState] = useState<"loading" | "ready" | "unpaired" | "offline" | "paused">(token ? "loading" : "unpaired");
  const d = deviceLive.use();
  const me = deviceMe.use();
  useEffect(() => {
    if (!token) return;
    let alive = true;
    const load = () =>
      loadDevice(token, menu).then((r) => {
        if (!alive) return;
        if (r === "unpaired") {
          forgetDevice(KEY[kind]);
          setState("unpaired");
        } else if (r === "paused") setState("paused");
        else setState((cur) => (r ? "ready" : cur === "ready" ? "ready" : "offline"));
      });
    void load();
    const stop = keepDevice(load);
    // Tell the venue this device is here, and learn who else is (ADR-039).
    const stopPulse = startPulse(token);
    // The team's chat, tasks, clock, requests and posts, from the database (ADR-046).
    const stopStaff = kind === "floor" ? startStaff({ token, waiter: () => deviceMe.get() }) : () => {};
    return () => {
      alive = false;
      stop();
      stopPulse();
      stopStaff();
    };
  }, [token, menu, kind]);

  if (state === "unpaired") return <Connect kind={kind} revoked={!!token} />;
  if (state === "offline") return <Offline />;
  if (state === "paused") return <Paused />;
  if (state === "loading" || !d) return <Waiting />;
  // A device paired as a station tablet opened on the waiter site, or the other way round.
  if (d.device.kind !== kind) return <Connect kind={kind} revoked={false} />;
  if (kind === "floor") {
    // A person's own phone (joined by invitation, ADR-038) is theirs: no picking.
    const own = d.device.userId && d.team.some((p) => p.userId === d.device.userId) ? d.device.userId : null;
    if (own) {
      if (me !== own) queueMicrotask(() => deviceMe.set(own));
      return <>{children(d, own)}</>;
    }
    const known = me && d.team.some((p) => p.userId === me);
    if (!known) return <WhoAreYou d={d} />;
    return <>{children(d, me!)}</>;
  }
  return <>{children(d, "")}</>;
}

function Waiting() {
  return (
    <main className="grid min-h-dvh place-items-center bg-g-bg">
      <span className="size-8 animate-spin rounded-full border-[3px] border-g-fill border-t-g-blue" aria-label="Loading" />
    </main>
  );
}

/** The venue is paused on the platform: the device stays paired and opens again by itself. */
function Paused() {
  const tr = useTr();
  return (
    <AuthFrame step={0} onBack={() => {}} title={tr("The venue is paused")} sub={tr("Orders and payments are stopped for now. This device stays connected and opens again as soon as the venue is back.")}>
      <div className="grid gap-3 pt-6">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="press flex h-14 items-center justify-center rounded-full bg-g-blue text-[16px] font-semibold text-white"
        >
          {tr("Check again")}
        </button>
      </div>
    </AuthFrame>
  );
}

function Offline() {
  const tr = useTr();
  return (
    <AuthFrame step={0} onBack={() => {}} title={tr("No connection")} sub={tr("Could not read the venue. Check the internet and try again.")}>
      <div className="grid gap-3 pt-6">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="press flex h-14 items-center justify-center rounded-full bg-g-blue text-[16px] font-semibold text-white"
        >
          {tr("Try again")}
        </button>
      </div>
    </AuthFrame>
  );
}

/** Not paired yet (or unpaired by the owner): how to connect, in three steps. */
function Connect({ kind, revoked }: { kind: Kind; revoked: boolean }) {
  const tr = useTr();
  const phone = kind === "floor";
  const steps = [
    { icon: Settings2, text: tr("The owner or admin opens hq → Settings → Devices") },
    { icon: phone ? Link2 : QrCode, text: phone ? tr("Taps «Waiter phone» and sends you the link") : tr("Taps «Station tablet» and opens the link on this tablet, or scans the QR") },
    { icon: Check, text: tr("Open the link here: the venue appears at once") },
  ];
  return (
    <AuthFrame
      step={0}
      onBack={() => {}}
      title={phone ? tr("Connect this phone to the venue") : tr("Connect this tablet")}
      sub={
        revoked
          ? tr("This device was unpaired in hq. Ask the owner for a new link.")
          : tr("This device is not paired with a venue yet, so there is nothing to show.")
      }
    >
      <ol className="grid gap-2 pt-6">
        {steps.map((s, i) => (
          <li key={i} className="flex items-center gap-3 rounded-[22px] bg-g-fill px-4 py-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-g-card text-g-blue">
              <s.icon size={19} strokeWidth={2.2} />
            </span>
            <span className="text-[15px] leading-snug font-semibold">{s.text}</span>
          </li>
        ))}
      </ol>
      {phone && <MySignIn />}
    </AuthFrame>
  );
}

/**
 * Someone already on the team, on a new phone or after clearing the browser
 * (ADR-050): email and password make this phone theirs again, no owner needed.
 */
function MySignIn() {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go_ = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const acc = await signInAccess(email, password);
    if (failed(acc)) {
      setBusy(false);
      return setError(acc.error);
    }
    const v = acc.venues.find((x) => x.status === "open" && canFloor(x)) ?? acc.venues.find((x) => canFloor(x));
    if (!v) {
      setBusy(false);
      return setError(acc.venues.some(canConsole) ? "Your work is in hq: open it on this phone or a computer" : "This account is not on a venue team yet");
    }
    const t = await pairThisPhone(acc, v.locationId);
    if (typeof t !== "string") {
      setBusy(false);
      return setError(t.error);
    }
    haptic("success");
    window.location.reload();
  };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="press mt-4 flex h-14 w-full items-center justify-center rounded-full bg-g-blue text-[16px] font-semibold text-white">
        {tr("I'm on the team: sign in")}
      </button>
    );
  return (
    <form className="mt-4 grid gap-3" onSubmit={(e) => e.preventDefault()}>
      <TextField value={email} onChange={setEmail} placeholder="email@example.com" type="email" inputMode="email" autoFocus maxLength={200} />
      <TextField value={password} onChange={setPassword} placeholder={tr("Password")} type="password" maxLength={72} />
      <button
        type="submit"
        disabled={busy || !email.includes("@") || password.length < 8}
        onClick={(e) => (e.preventDefault(), void go_())}
        className="press flex h-14 items-center justify-center gap-2 rounded-full bg-g-blue text-[16px] font-semibold text-white disabled:opacity-40"
      >
        {busy && <LoaderCircle size={18} className="animate-spin" />}
        {tr("Sign in")}
      </button>
      {error && <p className="rounded-[16px] bg-[#ff8a3d]/12 px-4 py-3 text-[14px] leading-snug font-medium text-[#c2410c]">{tr(error)}</p>}
      <p className="px-1 text-[13px] leading-snug text-g-muted">{tr("Forgot the password? The owner or admin sends you a new-password link: hq → Team → your card.")}</p>
    </form>
  );
}

/** The phone is the venue's; the person working on it picks themselves once. */
function WhoAreYou({ d }: { d: DeviceLive }) {
  const tr = useTr();
  const handles = useHandles();
  const staff = d.team.filter((p) => !p.roles.every((r) => r === "owner" || r === "accountant"));
  const list = staff.length ? staff : d.team;
  return (
    <AuthFrame step={0} onBack={() => {}} title={tr("Who works on this phone?")} sub={tr("{venue} · pick yourself once, the phone remembers", { venue: d.venue.name })}>
      {list.length ? (
        <div className="stagger grid gap-2 pt-6">
          {list.map((p) => (
            <button
              key={p.userId}
              type="button"
              onClick={() => {
                haptic("success");
                // The person's @ID from their profile, so the phone does not ask for it again.
                if (p.handle && !handles[p.userId]) saveHandle(p.userId, p.handle);
                deviceMe.set(p.userId);
              }}
              className="press flex items-center gap-3 rounded-[22px] bg-g-fill px-3 py-2.5 text-left"
            >
              <span className="size-11 shrink-0 overflow-hidden rounded-full">
                <PersonPic p={{ name: p.name, ...(p.avatar ? { avatar: p.avatar } : {}) }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-semibold">{p.name}</span>
                <span className="block truncate text-[13px] text-g-muted capitalize">{p.roles.join(" · ")}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="pt-6 text-[15px] text-g-muted">{tr("Nobody is on the team yet. The owner invites people in hq → Team.")}</p>
      )}
    </AuthFrame>
  );
}
