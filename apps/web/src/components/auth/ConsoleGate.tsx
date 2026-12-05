"use client";

import { LogOut, ShieldAlert } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { authRpc, failed, signOut, useAccess, type Access, type VenueAccess } from "@/lib/auth";
import { createStore } from "@/lib/store";
import { CrewPrefsProvider, useTr } from "@/components/crew/prefs";
import { OwnerSignIn } from "./OwnerSignIn";
import { AuthFrame } from "./LoginApp";

/*
 * The consoles (ADR-033, ADR-034). On the live sites (NEXT_PUBLIC_SPLIT=1)
 * there is no demo: a person signs in first, core opens only for the founder
 * and hq only for people of that venue (or the founder), and what they see is
 * the database, nothing made up. Inside a demo build (the artifacts) the demo
 * console opens straight away, as before.
 */

export const demoChoice = createStore<boolean>("yanyin:console-demo", false);
export const LIVE_SITE = process.env.NEXT_PUBLIC_SPLIT === "1";

const mounted = () => () => {};
function useMounted() {
  return useSyncExternalStore(mounted, () => true, () => false);
}

type FounderVenue = { locationId: string; orgId: string; slug: string; name: string; status: VenueAccess["status"] };

/**
 * The venue this console works on: the person's own venue for that slug; the
 * founder may open any venue as its owner. `undefined` while still looking.
 */
function useVenue(access: Access | null, slug?: string): VenueAccess | null | undefined {
  const [founderVenue, setFounderVenue] = useState<VenueAccess | null | undefined>(undefined);
  const own = access?.venues.find((v) => v.slug === slug) ?? null;
  const founder = !!access?.founder && !own && !!slug;
  useEffect(() => {
    if (!founder) return;
    let alive = true;
    void authRpc<FounderVenue[]>("platform_venues").then((vs) => {
      if (!alive) return;
      const v = failed(vs) ? undefined : vs.find((x) => x.slug === slug);
      setFounderVenue(v ? { ...v, roles: ["owner"] } : null);
    });
    return () => {
      alive = false;
    };
  }, [founder, slug]);
  if (!access) return undefined;
  if (own) return own;
  return founder ? founderVenue : null;
}

export function ConsoleGate({
  surface,
  slug,
  children,
}: {
  surface: "hq" | "core";
  slug?: string;
  children: (a: { access: Access | null; venue: VenueAccess | null; live: boolean }) => ReactNode;
}) {
  const ready = useMounted();
  const { session, access } = useAccess();
  const demo = demoChoice.use();
  const venue = useVenue(access, slug);
  if (!ready) return null;
  if (!LIVE_SITE) {
    // Demo build: the demo console, or the real venue for someone who signed in here.
    if (!session && !demo) return <>{children({ access: null, venue: null, live: false })}</>;
    return <>{children({ access, venue: venue ?? null, live: false })}</>;
  }
  if (!session)
    return (
      <CrewPrefsProvider>
        <OwnerSignIn surface={surface} />
      </CrewPrefsProvider>
    );
  // Signed in: wait for the rights, then let in only who belongs here.
  if (!access || (surface === "hq" && venue === undefined)) return <Waiting />;
  const allowed = surface === "core" ? access.founder : !!venue;
  if (!allowed)
    return (
      <CrewPrefsProvider>
        <NoAccess surface={surface} email={access.email} />
      </CrewPrefsProvider>
    );
  return <>{children({ access, venue: venue ?? null, live: true })}</>;
}

function Waiting() {
  return (
    <main className="grid min-h-dvh place-items-center bg-g-bg">
      <span className="size-8 animate-spin rounded-full border-[3px] border-g-fill border-t-g-blue" aria-label="Loading" />
    </main>
  );
}

function NoAccess({ surface, email }: { surface: "hq" | "core"; email: string }) {
  const tr = useTr();
  return (
    <AuthFrame
      step={0}
      onBack={() => {}}
      title={tr("No access here")}
      sub={surface === "core" ? tr("This console is for the platform owner only.") : tr("This account is not on the team of this venue.")}
    >
      <div className="grid gap-3 pt-6">
        <p className="flex items-start gap-2.5 rounded-[24px] bg-g-fill px-4 py-3.5 text-[14px] leading-snug text-g-muted">
          <ShieldAlert size={18} strokeWidth={2} className="mt-px shrink-0 text-[#e5484d]" />
          {tr("Signed in as {who}", { who: email })}
        </p>
        <button
          type="button"
          onClick={() => void signOut().then(() => window.location.reload())}
          className="press flex h-14 items-center justify-center gap-2 rounded-full bg-g-fill text-[16px] font-semibold text-[#e5484d]"
        >
          <LogOut size={18} strokeWidth={2.2} /> {tr("Sign out")}
        </button>
      </div>
    </AuthFrame>
  );
}
