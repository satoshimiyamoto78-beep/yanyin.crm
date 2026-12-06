"use client";

import { Check, LogOut } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { Sheet } from "@/components/guest/ui";
import { ArtTile } from "@/components/system/Art";
import { useTr } from "@/components/crew/prefs";
import { LOGIN_HREF, SEATS, type Seat } from "./demo-account";
import { accessStore, canConsole, sessionStore, signOut, type Access } from "@/lib/auth";
import { go } from "@/lib/surfaces";
import { demoChoice, LIVE_SITE } from "./ConsoleGate";

/**
 * The real account's roles (ADR-042): only what the database gives this person.
 * A waiter sees the staff app and nothing else; the console only with console
 * rights; the platform console only for the founder.
 */
function realSeats(a: Access): Seat[] {
  const seats: Seat[] = [];
  if (a.founder) seats.push(SEATS.find((s) => s.id === "core")!);
  for (const v of a.venues) {
    if (v.status === "deleted") continue;
    const base = { venue: v.name, city: "" };
    if (canConsole(v)) {
      const owner = v.roles.includes("owner");
      seats.push({ ...base, id: owner ? "owner" : "hq", role: owner ? "Owner" : "Admin", sub: owner ? "Finance, reports, payments + all the admin does" : "Menu, stock, team, shifts, floor · no finance", href: go("hq"), art: owner ? "tips" : "sales" });
    }
    const crew = v.roles.filter((r) => !["owner", "admin", "manager"].includes(r));
    if (crew.length) {
      const cook = crew.every((r) => r === "cook");
      seats.push({ ...base, id: cook ? "cook" : "crew", role: cook ? "Cook" : "Staff app", sub: cook ? "The kitchen queue on your phone" : "Tables, orders, tips, quests", href: go("crew"), art: cook ? "salad" : "tables" });
    }
  }
  // The same seat twice (two venues with one app) stays once.
  return seats.filter((s, i) => seats.findIndex((x) => x.id === s.id && x.venue === s.venue) === i);
}

/** Which app a seat lives in, so a live site lists only the seats of its own app. */
const APP_OF: Record<string, string> = { core: "core", owner: "hq", hq: "hq", crew: "crew", cook: "crew", host: "crew", kitchen: "kitchen" };

/**
 * "I am now…": one person, several roles (an admin who also waits tables).
 * Lists the person's roles with the current one ticked; a tap opens that app.
 * Sign out returns to the login door.
 */
export function RoleSwitch({ current, onClose }: { current: string; onClose: () => void }) {
  const tr = useTr();
  const session = sessionStore.use();
  const access = accessStore.use();
  // A real account sees only its own roles; the demo list is for the demo build only.
  // A live site never sends anyone to another console (ADR-043): each app shows only
  // its own roles, and a person with another app opens that app's own address.
  const all = session && access ? realSeats(access) : LIVE_SITE ? [] : SEATS;
  const seats = LIVE_SITE ? all.filter((s) => APP_OF[s.id] === APP_OF[current]) : all;
  return (
    <Sheet open onClose={onClose} label={tr("Switch role")} title={false}>
      <div className="px-5 pt-1 pb-10">
        <h2 className="text-[30px] leading-tight font-bold tracking-[-0.025em]">{tr("I am now…")}</h2>
        <p className="mt-0.5 text-[14px] text-g-muted">{LIVE_SITE ? tr("Your role in this app.") : tr("Your roles in your venues. The app opens for the role you pick.")}</p>
        <div className="mt-6 grid gap-2">
          {seats.map((s) => {
            const on = s.id === current || (current === "crew" && s.id === "cook");
            return (
              <a
                key={s.id}
                href={on ? undefined : s.href}
                onClick={(e) => {
                  if (on) {
                    e.preventDefault();
                    onClose();
                  } else haptic("success");
                }}
                aria-current={on ? "true" : undefined}
                className={`press flex items-center gap-3 rounded-[22px] p-2.5 pr-4 transition-colors ${on ? "bg-g-blue-soft" : "bg-g-fill"}`}
              >
                <ArtTile name={s.art} size={48} bare />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[16px] font-semibold ${on ? "text-g-blue" : ""}`}>{tr(s.role)}</span>
                  <span className="block truncate text-[13px] text-g-muted">
                    {s.venue} · {tr(s.sub)}
                  </span>
                </span>
                {on && (
                  <span className="blue-grad grid size-7 shrink-0 place-items-center rounded-full">
                    <Check size={15} strokeWidth={3} />
                  </span>
                )}
              </a>
            );
          })}
        </div>
        {session && <p className="mt-6 truncate px-1 text-center text-[13px] text-g-muted">{tr("Signed in as {who}", { who: session.email })}</p>}
        <a
          href={LOGIN_HREF}
          onClick={(e) => {
            haptic("light");
            // A real account signs out here and comes back to the sign-in; the demo goes to the demo door.
            if (session || demoChoice.get()) {
              e.preventDefault();
              demoChoice.set(false);
              void signOut().then(() => window.location.reload());
            }
          }}
          className="press mt-6 flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold text-[#e5484d]">
          <LogOut size={17} strokeWidth={2.2} /> {tr("Sign out")}
        </a>
      </div>
    </Sheet>
  );
}
