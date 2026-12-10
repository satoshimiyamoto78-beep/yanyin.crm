"use client";

import { rpc } from "./live-menu";
import { deviceMe } from "./device-live";
import { deviceToken } from "./live-station";
import { FLOOR_KEY } from "./live-floor";

/*
 * Lock-screen notifications on a waiter's phone (ADR-049). The phone registers
 * the service worker (/sw.js), subscribes with the venue's public VAPID key and
 * hands the subscription to the database for the person working on it. From
 * then on a mention, a task or a guest's QR order waiting for the OK reaches
 * the phone even with the app closed. On iPhone this works only after "Add to
 * Home Screen" (iOS 16.4+).
 */

export type PushState = "unsupported" | "needs-install" | "off" | "denied" | "on";

const supported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const standalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);

const ios = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Where this phone stands with push. */
export async function pushState(): Promise<PushState> {
  if (!supported()) return ios() && !standalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

const b64 = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Turn push on for the person on this phone. Must run from a tap (the browser asks permission). */
export async function enablePush(lang: string): Promise<PushState> {
  if (!supported()) return ios() && !standalone() ? "needs-install" : "unsupported";
  const token = deviceToken(FLOOR_KEY);
  if (!token) return "unsupported";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  let key = await rpc<string | null>("push_public_key", {});
  if (!key) {
    // The very first phone of the platform: ask the push function to make the keys.
    await fetch("https://jsakozxrtxoekbyuufcv.supabase.co/functions/v1/push", { method: "POST", body: "{}" }).catch(() => null);
    key = await rpc<string | null>("push_public_key", {});
  }
  if (!key) return "off";
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }));
  const me = deviceMe.get();
  const ok = await rpc<boolean>("device_push_subscribe", {
    device_token: token,
    sub: sub.toJSON(),
    waiter: me && /^[0-9a-f-]{36}$/i.test(me) ? me : null,
    lang: ["ru", "vi"].includes(lang) ? lang : "en",
  });
  return ok ? "on" : "off";
}
