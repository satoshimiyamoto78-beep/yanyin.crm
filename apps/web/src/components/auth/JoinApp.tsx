"use client";

import { ArrowRight, Check, Hourglass, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { joinStore, rolesStore, teamLinkStore } from "@/lib/demo-hr";
import { haptic } from "@/lib/haptics";
import { saveHandle, useHandles, withHandles } from "@/lib/handles";
import { TEAM } from "@/lib/demo-team";
import { ArtScene } from "@/components/system/Art";
import { TextField, useStepHistory } from "@/components/system/Kit";
import { HandlePicker } from "@/components/crew/HandlePicker";
import { CrewPrefsProvider, useTr } from "@/components/crew/prefs";
import { AuthFrame, CodeStep, ContactStep } from "./LoginApp";
import { JoinLive } from "./JoinLive";
import { go } from "@/lib/surfaces";

/*
 * Joining a venue (docs/07 §93). Two doors, one flow:
 * - a personal invite (roles chosen by the admin): accept → name → phone →
 *   code → @ID → your app;
 * - the venue's team link (join.html?team=1): the same steps, then a request
 *   lands in the admin's Requests; the screen waits and opens the app the
 *   moment they approve (or says they declined). If the admin switched
 *   approval off, the person joins at once with the link's role.
 * Back walks the steps, like every flow in yanyin.
 */
const noop = () => () => {};

const INVITE = { venue: "Samarkand", city: "Da Nang", by: "huong", byName: "Hương", role: "Waiter", station: "Hall", href: go("crew"), id: "staff-new" };

const codeOf = () => new URLSearchParams(location.search).get("code")?.trim() ?? "";

export function JoinApp() {
  // A real invitation link (hq → Team → Invite) carries ?code=…; without it, the demo flow.
  const code = useSyncExternalStore(noop, codeOf, () => "");
  return <CrewPrefsProvider>{code ? <JoinLive code={code} /> : <Join />}</CrewPrefsProvider>;
}

function Join() {
  const tr = useTr();
  const { step, go, back } = useStepHistory();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [by, setBy] = useState<"phone" | "email">("phone");
  const [contact, setContact] = useState("");
  const handles = useHandles();
  const team = withHandles(TEAM, handles);
  // Which door: the venue's shared team link, or a personal invite.
  const viaLink = useSyncExternalStore(noop, () => location.search.includes("team"), () => false);
  const link = teamLinkStore.use();
  const roles = rolesStore.use();
  const requests = joinStore.use();
  const [reqId, setReqId] = useState<string | null>(null);
  const mine = requests.find((r) => r.id === reqId);
  const titles = [viaLink ? tr("Join {venue}", { venue: INVITE.venue }) : tr("You are invited to {venue}", { venue: INVITE.venue }), tr("Your phone or email"), tr("Enter the code")];
  const subs = [viaLink ? tr("The team link of {venue}. The admin confirms you and picks your role.", { venue: INVITE.venue }) : tr("@{by} adds you to the team as {role}.", { by: INVITE.by, role: tr(INVITE.role).toLowerCase() }), tr("To sign in next time. No passwords."), tr("We sent it to {to}", { to: by === "phone" ? `+84 ${contact}` : contact })];
  return (
    <>
      <AuthFrame step={Math.min(step, 2)} onBack={back} title={titles[Math.min(step, 2)]!} sub={subs[Math.min(step, 2)]!}>
        {step === 0 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (first.trim()) go(1);
            }}
          >
            <ArtScene
              name="tables"
              layout="row"
              focal={56}
              className="rounded-[26px] p-4"
              footer={
                <p className="mt-3 flex flex-wrap gap-1.5">
                  {[tr(INVITE.role), tr(INVITE.station), tr("Quests and tips")].map((c) => (
                    <span key={c} className="rounded-full bg-g-card/80 px-2.5 py-1 text-[12.5px] font-semibold text-g-ink-2">
                      {c}
                    </span>
                  ))}
                </p>
              }
            >
              <p className="truncate text-[13px] font-semibold text-g-muted">
                {INVITE.venue} · {INVITE.city}
              </p>
              <p className="mt-0.5 truncate text-[21px] leading-tight font-bold tracking-[-0.02em]">{viaLink ? tr("Team link") : tr("Invite from @{by}", { by: INVITE.by })}</p>
            </ArtScene>
            <p className="mt-6 mb-2 px-1 text-[14px] font-semibold text-g-ink-2">{tr("Your name")}</p>
            <div className="grid grid-cols-2 gap-2">
              <TextField value={first} onChange={setFirst} placeholder={tr("First name")} autoFocus />
              <TextField value={last} onChange={setLast} placeholder={tr("Last name")} />
            </div>
            <button type="submit" disabled={!first.trim()} className="blue-grad press mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold transition-opacity disabled:opacity-40">
              {viaLink ? tr("Ask to join") : tr("Accept the invite")} <ArrowRight size={18} strokeWidth={2.2} />
            </button>
          </form>
        )}
        {step === 1 && <ContactStep by={by} setBy={setBy} value={contact} onChange={setContact} onNext={() => go(2)} />}
        {step >= 2 && <CodeStep onDone={() => go(3)} onResend={() => undefined} />}
      </AuthFrame>
      {step === 3 && (
        <HandlePicker
          me={{ first: first.trim() || "Guest", last: last.trim() }}
          others={team}
          onClose={back}
          onDone={(h) => {
            saveHandle(INVITE.id, h);
            haptic("success");
            if (viaLink && link.approve) {
              // The request goes to the admin's Requests; this screen waits for the answer.
              const id = `j-${h}`;
              joinStore.set([
                { id, name: [first.trim(), last.trim()].filter(Boolean).join(" ") || "Guest", handle: h, phone: by === "phone" ? `+84 ${contact}` : contact, wants: link.role, at: "today", status: "new" },
                ...joinStore.get().filter((r) => r.id !== id),
              ]);
              setReqId(id);
            }
            go(4);
          }}
        />
      )}
      {step === 4 && viaLink && link.approve && mine?.status !== "ok" ? (
        <Waiting name={first.trim()} declined={mine?.status === "no"} role={tr(roles.find((r) => r.id === link.role)?.name ?? "Waiter")} />
      ) : (
        step === 4 && <Welcome name={first.trim()} />
      )}
    </>
  );
}

