"use client";

import { useEffect } from "react";
import { BASE, KEY } from "@/lib/live-menu";

/*
 * Support (ADR-037): on the working sites every error the browser sees goes to
 * report_error in the database, once per distinct error (repeats only count).
 * Claude reads that list, finds the cause and fixes it. Demo builds report nothing.
 */
const surface = process.env.NEXT_PUBLIC_SURFACE ?? "web";
const on = process.env.NEXT_PUBLIC_SPLIT === "1";
const sent = new Set<string>();

function report(message: string, stack?: string) {
  const key = `${message}|${stack?.split("\n")[1] ?? ""}`;
  // Each distinct error once per page load; noise from extensions and aborted fetches is skipped.
  if (sent.has(key) || sent.size > 20) return;
  if (/ResizeObserver loop|AbortError|chrome-extension:|Script error\.?$/i.test(`${message} ${stack ?? ""}`)) return;
  sent.add(key);
  let token: string | null = null;
  try {
    token = localStorage.getItem("yanyin:floor-device") ?? localStorage.getItem("yanyin:device");
  } catch {}
  void fetch(`${BASE}/report_error`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: KEY },
    body: JSON.stringify({
      surface,
      message: message.slice(0, 1000),
      stack: stack?.slice(0, 4000) ?? null,
      url: location.href.replace(/([?&]d=)[a-f0-9]+/i, "$1…").slice(0, 400),
      agent: navigator.userAgent.slice(0, 300),
      device_token: token && /^[a-f0-9]{32,64}$/i.test(token) ? token : null,
    }),
    keepalive: true,
  }).catch(() => {});
}

export function ErrorReporter() {
  useEffect(() => {
    if (!on) return;
    const onError = (e: ErrorEvent) => report(e.message || String(e.error), e.error instanceof Error ? e.error.stack : undefined);
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason as unknown;
      report(r instanceof Error ? r.message : String(r), r instanceof Error ? r.stack : undefined);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
