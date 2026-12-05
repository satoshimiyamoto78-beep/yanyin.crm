"use client";

import { createStore } from "./store";
import type { Person } from "@yanyin/domain";

/*
 * Each person's chosen @ID (ADR-015). One @ID per person across the whole
 * platform; changing it keeps every order, tip and review, which are stored
 * against the internal id. In the demo the choice lives in this browser and
 * is shared by the waiter app, the station screen and the admin console.
 */
// On a live console the @IDs are the venue's document (ADR-035).
const handles = createStore<Record<string, string>>("yanyin:handles", {}, { sync: "venue" });

/** Chosen @IDs by internal person id. */
export function useHandles(): Record<string, string> {
  return handles.use();
}

export function saveHandle(personId: string, handle: string) {
  handles.set((m) => ({ ...m, [personId]: handle }));
}

/** The team with everyone's chosen @ID applied. */
export function withHandles(team: Person[], handles: Record<string, string>): Person[] {
  return team.map((p) => (handles[p.id] ? { ...p, handle: handles[p.id]! } : p));
}
