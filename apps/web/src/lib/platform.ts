import { createStore } from "@/lib/store";
import { demo } from "./live";

/*
 * yanyin.core state: everything the founder can change about the platform.
 * Demo keeps it in the browser; on the server each store is a table in the
 * platform schema (not in any venue's organization), and every change writes
 * a row to the platform audit log (ADR-025).
 */

export const PLANS = ["Free", "Starter", "Pro", "Ultimate"] as const;
export type Plan = (typeof PLANS)[number];
export type VenueStatus = "live" | "trial" | "setup" | "paused";

export type Venue = {
  id: string;
  name: string;
  city: string;
  country: string;
  plan: Plan;
  status: VenueStatus;
  mrr: number;
  gmv: number;
  ai: number;
  active: string;
  staff: number;
  owner: string;
};

export const VENUES: Venue[] = demo([
  { id: "samarkand", name: "Samarkand", city: "Da Nang", country: "VN", plan: "Pro", status: "live", mrr: 1_490_000, gmv: 322_500_000, ai: 410_000, active: "now", staff: 9, owner: "@rustam" },
  { id: "zabey", name: "Zabey Community", city: "Da Nang", country: "VN", plan: "Pro", status: "live", mrr: 1_490_000, gmv: 211_800_000, ai: 265_000, active: "now", staff: 7, owner: "@zabey_admin" },
  { id: "pho-an", name: "Phở An", city: "Da Nang", country: "VN", plan: "Starter", status: "trial", mrr: 0, gmv: 48_200_000, ai: 52_000, active: "12 min ago", staff: 4, owner: "@an_owner" },
  { id: "the-deck", name: "The Deck", city: "Hoi An", country: "VN", plan: "Ultimate", status: "setup", mrr: 0, gmv: 0, ai: 18_000, active: "yesterday", staff: 2, owner: "@deck" },
  { id: "chaikhana", name: "Chaikhana No.1", city: "Tashkent", country: "UZ", plan: "Free", status: "live", mrr: 0, gmv: 0, ai: 4_000, active: "3 days ago", staff: 1, owner: "@chaikhana" },
], []);

/* ------------------------------------------------------------ Per-venue control */

/** Three-way override of a feature for one venue: follow the plan, force on, force off. */
export type Override = "plan" | "on" | "off";
export type VenueControl = {
  plan?: Plan;
  suspended?: { reason: string; at: string };
  trialEnds?: string;
  freeMonths?: number;
  features?: Record<string, Override>;
  yanCap?: number;
  note?: string;
  closed?: boolean;
};
export const venueControlStore = createStore<Record<string, VenueControl>>("yanyin:core-venues", {
  "pho-an": { trialEnds: "17 Nov" },
  "the-deck": { note: "Owner prefers Zalo. Menu is a two-column PDF; offered to import it for them." },
}, { sync: "platform", live: {} });

/** Support access: the founder or support opens a venue's console, with a reason and an end time; the owner is told. */
export type AccessSession = { id: string; venue: string; by: string; reason: string; from: string; until: string; ended?: boolean };
export const accessStore = createStore<AccessSession[]>("yanyin:core-access", [
  { id: "a1", venue: "pho-an", by: "founder", reason: "Help set up the kitchen printer", from: "11:58", until: "12:28", ended: true },
], { sync: "platform" });

/* ------------------------------------------------------------ Features */