/** After asking via the team link: wait for the admin; the answer arrives live. */
function Waiting({ name, declined, role }: { name: string; declined: boolean; role: string }) {
  const tr = useTr();
  return (
    <div className="animate-fade fixed inset-0 z-[97] flex flex-col bg-g-bg px-6 pt-[max(48px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] text-g-ink">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col">
        <span className={`animate-pop grid size-20 place-items-center rounded-full ${declined ? "chip-red" : "bg-g-fill text-g-blue"}`}>
          {declined ? <X size={36} strokeWidth={2.6} /> : <Hourglass size={34} strokeWidth={2.2} className="animate-[spin_3s_linear_infinite]" />}
        </span>
        <h1 className="mt-6 text-[32px] leading-tight font-bold tracking-[-0.025em]">
          {declined ? tr("The request was declined") : tr("Request sent, {name}", { name: name || tr("friend") })}
        </h1>
        <p className="mt-2 text-[16px] leading-snug text-g-muted">
          {declined
            ? tr("Ask the manager in person: they can send you a personal invite.")
            : tr("The admin of {venue} sees you in Requests and picks your role (you asked as {role}). This screen opens your app the moment they approve.", { venue: INVITE.venue, role: role.toLowerCase() })}
        </p>
        {!declined && (
          <a href={go("hq", "?as=owner")} className="press mt-auto flex h-12 items-center justify-center rounded-full bg-g-fill text-[14px] font-semibold text-g-muted">
            {tr("Demo: open the admin console to approve")}
          </a>
        )}
      </div>
    </div>
  );
}

/** Done: a short welcome and one button into the app. */
function Welcome({ name }: { name: string }) {
  const tr = useTr();
  return (
    <div className="animate-fade fixed inset-0 z-[97] flex flex-col bg-g-bg px-6 pt-[max(48px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] text-g-ink">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col">
        <span className="animate-pop blue-grad grid size-20 place-items-center rounded-full">
          <Check size={38} strokeWidth={2.6} />
        </span>
        <h1 className="mt-6 text-[32px] leading-tight font-bold tracking-[-0.025em]">{tr("Welcome, {name}", { name })}</h1>
        <p className="mt-2 text-[16px] leading-snug text-g-muted">{tr("You are in the Samarkand team. Your first quest is waiting on the home screen.")}</p>
        <a href={INVITE.href} onClick={() => haptic("success")} className="blue-grad press mt-auto flex h-14 items-center justify-center gap-2 rounded-full text-[16px] font-semibold">
          {tr("Open my app")} <ArrowRight size={18} strokeWidth={2.2} />
        </a>
      </div>
    </div>
  );
}
