import type { Menu, MenuItem, Station } from "@yanyin/domain";
import { stationFor } from "@yanyin/domain";
import { createStore } from "./store";
import { venueStation } from "./demo-kitchen";

/*
 * One staff app for every role (ADR-027). Everyone gets the same core: home
 * with the shift, checklist, news and tasks, chat, cabinet (quests, XP, pay,
 * history), notifications, search and Yan. Each role a person holds adds its
 * own pack of sections on top; roles add up (a bartender who also waits
 * tables sees both packs). The admin gives roles in the team; the person
 * picks one at sign-up from the invite. The server checks every action by
 * ROLE_PERMISSIONS, the packs only decide what is shown.
 */

export type CrewRole = "waiter" | "host" | "bartender" | "cook" | "hookah";

/** A section the crew app can show. Core sections are for everyone. */
export type CrewSection =
  // core
  | "me"
  | "chat"
  | "cabinet"
  // hall pack (waiter, host)
  | "hall"
  | "tables"
  | "orders"
  | "bookings"
  | "bills"
  | "kitchen"
  // station pack (bartender, cook, hookah)
  | "queue"
  | "stop";

export type RolePack = {
  name: string;
  /** Short line under the name: what the pack adds. */
  adds: string;
  /** Group title of the pack in the menu. */
  group: string;
  sections: CrewSection[];
  /** The station whose tickets this role works (station roles only). */
  station?: "bar" | "kitchen" | "hookah";
  /** Sees bill sums and takes payment. */
  money: boolean;
};

export const ROLE_PACKS: Record<CrewRole, RolePack> = {
  waiter: { name: "Waiter", adds: "Tables, orders, bill and payment, bookings, kitchen status", group: "Hall", sections: ["hall", "tables", "orders", "bookings", "bills", "kitchen"], money: true },
  host: { name: "Host", adds: "Floor, bookings, the waiting queue", group: "Hall", sections: ["hall", "tables", "bookings"], money: false },
  bartender: { name: "Bartender", adds: "Bar queue, bar stop-list, table context", group: "Bar", sections: ["queue", "stop"], station: "bar", money: false },
  cook: { name: "Cook", adds: "Kitchen queue, kitchen stop-list, table context", group: "Kitchen", sections: ["queue", "stop"], station: "kitchen", money: false },
  hookah: { name: "Hookah master", adds: "Hookah queue, coal changes, stop-list", group: "Hookah", sections: ["queue", "stop"], station: "hookah", money: false },
};

export const CREW_ROLES = Object.keys(ROLE_PACKS) as CrewRole[];

const PARAM: Record<string, CrewRole> = { waiter: "waiter", host: "host", bar: "bartender", bartender: "bartender", barista: "bartender", cook: "cook", chef: "cook", kitchen: "cook", hookah: "hookah" };

/** The roles this person holds here. A link can set them for the demo: crew.html?role=cook or ?role=waiter,bar. */
export const crewRolesStore = createStore<CrewRole[]>("yanyin:crew-roles", ["waiter"]);

export function rolesFromLink(search: string): CrewRole[] | null {
  const raw = new URLSearchParams(search).get("role");
  if (!raw) return null;
  const roles = [...new Set(raw.split(",").map((r) => PARAM[r.trim().toLowerCase()]).filter(Boolean))] as CrewRole[];
  return roles.length ? roles : null;
}

/** Everything a set of roles shows, in menu order. */
export function sectionsOf(roles: CrewRole[]): Set<CrewSection> {
  return new Set<CrewSection>(["me", "chat", "cabinet", ...roles.flatMap((r) => ROLE_PACKS[r].sections)]);
}

/** Money (bill sums, payment) is shown when any role handles it. */
export const seesMoney = (roles: CrewRole[]) => roles.some((r) => ROLE_PACKS[r].money);

/** The station-role packs this person has (each gets its own queue). */
export const stationRoles = (roles: CrewRole[]) => roles.filter((r) => ROLE_PACKS[r].station);

/** Which station pack makes a dish: the bar (drinks), the hookah or the kitchen (everything else). */
export function packStationOf(menu: Menu, item: MenuItem): "bar" | "kitchen" | "hookah" {
  const cat = menu.categories.find((c) => c.id === item.categoryId);
  if (stationFor(cat?.role ?? "main") === "hookah") return "hookah";
  const s: Station = venueStation(menu, item);
  return s === "bar" ? "bar" : "kitchen";
}