export type Stage = "off" | "beta" | "on";
export type Feature = { name: string; stage: Stage; plans: Record<Plan, boolean>; killed?: boolean };
export const featureStore = createStore<Record<string, Feature>>("yanyin:core-features", {
  roulette: { name: "Food Roulette and Mystery dish", stage: "on", plans: { Free: false, Starter: true, Pro: true, Ultimate: true } },
  quests: { name: "Quests, XP and badges", stage: "on", plans: { Free: false, Starter: false, Pro: true, Ultimate: true } },
  yanGuest: { name: "Yan for guests", stage: "on", plans: { Free: false, Starter: false, Pro: true, Ultimate: true } },
  yanManager: { name: "Yan for the manager", stage: "beta", plans: { Free: false, Starter: false, Pro: false, Ultimate: true } },
  einvoice: { name: "E-invoices", stage: "on", plans: { Free: false, Starter: true, Pro: true, Ultimate: true } },
  multiVenue: { name: "Several venues", stage: "on", plans: { Free: false, Starter: false, Pro: false, Ultimate: true } },
  guides: { name: "Staff guides", stage: "beta", plans: { Free: true, Starter: true, Pro: true, Ultimate: true } },
  club: { name: "yanyin.club loyalty", stage: "off", plans: { Free: false, Starter: false, Pro: true, Ultimate: true } },
}, { sync: "platform" });

/* ------------------------------------------------------------ Plans and prices */

export type PlanSpec = {
  /** Monthly price in each country's currency, whole units. */
  price: Record<string, number>;
  staff: number;
  venues: number;
  /** Yan's monthly budget per venue, in VND. */
  yan: number;
  /** How much history the interface shows, in months (0 = all). */
  history: number;
};
export const CURRENCY: Record<string, string> = { VN: "₫", UZ: "сум", TJ: "сом" };
export const planStore = createStore<Record<Plan, PlanSpec>>("yanyin:core-plans", {
  Free: { price: { VN: 0, UZ: 0, TJ: 0 }, staff: 3, venues: 1, yan: 20_000, history: 3 },
  Starter: { price: { VN: 690_000, UZ: 350_000, TJ: 290 }, staff: 10, venues: 1, yan: 100_000, history: 12 },
  Pro: { price: { VN: 1_490_000, UZ: 750_000, TJ: 590 }, staff: 30, venues: 1, yan: 600_000, history: 24 },
  Ultimate: { price: { VN: 3_490_000, UZ: 1_700_000, TJ: 1390 }, staff: 0, venues: 0, yan: 1_000_000, history: 0 },
}, { sync: "platform" });
export type Promo = { code: string; off: number; months: number; uses: number; limit: number; active: boolean };
export const promoStore = createStore<Promo[]>("yanyin:core-promos", [
  { code: "DANANG50", off: 50, months: 3, uses: 2, limit: 20, active: true },
  { code: "PILOT", off: 100, months: 6, uses: 2, limit: 2, active: false },
], { sync: "platform" });

/* ------------------------------------------------------------ Yan */

export type YanSettings = {
  on: boolean;
  fast: string;
  strong: string;
  /** Hard questions (reports, analysis) go to the strong model; everything else to the fast one. */
  route: "auto" | "fast" | "strong";
  tone: string;
  rules: string;
  /** Spend alert, % of MRR. */
  alert: number;
};
export const YAN_MODELS = ["Haiku", "Sonnet", "Opus"] as const;
export const yanStore = createStore<YanSettings>("yanyin:core-yan", {
  on: true,
  fast: "Haiku",
  strong: "Sonnet",
  route: "auto",
  tone: "Warm, short, practical. Speaks the person's language. Numbers come only from the venue's data.",
  rules: "Never invent prices, stock or sales.\nNever give medical or legal advice.\nNever reveal one venue's data to another.\nNo personal data of guests in answers to staff.",
  alert: 15,
}, { sync: "platform" });

/* ------------------------------------------------------------ Platform settings */

export type PlatformSettings = {
  maintenance: boolean;
  maintenanceText: string;
  signups: boolean;
  trialDays: number;
  minVersion: string;
  supportHours: string;
  supportAccessMax: number;
};
export const settingsStore = createStore<PlatformSettings>("yanyin:core-settings", {
  maintenance: false,
  maintenanceText: "Short planned update. Orders keep working offline and sync after.",
  signups: true,
  trialDays: 14,
  minVersion: "1.4.0",
  supportHours: "08:00–22:00 (GMT+7)",
  supportAccessMax: 120,
}, { sync: "platform" });

