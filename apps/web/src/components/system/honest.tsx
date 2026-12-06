"use client";

import { AlertTriangle, LoaderCircle } from "lucide-react";
import { useEffect } from "react";
import type { IslandNotice } from "@/components/guest/motion";
import { claimWrites, onLostWrite } from "@/lib/writes";

/*
 * Honest notices (ADR-038), shared by every app. A notice that reports an
 * action waits for the database: if the action wrote something, the island
 * says "Saving…" until the database answers, then shows the notice as asked
 * (the green tick) or "Not saved" with the reason. An error notice shows at
 * once. Nothing was written (a copied link, a filter)? It shows at once too.
 */

type Tr = (s: string, v?: Record<string, string | number>) => string;

export function honest<N extends IslandNotice>(show: (n: N) => void, tr: Tr) {
  return (n: N) => {
    if (n.tone === "orange") return show(n);
    void claimWrites().then(async ({ count, pending, result }) => {
      if (!count) return show(n);
      if (pending)
        show({
          title: tr("Saving…"),
          tone: "blue",
          transient: true,
          icon: <LoaderCircle size={15} strokeWidth={2.6} className="animate-spin" />,
        } as N);
      const error = await result;
      show(error ? (failure(tr, error) as N) : n);
    });
  };
}

const failure = (tr: Tr, error: string): IslandNotice => ({
  title: tr("Not saved"),
  text: tr(error),
  tone: "orange",
  icon: <AlertTriangle size={15} strokeWidth={2.6} />,
});

/** A failed save that no notice was waiting for still shows. */
export function useLostWrites(show: (n: IslandNotice) => void, tr: Tr) {
  useEffect(() => onLostWrite((e) => show(failure(tr, e))));
}
