"use client";

import { Check, Copy, Link2, RefreshCw, Share2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { authRpc, failed } from "@/lib/auth";
import { haptic } from "@/lib/haptics";
import { rolesStore } from "@/lib/demo-hr";
import { go } from "@/lib/surfaces";
import { Sheet } from "@/components/guest/ui";
import { BrandQr, TextField } from "@/components/system/Kit";
import { useTr } from "@/components/crew/prefs";
import { ROLE_NAMES, roleName } from "./People";
import { appsFor, TeamOnboarding } from "./TeamOnboarding";

/*
 * Inviting a real person (ADR-038). The owner picks the roles (custom ones
 * too) and, if they like, a name to remember who the link is for. The
 * database makes a one-time code that lives 7 days and checks the hierarchy:
 * nobody can invite into a role with more rights than their own. The link
 * opens the staff site's join page. Below, every invitation of the last 60 days
 * with what became of it: open, joined (by whom), cancelled or expired. The link
 * is never stored (only its hash), so "Send again" makes a new link with the
 * same roles and retires the old one. Every step reports what the database answered.
 */

type Invite = {
  id: string;
  roles: string[];
  label: string | null;
  createdAt: string;
  expiresAt: string;
  status: "open" | "joined" | "cancelled" | "expired";
  usedAt: string | null;
  usedBy: string | null;
  by: string | null;
};
const STATUS: Record<Invite["status"], { t: string; c: string }> = {
  open: { t: "Waiting", c: "chip-blue" },
  joined: { t: "Joined", c: "chip-green" },
  cancelled: { t: "Cancelled", c: "chip-gray" },
  expired: { t: "Expired", c: "chip-gray" },
};

export function InviteLive({
  location,
  onClose,
  notify,
}: {
  location: string;
  onClose: () => void;
  notify: (title: string, error?: boolean) => void;
}) {
  const tr = useTr();
  const defs = rolesStore.use();
  const [roles, setRoles] = useState<string[]>(["waiter"]);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; label: string; roles: string[] } | null>(null);
  const [list, setList] = useState<Invite[] | null>(null);
  const reload = () =>
    void authRpc<Invite[]>("hq_invites", { location }).then((r) => setList(failed(r) ? [] : r));
  useEffect(() => {
    let alive = true;
    void authRpc<Invite[]>("hq_invites", { location }).then((r) => alive && setList(failed(r) ? [] : r));
    return () => {
      alive = false;
    };
  }, [location]);

  const make = async () => {
    if (busy) return;
    setBusy(true);
    const r = await authRpc<string>("hq_invite", { location, roles, label: label.trim() || null });
    setBusy(false);
    if (failed(r)) return notify(r.error, true);
    haptic("success");
    setMade({ url: go("join", `?code=${encodeURIComponent(r)}`), label: label.trim(), roles });
    setLabel("");
    reload();
  };
  // A new link for the same person and roles; the old link stops working.
  const again = async (i: Invite) => {
    const r = await authRpc<string>("hq_invite_again", { location, invite: i.id });
    if (failed(r)) return notify(r.error, true);
    haptic("success");
    setMade({ url: go("join", `?code=${encodeURIComponent(r)}`), label: i.label ?? "", roles: i.roles });
    reload();
    window.scrollTo({ top: 0 });
  };
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify(tr("Link copied"));
    } catch {
      notify(url);
    }
  };
  const share = async (url: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: tr("Join the team"), url });
        return;
      } catch {
        /* closed: copy instead */
      }
    }
    void copy(url);
  };
  const cancel = async (id: string) => {
    const r = await authRpc<boolean>("hq_invite_cancel", { location, invite: id });
    if (failed(r)) return notify(r.error, true);
    haptic("light");
    notify(tr("Invitation cancelled"));
    reload();
  };
  // Built-in roles always (a live venue may have no custom roles yet), then the venue's own.
  const options = [...Object.keys(ROLE_NAMES), ...defs.map((d) => d.id)].filter((id, i, all) => id !== "owner" && all.indexOf(id) === i);
  const names = (ids: string[]) => ids.map((id) => tr(roleName(id, defs))).join(" · ");

  return (
    <Sheet open onClose={onClose} label={tr("Invite to the team")}>
      <div className="mx-auto max-w-[520px] px-5 pt-1 pb-10">
        <p className="text-[14px] leading-snug text-g-muted">
          {tr("The person opens the link, makes their account and their @ID, and starts working with the roles you pick. The link works once, for 7 days.")}
        </p>

        <p className="mt-5 px-1 text-[17px] font-semibold">{tr("Who will they be?")}</p>
        <p className="mt-0.5 mb-2.5 px-1 text-[13px] text-g-muted">{tr("Tap the role. The person gets it as soon as they join; you can change it later in their profile.")}</p>
        <div className="flex flex-wrap gap-1.5">
          {options.map((id) => ({ id }))
            .map((d) => {
              const on = roles.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => (
                    haptic("tick"),
                    setRoles(on ? (roles.length > 1 ? roles.filter((x) => x !== d.id) : roles) : [...roles, d.id])
                  )}
                  className={`press flex h-9 items-center gap-1 rounded-full px-3.5 text-[13.5px] font-semibold ${on ? "blue-grad" : "bg-g-fill text-g-ink-2"}`}
                >
                  {on && <Check size={14} strokeWidth={2.6} />}
                  {tr(roleName(d.id, defs))}
                </button>
              );
            })}
        </div>

        <p className="mt-5 mb-2 px-1 text-[13px] font-semibold text-g-muted">{tr("For whom (only you see it)")}</p>
        <TextField value={label} onChange={setLabel} placeholder={tr("e.g. Linh, new waiter")} maxLength={60} />

        <button
          type="button"
          disabled={busy}
          onClick={() => void make()}
          className="blue-grad press mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-50"
        >
          <Link2 size={18} /> {busy ? tr("Making the link…") : tr("Make the link")}
        </button>
        <p className="mt-2 text-center text-[13px] text-g-muted">{tr("Joins as: {roles}", { roles: names(roles) })} · {tr(appsFor(roles))}</p>

        {made && (
          <div className="card animate-rise mt-4 rounded-[26px] p-4">
            <p className="text-[16px] font-semibold">{made.label || tr("Invitation link")}</p>
            <p className="mt-0.5 text-[13px] text-g-muted">
              {tr("Joins as: {roles}", { roles: names(made.roles) })} · {tr("Send it, or let them scan the QR")}
            </p>
            <div className="mt-3 flex justify-center rounded-[20px] bg-[#fff] p-3">
              <BrandQr value={made.url} size={196} label={tr("Invitation QR code")} />
            </div>
            <p className="mt-3 rounded-[14px] bg-g-fill px-3 py-2 font-mono text-[11.5px] leading-snug break-all text-g-muted">{made.url}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => void copy(made.url)} className="press flex h-11 items-center justify-center gap-2 rounded-full bg-g-fill text-[14px] font-semibold">
                <Copy size={16} /> {tr("Copy")}
              </button>
              <button type="button" onClick={() => void share(made.url)} className="press flex h-11 items-center justify-center gap-2 rounded-full bg-g-blue text-[14px] font-semibold text-white">
                <Share2 size={16} /> {tr("Send")}
              </button>
            </div>
          </div>
        )}

        <p className="mt-6 mb-2 px-1 text-[13px] font-semibold text-g-muted">{tr("Invitations")}</p>
        <div className="overflow-hidden rounded-[22px] bg-g-fill">
          {list === null ? (
            <p className="px-4 py-3 text-[14px] text-g-muted">{tr("Loading…")}</p>
          ) : list.length ? (
            list.map((i) => {
              const st = STATUS[i.status];
              const when = (d: string) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
              return (
                <div key={i.id} className="flex items-center gap-3 border-b border-g-line px-4 py-3 last:border-0">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-semibold">{i.label || names(i.roles)}</span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${st.c}`}>{tr(st.t)}</span>
                    </span>
                    <span className="block truncate text-[12.5px] text-g-muted">
                      {names(i.roles)}
                      {" · "}
                      {i.status === "joined"
                        ? tr("{who} joined {d}", { who: i.usedBy ?? "", d: when(i.usedAt!) })
                        : i.status === "open"
                          ? tr("until {d}", { d: when(i.expiresAt) })
                          : tr("made {d}", { d: when(i.createdAt) })}
                    </span>
                  </span>
                  {i.status !== "joined" && (
                    <button
                      type="button"
                      onClick={() => void again(i)}
                      className="press flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-g-card px-3 text-[13px] font-semibold text-g-blue"
                    >
                      <RefreshCw size={14} strokeWidth={2.4} /> {i.status === "open" ? tr("New link") : tr("Send again")}
                    </button>
                  )}
                  {i.status === "open" && (
                    <button
                      type="button"
                      aria-label={tr("Cancel")}
                      onClick={() => void cancel(i.id)}
                      className="press grid size-9 shrink-0 place-items-center rounded-full bg-g-card text-[#e5484d]"
                    >
                      <X size={16} strokeWidth={2.4} />
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <p className="px-4 py-3 text-[14px] text-g-muted">{tr("No invitations yet")}</p>
          )}
        </div>
        <p className="mt-2 px-1 text-[12px] leading-snug text-g-faint">
          {tr("For safety the link is shown only once. Need it again? Tap New link: the old one stops working.")}
        </p>

        <p className="mt-6 mb-2 px-1 text-[17px] font-semibold">{tr("How the team got on")}</p>
        <TeamOnboarding location={location} names={names} notify={notify} share={(u) => void share(u)} />
      </div>
    </Sheet>
  );
}