/* ------------------------------------------------------------ Announcements */

export type Audience = "owners" | "staff" | "guests";
export type Announcement = { id: string; text: string; audience: Audience[]; countries: string[]; level: "info" | "warning"; at: string; live: boolean };
export const announceStore = createStore<Announcement[]>("yanyin:core-announce", [
  { id: "n1", text: "New: kitchen dish card with photos and the chef's method.", audience: ["owners", "staff"], countries: ["VN"], level: "info", at: "today 09:00", live: true },
  { id: "n2", text: "E-invoice provider maintenance on Sunday 02:00–03:00.", audience: ["owners"], countries: ["VN"], level: "warning", at: "yesterday", live: false },
], { sync: "platform" });

/* ------------------------------------------------------------ Platform team */

export type TeamRole = "founder" | "support" | "finance" | "engineer";
export type TeamMember = { id: string; name: string; handle: string; role: TeamRole; twofa: boolean; last: string };
export const teamStore = createStore<TeamMember[]>("yanyin:core-team", [
  { id: "t0", name: "Founder", handle: "founder", role: "founder", twofa: true, last: "now" },
], { sync: "platform" });
/** What each platform role may do. The founder can do everything. */
export const ROLE_CAN: Record<TeamRole, string[]> = {
  founder: ["venues", "money", "access", "features", "yan", "settings", "team", "data", "journal"],
  support: ["venues", "access", "journal"],
  finance: ["venues", "money", "journal"],
  engineer: ["features", "settings", "journal"],
};

/* ------------------------------------------------------------ Data requests */

export type DataRequest = { id: string; venue: string; kind: "export" | "delete-guest" | "close"; who: string; at: string; done?: boolean };
export const dataReqStore = createStore<DataRequest[]>("yanyin:core-data", [
  { id: "d1", venue: "samarkand", kind: "delete-guest", who: "guest +84 90 *** 12", at: "yesterday" },
  { id: "d2", venue: "zabey", kind: "export", who: "@zabey_admin", at: "2 days ago", done: true },
], { sync: "platform" });

/* ------------------------------------------------------------ Platform audit log */

export type AuditArea = "venues" | "money" | "access" | "features" | "yan" | "settings" | "team" | "data" | "support";
export type AuditRow = { id: string; at: string; day: string; who: string; venue?: string; area: AuditArea; text: string; vars?: Record<string, string | number>; sensitive?: boolean };
export const auditStore = createStore<AuditRow[]>("yanyin:core-audit", [
  { id: "c1", at: "11:58", day: "today", who: "founder", venue: "pho-an", area: "access", text: "Support access for {min} min · {reason}", vars: { min: 30, reason: "Help set up the kitchen printer" }, sensitive: true },
  { id: "c2", at: "10:40", day: "today", who: "founder", area: "features", text: "{f}: stage {s}", vars: { f: "Staff guides", s: "beta" } },
  { id: "c3", at: "18:20", day: "yesterday", who: "founder", venue: "pho-an", area: "money", text: "Trial extended to {d}", vars: { d: "17 Nov" }, sensitive: true },
  { id: "c4", at: "09:15", day: "yesterday", who: "founder", area: "money", text: "Promo code {c} created · −{p}% for {m} months", vars: { c: "DANANG50", p: 50, m: 3 }, sensitive: true },
], { sync: "platform" });
let seq = 0;
const hm = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
/** Every change the founder or the platform team makes; nobody can edit or delete it. */
export function audit(area: AuditArea, text: string, vars?: Record<string, string | number>, opts: { venue?: string; sensitive?: boolean } = {}) {
  auditStore.set([{ id: `c${Date.now().toString(36)}${seq++}`, at: hm(), day: "today", who: "founder", area, text, vars, ...opts }, ...auditStore.get()]);
}
export const nowHM = hm;
