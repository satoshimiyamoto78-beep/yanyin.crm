"use client";

import { Check, Copy, Link2, Share2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { authRpc, failed } from "@/lib/auth";
import { haptic } from "@/lib/haptics";
import { rolesStore } from "@/lib/demo-hr";
import { go } from "@/lib/surfaces";
import { Sheet } from "@/components/guest/ui";
import { BrandQr, TextField } from "@/components/system/Kit";
import { useTr } from "@/components/crew/prefs";
import { roleName } from "./People";

/*
 * Inviting a real person (ADR-038). The owner picks the roles (custom ones
 * too) and, if they like, a name to remember who the link is for. The
 * database makes a one-time code that lives 7 days and checks the hierarchy:
 * nobody can invite into a role with more rights than their own. The link
 * opens the staff site's join page; the open invitations are listed below and
 * can be cancelled. Every step reports what the database answered.
 */

type Open = { id: string; roles: string[]; label: string | null; createdAt: string; expiresAt: string };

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
  const [made, setMade] = useState<{ url: string; label: string } | null>(null);
  const [list, setList] = useState<Open[] | null>(null);
  const reload = () =>
    void authRpc<Open[]>("hq_invites", { location }).then((r) => setList(failed(r) ? [] : r));
  useEffect(() => {
    let alive = true;
    void authRpc<Open[]>("hq_invites", { location }).then((r) => alive && setList(failed(r) ? [] : r));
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
    setMade({ url: go("join", `?code=${encodeURIComponent(r)}`), label: label.trim() });
    setLabel("");
    reload();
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
  const names = (ids: string[]) => ids.map((id) => tr(roleName(id, defs))).join(" · ");

  return (
    <Sheet open onClose={onClose} label={tr("Invite to the team")}>
      <div className="mx-auto max-w-[520px] px-5 pt-1 pb-10">
        <p className="text-[14px] leading-snug text-g-muted">
          {tr("The person opens the link, makes their account and their @ID, and starts working with the roles you pick. The link works once, for 7 days.")}
        </p>

        <p className="mt-5 mb-2 px-1 text-[13px] font-semibold text-g-muted">{tr("Roles")}</p>
        <div className="flex flex-wrap gap-1.5">
          {defs
            .filter((d) => d.id !== "owner")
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

        {made && (
          <div className="card animate-rise mt-4 rounded-[26px] p-4">
            <p className="text-[16px] font-semibold">{made.label || tr("Invitation link")}</p>
            <p className="mt-0.5 text-[13px] text-g-muted">{tr("Send it, or let them scan the QR")}</p>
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

        <p className="mt-6 mb-2 px-1 text-[13px] font-semibold text-g-muted">{tr("Open invitations")}</p>
        <div className="overflow-hidden rounded-[22px] bg-g-fill">
          {list === null ? (
            <p className="px-4 py-3 text-[14px] text-g-muted">{tr("Loading…")}</p>
          ) : list.length ? (
            list.map((i) => (
              <div key={i.id} className="flex items-center gap-3 border-b border-g-line px-4 py-3 last:border-0">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{i.label || names(i.roles)}</span>
                  <span className="block truncate text-[12.5px] text-g-muted">
                    {i.label ? `${names(i.roles)} · ` : ""}
                    {tr("until {d}", { d: new Date(i.expiresAt).toLocaleDateString() })}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={tr("Cancel")}
                  onClick={() => void cancel(i.id)}
                  className="press grid size-9 place-items-center rounded-full bg-g-card text-[#e5484d]"
                >
                  <X size={16} strokeWidth={2.4} />
                </button>
              </div>
            ))
          ) : (
            <p className="px-4 py-3 text-[14px] text-g-muted">{tr("No open invitations")}</p>
          )}
        </div>
      </div>
    </Sheet>
  );
}
