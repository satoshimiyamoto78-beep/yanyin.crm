"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { authRpc, failed, useAccess, type Access, type VenueAccess } from "@/lib/auth";
import { createStore } from "@/lib/store";
import { CrewPrefsProvider } from "@/components/crew/prefs";
import { OwnerSignIn } from "./OwnerSignIn";

/*
 * The consoles open on real data for a signed-in person (ADR-033) and as the
 * demo otherwise. On the live sites the sign-in comes first, with the demo one
 * tap away; inside a demo build (the artifacts, NEXT_PUBLIC_SPLIT unset) the
 * demo opens straight away, as before.
 */

export const demoChoice = createStore<boolean>("yanyin:console-demo", false);
const LIVE_SITE = process.env.NEXT_PUBLIC_SPLIT === "1";

const mounted = () => () => {};
function useMounted() {
  return useSyncExternalStore(mounted, () => true, () => false);
}

type FounderVenue = { locationId: string; orgId: string; slug: string; name: string; status: VenueAccess["status"] };

/**
 * The venue this console works on: the person's own venue for that slug; the
 * founder may open any venue as its owner.
 */
function useVenue(access: Access | null, slug?: string): VenueAccess | null {
  const [founderVenue, setFounderVenue] = useState<VenueAccess | null>(null);
  const own = access?.venues.find((v) => v.slug === slug) ?? null;
  const founder = !!access?.founder && !own && !!slug;
  useEffect(() => {
    if (!founder) return;
    let alive = true;
    void authRpc<FounderVenue[]>("platform_venues").then((vs) => {
      if (!alive || failed(vs)) return;
      const v = vs.find((x) => x.slug === slug);
      if (v) setFounderVenue({ ...v, roles: ["owner"] });
    });
    return () => {
      alive = false;
    };
  }, [founder, slug]);
  return own ?? (founder ? founderVenue : null);
}

export function ConsoleGate({
  surface,
  slug,
  children,
}: {
  surface: "hq" | "core";
  slug?: string;
  children: (a: { access: Access | null; venue: VenueAccess | null }) => ReactNode;
}) {
  const ready = useMounted();
  const { session, access } = useAccess();
  const demo = demoChoice.use();
  const venue = useVenue(access, slug);
  if (!ready) return null;
  if (!session && LIVE_SITE && !demo)
    return (
      <CrewPrefsProvider>
        <OwnerSignIn surface={surface} onDemo={() => demoChoice.set(true)} />
      </CrewPrefsProvider>
    );
  return <>{children({ access, venue })}</>;
}
