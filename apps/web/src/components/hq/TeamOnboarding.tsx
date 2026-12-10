"use client";

import { Bell, Check, KeyRound, Smartphone, UserRound, AtSign, Zap, LayoutDashboard } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { authRpc, failed } from "@/lib/auth";
import { haptic } from "@/lib/haptics";
import { go } from "@/lib/surfaces";
import { useTr } from "@/components/crew/prefs";

/*
 * How far each person got (ADR-050): account → @ID → signed in → app on their
 * phone → notifications → first work. The owner sees who is stuck and what to
 * send them, and can give a forgotten password back with a one-time link
 * (no email needed). Read from hq_onboarding; refreshed every 30 seconds while open.
 */

export type Onboard = {
  userId: string;
  name: string;
  handle: string | null;
  email: string;
  roles: string[];
  joinedAt: string;
  signedInAt: string | null;
  phoneAt: string | null;
  seenAt: string | null;
  push: boolean;
  workedAt: string | null;
  console: boolean;
  floor: boolean;
};

const ago = (iso: string | null, tr: (s: string, v?: Record<string, string | number>) => string) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return tr("now");
  if (m < 60) return tr("{n} min ago", { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return tr("{n} h ago", { n: h });
  return tr("{n} d ago", { n: Math.round(h / 24) });
};

/** The one thing to do next for this person, or null when they are all set. */
export function nextStep(p: Onboard): "handle" | "phone" | "push" | "work" | null {
  if (!p.handle) return "handle";
  if (p.floor && !p.phoneAt) return "phone";
  if (p.floor && !p.push) return "push";
  if (!p.workedAt) return "work";
  return null;
}

export function TeamOnboarding({ location, names, notify, share }: { location: string; names: (ids: string[]) => string; notify: (t: string, error?: boolean) => void; share: (url: string) => void }) {
  const tr = useTr();
  const [list, setList] = useState<Onboard[] | null>(null);
  useEffect(() => {
    let alive = true;
    const pull = () => void authRpc<Onboard[]>("hq_onboarding", { location }).then((r) => alive && setList(failed(r) ? [] : r));
    pull();
    const t = setInterval(pull, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [location]);

  const reset = async (p: Onboard) => {
    const r = await authRpc<string>("hq_password_link", { location, person: p.userId });
    if (failed(r)) return notify(r.error, true);
    haptic("success");
    share(go("join", `?code=${encodeURIComponent(r)}`));
  };

  if (list === null) return <p className="px-1 py-3 text-[14px] text-g-muted">{tr("Loading…")}</p>;
  if (!list.length) return <p className="px-1 py-3 text-[14px] text-g-muted">{tr("Nobody has joined yet")}</p>;
  const ready = list.filter((p) => !nextStep(p)).length;

  const step = (on: boolean, icon: ReactNode, label: string) => (
    <span className={`flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold ${on ? "chip-green" : "bg-g-card text-g-faint"}`}>
      {on ? <Check size={12} strokeWidth={3} /> : icon}
      {label}
    </span>
  );
  const hint: Record<NonNullable<ReturnType<typeof nextStep>>, string> = {
    handle: "Has not picked an @ID yet: ask them to finish the invitation page",
    phone: "Not on a phone yet: send them the staff app link, they sign in with their email",
    push: "Notifications are off: in the staff app, Settings → Notifications → Turn on",
    work: "Ready. No actions yet",
  };

  return (
    <div>
      <p className="mb-2 px-1 text-[13px] text-g-muted">{tr("{a} of {b} are fully set up", { a: ready, b: list.length })}</p>
      <div className="grid gap-2">
        {list.map((p) => {
          const n = nextStep(p);
          return (
            <div key={p.userId} className="rounded-[22px] bg-g-fill p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-[15.5px] font-semibold">
                  {p.name}
                  {p.handle && <span className="font-normal text-g-muted"> @{p.handle}</span>}
                </span>
                <span className="shrink-0 text-[12px] text-g-muted">{p.seenAt ? tr("seen {t}", { t: ago(p.seenAt, tr) }) : p.signedInAt ? tr("signed in {t}", { t: ago(p.signedInAt, tr) }) : ""}</span>
              </div>
              <p className="truncate text-[12.5px] text-g-muted">{names(p.roles)} · {p.email}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {step(true, <UserRound size={12} />, tr("Account"))}
                {step(!!p.handle, <AtSign size={12} />, "@ID")}
                {p.floor && step(!!p.phoneAt, <Smartphone size={12} />, tr("Phone"))}
                {p.floor && step(p.push, <Bell size={12} />, tr("Notifications"))}
                {p.console && step(!!p.signedInAt, <LayoutDashboard size={12} />, "hq")}
                {step(!!p.workedAt, <Zap size={12} />, tr("Working"))}
              </div>
              {n && <p className="mt-2 text-[13px] leading-snug text-g-ink-2">{tr(hint[n])}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {n === "phone" && (
                  <button type="button" onClick={() => share(go("crew"))} className="press flex h-9 items-center gap-1.5 rounded-full bg-g-blue px-3 text-[13px] font-semibold text-white">
                    <Smartphone size={14} /> {tr("Send the staff app link")}
                  </button>
                )}
                {!p.roles.includes("owner") && (
                  <button type="button" onClick={() => void reset(p)} className="press flex h-9 items-center gap-1.5 rounded-full bg-g-card px-3 text-[13px] font-semibold text-g-blue">
                    <KeyRound size={14} /> {tr("New password link")}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** What apps a set of roles opens, said before the link is made. */
export function appsFor(roles: string[]): string {
  const consoleR = roles.some((r) => ["owner", "admin", "manager", "accountant"].includes(r));
  const floorR = roles.some((r) => !["owner", "accountant"].includes(r));
  return consoleR && floorR ? "Staff app on their phone and the hq console" : consoleR ? "The hq console" : "Staff app on their phone";
}
