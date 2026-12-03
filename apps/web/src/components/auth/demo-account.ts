import type { ArtName } from "@/components/system/Art";
import { go } from "@/lib/surfaces";

/*
 * The demo account and where each of its roles leads. On the backend this is
 * the person's memberships (organisation, venue, roles); the login screen
 * lists them and opens the right app for the role picked.
 */

export type Seat = { id: string; venue: string; city: string; role: string; sub: string; href: string; art: ArtName };

export const DEMO_PHONE = "905 123 456";
export const DEMO_CODE = "123456";

export const SEATS: Seat[] = [
  { id: "core", venue: "yanyin", city: "Platform", role: "Platform owner", sub: "All venues, MRR, Yan, features", href: go("core"), art: "trophy" },
  { id: "owner", venue: "Samarkand", city: "Da Nang", role: "Owner", sub: "Finance, reports, payments + all the admin does", href: go("hq", "?as=owner"), art: "tips" },
  { id: "hq", venue: "Samarkand", city: "Da Nang", role: "Admin", sub: "Menu, stock, team, shifts, floor · no finance", href: go("hq"), art: "sales" },
  { id: "crew", venue: "Samarkand", city: "Da Nang", role: "Waiter", sub: "Tables, orders, tips, quests", href: go("crew"), art: "tables" },
  { id: "kitchen", venue: "Samarkand", city: "Da Nang", role: "Station screen", sub: "Kitchen or bar tablet", href: go("kitchen"), art: "kitchen" },
  { id: "cook", venue: "Samarkand", city: "Da Nang", role: "Cook", sub: "The kitchen queue on your phone", href: go("kitchen", "?me=chef_dima"), art: "salad" },
  { id: "host", venue: "Samarkand", city: "Da Nang", role: "Host", sub: "Bookings, the queue, seating", href: go("crew", "?tab=bookings"), art: "bookings" },
];

/** Where the app sends someone back to choose another role or account. */
export const LOGIN_HREF = go("login");
export const START_HREF = go("start");
