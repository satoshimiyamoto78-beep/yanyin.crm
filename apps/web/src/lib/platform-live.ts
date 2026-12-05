"use client";

import { useEffect } from "react";
import { authRpc, failed, sessionStore, accessStore as authAccess } from "./auth";
import { createStore } from "./store";

/*
 * The founder's real venues (ADR-033): status, plan and counts from the
 * database, and the actions that change them for real (pause, resume, delete,
 * restore, an owner's invitation code). The demo venues in lib/platform.ts
 * stay for the parts of the console that have no backend yet; a demo venue
 * with the same name as a real one shows and changes the real one.
 */

export type RealVenue = {
  locationId: string;
  orgId: string;
  slug: string;
  name: string;
  city: string;
  plan: string;
  status: "open" | "paused" | "deleted";
  pausedAt: string | null;
  deletedAt: string | null;
  purgeAt: string | null;
  members: number;
  ordersToday: number;
  devices: number;
};

export const realVenues = createStore<RealVenue[] | null>("yanyin:real-venues", null);

export async function refreshRealVenues() {
  const r = await authRpc<RealVenue[]>("platform_venues");
  if (!failed(r)) realVenues.set(r);
  return r;
}

/** The founder signed in: keeps the real venues fresh (on open and every minute). */
export function useRealVenues() {
  const session = sessionStore.use();
  const founder = authAccess.use()?.founder ?? false;
  const list = realVenues.use();
  useEffect(() => {
    if (!session || !founder) return;
    void refreshRealVenues();
    const t = setInterval(() => void refreshRealVenues(), 60_000);
    return () => clearInterval(t);
  }, [session, founder]);
  return session && founder ? list : null;
}

export async function setVenueState(locationId: string, state: "pause" | "open" | "delete" | "restore", reason?: string) {
  const r = await authRpc<RealVenue>("platform_venue_state", { location: locationId, state, reason: reason ?? null });
  if (!failed(r)) await refreshRealVenues();
  return r;
}

export const inviteOwner = (locationId: string, roles: string[] = ["owner"]) => authRpc<string>("platform_invite", { location: locationId, roles });
