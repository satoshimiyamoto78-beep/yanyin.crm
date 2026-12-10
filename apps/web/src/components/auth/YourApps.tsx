"use client";

import { LayoutDashboard, LoaderCircle, Smartphone, SquarePlus } from "lucide-react";
import { useState } from "react";
import { authRpc, canConsole, canFloor, failed, type Access } from "@/lib/auth";
import { haptic } from "@/lib/haptics";
import { FLOOR_KEY } from "@/lib/live-floor";
import { deviceMe } from "@/lib/device-live";
import { go } from "@/lib/surfaces";
import { useTr } from "@/components/crew/prefs";
import { AuthFrame } from "./LoginApp";

/*
 * The last step of joining (and of signing in on a new phone), ADR-050: the
 * person sees which apps are theirs and why, instead of being thrown into one.
 *   - Floor or station work: this phone becomes their own (my_device) and the
 *     staff app opens on their screen.
 *   - Console rights (admin, manager, owner, accountant): hq, on this phone or
 *     a computer, with the same email and password.
 * An admin gets both. Then one line on putting the app on the home screen.
 */

const isIos = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);

export async function pairThisPhone(access: Access, locationId: string): Promise<string | { error: string }> {
  const token = await authRpc<string>("my_device", { location: locationId });
  if (failed(token)) return token;
  try {
    localStorage.setItem(FLOOR_KEY, token);
  } catch {
    /* private mode: the link carries it */
  }
  deviceMe.set(access.userId);
  return token;
}

export function YourApps({ access, onlyFloor = false }: { access: Access; onlyFloor?: boolean }) {
  const tr = useTr();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = access.venues.find((x) => x.status === "open") ?? access.venues[0];
  if (!v)
    return (
      <AuthFrame step={0} onBack={() => {}} title={tr("No venue yet")} sub={tr("The invitation did not reach a venue. Ask the owner for a new link")}>
        <span />
      </AuthFrame>
    );
  const floor = canFloor(v);
  const console_ = canConsole(v) && !onlyFloor;
  const first = (access.name || "").split(" ")[0];

  const openFloor = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const t = await pairThisPhone(access, v.locationId);
    if (typeof t !== "string") {
      setBusy(false);
      return setError(t.error);
    }
    haptic("success");
    window.location.assign(go("crew", `?d=${encodeURIComponent(t)}`));
  };

  const card = (icon: React.ReactNode, title: string, text: string, button: string, onClick: () => void, primary: boolean) => (
    <div className="rounded-[26px] bg-g-fill p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-g-card text-g-blue">{icon}</span>
        <span className="min-w-0">
          <span className="block text-[17px] font-semibold">{title}</span>
          <span className="mt-0.5 block text-[14px] leading-snug text-g-muted">{text}</span>
        </span>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={onClick}
        className={`press mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold disabled:opacity-50 ${primary ? "bg-g-blue text-white" : "bg-g-card text-g-ink"}`}
      >
        {busy && primary && <LoaderCircle size={17} className="animate-spin" />}
        {button}
      </button>
    </div>
  );

  return (
    <AuthFrame
      step={0}
      onBack={() => {}}
      title={first ? tr("Welcome, {name}", { name: first }) : tr("Welcome to the team")}
      sub={tr("{venue} · here is where you work. On any phone or computer you sign in with {email} and your password.", { venue: v.name, email: access.email })}
    >
      <div className="grid gap-3 pt-6">
        {floor &&
          card(
            <Smartphone size={20} strokeWidth={2.1} />,
            tr("Staff app on this phone"),
            tr("Tables, orders, the kitchen, your shift, quests and tips. This phone becomes yours: open it and you are at work."),
            tr("Open the staff app"),
            () => void openFloor(),
            true,
          )}
        {console_ &&
          card(
            <LayoutDashboard size={20} strokeWidth={2.1} />,
            tr("hq console"),
            tr("Menu, team, stock, settings and the live hall. Works on a phone; on a computer it is more comfortable."),
            tr("Open hq"),
            () => {
              haptic("light");
              window.location.assign(go("hq"));
            },
            !floor,
          )}
        {!floor && !console_ && (
          <p className="rounded-[22px] bg-g-fill px-4 py-3.5 text-[15px] leading-snug text-g-muted">{tr("Your role has no app of its own yet. The owner can change your roles in hq → Team.")}</p>
        )}
        {error && <p className="rounded-[16px] bg-[#ff8a3d]/12 px-4 py-3 text-[14px] leading-snug font-medium text-[#c2410c]">{tr(error)}</p>}
        <p className="flex items-start gap-2.5 px-1 pt-1 text-[13.5px] leading-snug text-g-muted">
          <SquarePlus size={18} className="mt-px shrink-0 text-g-blue" />
          {isIos()
            ? tr("Put it on the home screen: in Safari tap Share, then «Add to Home Screen». It opens like an app and can send notifications.")
            : tr("Put it on the home screen: in the browser menu tap «Install app» or «Add to Home screen». It opens like an app.")}
        </p>
      </div>
    </AuthFrame>
  );
}
