"use client";

import { useEffect } from "react";
import { createStore } from "./store";
import { beginWrite } from "./writes";
import { markNet } from "./connection";

/*
 * Real accounts for owners, managers and the founder (ADR-033), on Supabase
 * Auth with plain fetch (no SDK in the bundle). Accounts come only by
 * invitation: a one-time code from the founder or the venue owner, checked by
 * the Edge Function "join", which creates the account already confirmed. The
 * session (access + refresh token) lives in this browser; every call to the
 * database goes with the access token, so the server checks the person's own
 * rights (RLS and the role checks inside each function).
 *
 * Without a session the consoles run as the demo, as before.
 */

const SB = "https://jsakozxrtxoekbyuufcv.supabase.co";
const KEY = "sb_publishable_E16DoK8cDJZVDR8EvYZLUQ_oePz2uoj";

export type Session = { access: string; refresh: string; expires: number; userId: string; email: string };
export type VenueAccess = {
  orgId: string;
  locationId: string;
  slug: string;
  name: string;
  roles: string[];
  status: "open" | "paused" | "deleted";
  /** What this person may do here, as the database checks it (ADR-038). */
  perms?: string[];
  /** The venue's money, an ISO 4217 code. */
  currency?: string;
};
export type Access = { userId: string; email: string; name: string; handle?: string | null; founder: boolean; venues: VenueAccess[] };

/**
 * The rights that open the hq console, the same list as private.console_ok in
 * the database: a waiter or cook has none of them and works in their own app.
 */
const CONSOLE_PERMS = ["menu.edit", "stock.edit", "team.edit", "schedule.edit", "reports.view", "finance.view", "settings.money", "settings.edit", "quests.edit"];
export const canConsole = (v: VenueAccess) => (v.perms ?? []).some((p) => CONSOLE_PERMS.includes(p));

export const sessionStore = createStore<Session | null>("yanyin:session", null);
export const accessStore = createStore<Access | null>("yanyin:access", null);

/** A short, human reason for a failed call, in English (the screens translate it). */
export type Fail = { error: string };
const fail = (error: string): Fail => ({ error });
export const failed = (x: unknown): x is Fail => !!x && typeof x === "object" && "error" in x;

async function call(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<{ ok: boolean; status: number; body: unknown }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, status: 0, body: null };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init.timeoutMs ?? 12000);
  try {
    const res = await fetch(`${SB}${path}`, { ...init, signal: ctl.signal });
    markNet(true);
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { ok: res.ok, status: res.status, body };
  } catch {
    markNet(false);
    return { ok: false, status: 0, body: null };
  } finally {
    clearTimeout(t);
  }
}

type TokenBody = { access_token: string; refresh_token: string; expires_in: number; user: { id: string; email: string } };
const toSession = (b: TokenBody): Session => ({
  access: b.access_token,
  refresh: b.refresh_token,
  expires: Date.now() + b.expires_in * 1000,
  userId: b.user.id,
  email: b.user.email,
});

export async function signIn(email: string, password: string): Promise<Session | Fail> {
  const r = await call("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: KEY, "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  if (r.status === 0) return fail("No connection");
  if (!r.ok) return fail("Wrong email or password");
  const s = toSession(r.body as TokenBody);
  sessionStore.set(s);
  return s;
}

export async function signOut() {
  const s = sessionStore.get();
  sessionStore.set(null);
  accessStore.set(null);
  if (s) void call("/auth/v1/logout", { method: "POST", headers: { apikey: KEY, authorization: `Bearer ${s.access}` } });
}

let refreshing: Promise<Session | null> | null = null;
/** A fresh access token, refreshed a minute before it runs out; null when signed out or the session is gone. */
export async function liveSession(): Promise<Session | null> {
  const s = sessionStore.get();
  if (!s) return null;
  if (s.expires - Date.now() > 60_000) return s;
  refreshing ??= (async () => {
    const r = await call("/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: KEY, "content-type": "application/json" },
      body: JSON.stringify({ refresh_token: s.refresh }),
    });
    if (r.ok) {
      const n = toSession(r.body as TokenBody);
      sessionStore.set(n);
      return n;
    }
    // Offline: keep the old one and try again later. Refused: the session is over.
    if (r.status >= 400 && r.status < 500) {
      sessionStore.set(null);
      accessStore.set(null);
    }
    return null;
  })().finally(() => (refreshing = null));
  return refreshing;
}

/** A database function called as the signed-in person. */
/* Reads, and the saves that register their write when the change is made (lib/cloud-docs.ts, lib/venue-sync.ts). */
const NOT_WRITES = /^(doc_list|doc_save|platform_doc_list|platform_doc_save|hq_save_menu|hq_save_games|hq_live|hq_sales|hq_finance|hq_stock|hq_quests|hq_devices|hq_invites|hq_onboarding|my_access|my_device|platform_live|platform_venues|staff_sync|staff_note_read)$/;

/** A signed-in call; every call that changes something is a write (lib/writes.ts). */
export async function authRpc<T>(fn: string, body: unknown = {}): Promise<T | Fail> {
  if (NOT_WRITES.test(fn)) return authCall<T>(fn, body);
  const end = beginWrite();
  const r = await authCall<T>(fn, body);
  end(failed(r) ? r.error : null);
  return r;
}

