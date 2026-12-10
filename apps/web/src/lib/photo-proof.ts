"use client";

import { LIVE } from "./live";
import { KEY } from "./live-menu";
import { deviceToken } from "./live-station";
import { FLOOR_KEY } from "./live-floor";
import { liveSession } from "./auth";

/*
 * Photo proof for a checklist item (ADR-049). The phone's camera takes the
 * picture, the browser shrinks it to a JPEG of at most 1280 px (about
 * 100–200 KB), and a paired device uploads it to the venue's private folder
 * through a one-time URL from the `upload` function. The mark keeps the path;
 * the console shows the photo to the admin.
 */

const FN = "https://jsakozxrtxoekbyuufcv.supabase.co/functions/v1/upload";

/** Ask the camera for one photo; null when the person closes it. */
export function takePhoto(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.capture = "environment";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    // Some browsers never fire change on cancel; the focus coming back ends the wait.
    window.addEventListener("focus", () => setTimeout(() => !input.files?.length && resolve(null), 1500), { once: true });
    input.click();
  });
}

/** Shrink to a JPEG no wider or taller than `max` px. */
export async function shrink(file: File, max = 1280): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("no image"))), "image/jpeg", 0.72));
}

/** Upload the photo for this venue; the storage path, or null offline or unpaired. */
export async function uploadProof(file: File): Promise<string | null> {
  const token = deviceToken(FLOOR_KEY) ?? deviceToken();
  if (!LIVE || !token) return null;
  try {
    const blob = await shrink(file);
    const slot = await fetch(FN, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device_token: token }) });
    if (!slot.ok) return null;
    const { path, url } = (await slot.json()) as { path: string; url: string };
    const put = await fetch(url, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: blob });
    return put.ok ? path : null;
  } catch {
    return null;
  }
}

/** A stored proof (a path), not the demo's "photo". */
export const isPhotoPath = (v?: string) => !!v && /^[0-9a-f-]{36}\//.test(v);

/** Open a checklist photo on the console: a 10-minute signed link from Storage. */
export async function openPhoto(path: string): Promise<boolean> {
  const s = await liveSession();
  if (!s) return false;
  const base = "https://jsakozxrtxoekbyuufcv.supabase.co/storage/v1";
  const tab = window.open("", "_blank");
  try {
    const r = await fetch(`${base}/object/sign/checklist-photos/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: KEY, authorization: `Bearer ${s.access}` },
      body: JSON.stringify({ expiresIn: 600 }),
    });
    const { signedURL } = (await r.json()) as { signedURL?: string };
    if (!r.ok || !signedURL) throw new Error("no link");
    if (tab) tab.location.href = base + signedURL;
    else window.location.href = base + signedURL;
    return true;
  } catch {
    tab?.close();
    return false;
  }
}
