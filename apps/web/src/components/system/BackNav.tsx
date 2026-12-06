"use client";

import { useEffect, useRef } from "react";
import { haptic } from "@/lib/haptics";

/*
 * The phone's back button in every app (ADR-045), one rule for all:
 * - an open page (Sheet) closes first (components/guest/ui.tsx keeps its own entries);
 * - inside a section, back returns to the app's home section;
 * - on the home section, the first back shows "Press back again to exit" and
 *   the app stays; a second back within 2 seconds leaves.
 *
 * History holds: [base] [guard] [pages...]. Pages and steps copy the current
 * state when they push, so they carry `yanyinGuard` too; landing on an entry
 * without it means the person went back past the guard.
 */

type St = { yanyinGuard?: 1 } | null;
const state = () => (history.state as St) ?? null;
// Next.js keeps its own marks in history.state and reloads the page on a popstate
// without them, so the entry we add carries them along.
const guard = () => ({ ...((history.state as object | null) ?? {}), yanyinGuard: 1 as const });

export function useBackNav({ atHome, goHome, exitText }: { atHome: boolean; goHome: () => void; exitText: string }) {
  const home = useRef({ atHome, goHome, exitText });
  useEffect(() => {
    home.current = { atHome, goHome, exitText };
  }, [atHome, goHome, exitText]);

  useEffect(() => {
    if (!state()?.yanyinGuard) history.pushState(guard(), "");
    let rearm: ReturnType<typeof setTimeout> | undefined;
    const onPop = () => {
      if (state()?.yanyinGuard) return; // a page or a step closed; the app stays where it is
      // Past the guard: an inner section goes home; home warns once, and the next back leaves.
      if (!home.current.atHome) {
        home.current.goHome();
        history.pushState(guard(), "");
        return;
      }
      haptic("light");
      toast(home.current.exitText);
      clearTimeout(rearm);
      rearm = setTimeout(() => {
        if (!state()?.yanyinGuard) history.pushState(guard(), "");
      }, 2000);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      clearTimeout(rearm);
    };
  }, []);
}

/** A short pill at the bottom, above the navigation. */
function toast(text: string) {
  document.getElementById("yanyin-exit-toast")?.remove();
  const el = document.createElement("div");
  el.id = "yanyin-exit-toast";
  el.setAttribute("role", "status");
  el.textContent = text;
  el.className =
    "pointer-events-none fixed left-1/2 z-[300] -translate-x-1/2 rounded-full bg-g-ink px-4 py-2.5 text-[14px] font-semibold whitespace-nowrap text-g-bg shadow-[0_10px_30px_rgba(0,0,0,0.25)] transition-[opacity,translate] duration-300 animate-rise";
  el.style.bottom = "calc(max(env(safe-area-inset-bottom), 12px) + 96px)";
  document.body.appendChild(el);
  setTimeout(() => el.classList.add("opacity-0", "translate-y-2"), 1700);
  setTimeout(() => el.remove(), 2000);
}