async function authCall<T>(fn: string, body: unknown): Promise<T | Fail> {
  const s = await liveSession();
  if (!s) return fail("Sign in first");
  const r = await call(`/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: KEY, authorization: `Bearer ${s.access}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status === 0) return fail("No connection");
  if (!r.ok) {
    const m = (r.body as { message?: string } | null)?.message ?? "";
    return fail(m && m.length < 120 && !/[{}]/.test(m) ? m.charAt(0).toUpperCase() + m.slice(1) : "Something went wrong");
  }
  return r.body as T;
}

/** What a code is for, before the person signs up: founder rights, a venue, or a password reset (ADR-050). */
export type InviteInfo = { kind: "founder" | "venue" | "reset"; venue: string | null; name?: string | null };
export async function checkInvite(code: string): Promise<InviteInfo | Fail> {
  const r = await call("/functions/v1/join", {
    method: "POST",
    headers: { apikey: KEY, "content-type": "application/json" },
    body: JSON.stringify({ code, check: true }),
  });
  if (r.status === 0) return fail("No connection");
  if (!r.ok) return fail("This code is not valid or was already used");
  return r.body as InviteInfo;
}

/** A reset link from the owner: sets the new password, then signs in with it. */
export async function resetByCode(code: string, password: string): Promise<Access | Fail> {
  const r = await call("/functions/v1/join", {
    method: "POST",
    headers: { apikey: KEY, "content-type": "application/json" },
    body: JSON.stringify({ code, password }),
  });
  if (r.status === 0) return fail("No connection");
  const b = r.body as { email?: string; error?: string } | null;
  if (!r.ok || !b?.email) return fail(b?.error === "password" ? "The password needs at least 8 characters" : "This link is not valid or was already used");
  const s = await signIn(b.email, password);
  if (failed(s)) return s;
  const acc = await authRpc<Access>("my_access");
  if (!failed(acc)) accessStore.set(acc);
  return acc;
}

/** Signs in and reads what the person may do (the staff app's own door). */
export async function signInAccess(email: string, password: string): Promise<Access | Fail> {
  const s = await signIn(email, password);
  if (failed(s)) return s;
  const acc = await authRpc<Access>("my_access");
  if (!failed(acc)) accessStore.set(acc);
  return acc;
}

/** Rights that mean the person works on the floor or at a station, so a phone app is for them. */
const FLOOR_PERMS = ["orders.take", "payments.accept", "station.screen"];
export const canFloor = (v: VenueAccess) => (v.perms ?? []).some((p) => FLOOR_PERMS.includes(p));

/**
 * Joins by invitation: creates the account (or, when the email already has
 * one, signs in with the password), then uses the code.
 */
export async function joinByCode(a: { code: string; email: string; password: string; name: string }): Promise<Access | Fail> {
  const r = await call("/functions/v1/join", {
    method: "POST",
    headers: { apikey: KEY, "content-type": "application/json" },
    body: JSON.stringify(a),
  });
  if (r.status === 0) return fail("No connection");
  const err = (r.body as { error?: string } | null)?.error;
  if (!r.ok && err !== "exists") {
    if (err === "password") return fail("The password needs at least 8 characters");
    if (err === "email") return fail("Check the email");
    return fail("This code is not valid or was already used");
  }
  const s = await signIn(a.email, a.password);
  if (failed(s)) return err === "exists" ? fail("This email already has an account: enter its password") : s;
  const acc = await authRpc<Access>("redeem_invite", { code: a.code });
  if (!failed(acc)) accessStore.set(acc);
  return acc;
}

/** Signed-in person's access, read once per page and kept for offline starts. */
export async function loadAccess(): Promise<Access | null> {
  const a = await authRpc<Access>("my_access");
  if (failed(a)) return accessStore.get();
  accessStore.set(a);
  return a;
}

export function useAccess() {
  const session = sessionStore.use();
  const access = accessStore.use();
  useEffect(() => {
    if (session) void loadAccess();
  }, [session]);
  return { session, access: session ? access : null };
}

/** Uploads a dish photo to the venue's folder; returns its public address. */
export async function uploadPhoto(orgId: string, file: Blob): Promise<string | Fail> {
  const s = await liveSession();
  if (!s) return fail("Sign in first");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const name = `${orgId}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const r = await call(`/storage/v1/object/menu-photos/${name}`, {
    method: "POST",
    headers: { apikey: KEY, authorization: `Bearer ${s.access}`, "content-type": file.type || "image/jpeg", "cache-control": "31536000" },
    body: file,
    timeoutMs: 45000,
  });
  if (r.status === 0) return fail("No connection");
  if (!r.ok) return fail("The photo was not saved");
  return `${SB}/storage/v1/object/public/menu-photos/${name}`;
}

/** Shrinks a camera photo to at most 1600 px and JPEG before upload (phones shoot 4–12 MB). */
export async function shrinkPhoto(file: File, max = 1600): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    return out ?? file;
  } catch {
    return file;
  }
}
