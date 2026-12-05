import { createStore } from "./store";

/*
 * Venue configuration beyond the basics (docs/11 · Settings, docs/07 §94):
 * printers and what each prints, taxes, service charge, tips and rounding,
 * discounts and promotions with who may give them, opening hours and
 * holidays, regional and fiscal details, and the action journal. Demo rows in
 * the browser; the backend keeps them per venue and every change is an event.
 */

export type PrintJob =
  | "bills"
  | "receipts"
  | "hot"
  | "cold"
  | "bar"
  | "runner"
  | "zreport";
export type PrinterDef = {
  id: string;
  name: string;
  conn: "lan" | "usb" | "bt";
  address: string;
  width: 58 | 80;
  copies: number;
  jobs: PrintJob[];
  status: "online" | "paper" | "offline";
  /** The venue's bridge (a tablet or PC) that talks to USB and Bluetooth printers. */
  bridge?: string;
  /** How the slip reaches the printer (lib/print); unset means picked from `conn`. */
  driver?: "epos" | "webusb" | "rawbt" | "browser";
};
export const PRINT_JOBS: { id: PrintJob; label: string; hint: string }[] = [
  {
    id: "bills",
    label: "Bills (pre-check)",
    hint: "When the guest asks for the bill",
  },
  {
    id: "receipts",
    label: "Receipts",
    hint: "After payment, with the e-invoice code",
  },
  {
    id: "hot",
    label: "Hot kitchen tickets",
    hint: "If the screen is off or as a backup",
  },
  { id: "cold", label: "Cold kitchen tickets", hint: "Salads and starters" },
  { id: "bar", label: "Bar tickets", hint: "Drinks and hookah" },
  { id: "runner", label: "Runner slips", hint: "What goes to which table" },
  {
    id: "zreport",
    label: "Shift report (Z)",
    hint: "When the shift is closed",
  },
];
export const printersStore = createStore<PrinterDef[]>("yanyin:printers", [
  {
    id: "p1",
    name: "Hall printer",
    conn: "lan",
    address: "192.168.1.40",
    width: 80,
    copies: 1,
    jobs: ["bills", "receipts", "zreport"],
    status: "online",
  },
  {
    id: "p2",
    name: "Kitchen printer",
    conn: "lan",
    address: "192.168.1.41",
    width: 80,
    copies: 1,
    jobs: ["hot", "cold", "runner"],
    status: "online",
  },
  {
    id: "p3",
    name: "Bar printer",
    conn: "bt",
    address: "XP-58 · 3C:7A",
    width: 58,
    copies: 1,
    jobs: ["bar"],
    status: "paper",
    bridge: "Bar tablet",
  },
], { sync: "venue" });

export type MoneyRules = {
  vat: number;
  vatIncluded: boolean;
  service: number;
  serviceWhen: "all" | "dinein" | "groups";
  serviceGroup: number;
  tips: number[];
  tipsAsk: boolean;
  tipsTo: "person" | "pool";
  rounding: "none" | "500" | "1000" | "5000";
};
export const moneyRulesStore = createStore<MoneyRules>("yanyin:money-rules", {
  vat: 8,
  vatIncluded: true,
  service: 5,
  serviceWhen: "dinein",
  serviceGroup: 6,
  tips: [5, 10, 15],
  tipsAsk: true,
  tipsTo: "person",
  rounding: "1000",
}, { sync: "venue" });

export type Discount = {
  id: string;
  name: string;
  kind: "percent" | "amount" | "free";
  value: number;
  /** Role ids that may give it; others ask a manager to confirm. */
  roles: string[];
  reason: boolean;
  on: boolean;
};
export const discountsStore = createStore<Discount[]>("yanyin:discounts", [
  {
    id: "d1",
    name: "Staff meal",
    kind: "percent",
    value: 50,
    roles: ["admin", "senior"],
    reason: false,
    on: true,
  },
  {
    id: "d2",
    name: "Regular guest",
    kind: "percent",
    value: 10,
    roles: ["admin", "senior", "waiter"],
    reason: false,
    on: true,
  },
  {
    id: "d3",
    name: "Compliment from the chef",
    kind: "free",
    value: 0,
    roles: ["admin"],
    reason: true,
    on: true,
  },
  {
    id: "d4",
    name: "Long wait",
    kind: "amount",
    value: 50_000,
    roles: ["admin", "senior"],
    reason: true,
    on: true,
  },
], { sync: "venue" });
export type Promo = {
  id: string;
  name: string;
  text: string;
  days: number[];
  from: string;
  to: string;
  on: boolean;
};
export const promosStore = createStore<Promo[]>("yanyin:promos", [
  {
    id: "pr1",
    name: "Happy hour",
    text: "−20% on lemonades and beer",
    days: [0, 1, 2, 3, 4],
    from: "15:00",
    to: "17:00",
    on: true,
  },
  {
    id: "pr2",
    name: "Business lunch",
    text: "Soup + main + drink for 149k",
    days: [0, 1, 2, 3, 4],
    from: "11:00",
    to: "15:00",
    on: true,
  },
  {
    id: "pr3",
    name: "Hookah night",
    text: "Second hookah −30% after 22:00",
    days: [4, 5],
    from: "22:00",
    to: "23:00",
    on: false,
  },
], { sync: "venue" });

export type Hours = {
  week: { open: boolean; from: string; to: string }[];
  kitchenStops: number;
  holidays: {
    id: string;
    date: string;
    label: string;
    closed: boolean;
    from?: string;
    to?: string;
  }[];
};
export const hoursStore = createStore<Hours>("yanyin:hours", {
  week: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    open: true,
    from: "10:00",
    to: d >= 4 ? "00:00" : "23:00",
  })),
  kitchenStops: 30,
  holidays: [
    {
      id: "h1",
      date: "24 Dec",
      label: "Christmas Eve",
      closed: false,
      from: "10:00",
      to: "01:00",
    },
    {
      id: "h2",
      date: "31 Dec",
      label: "New Year's Eve",
      closed: false,
      from: "12:00",
      to: "02:00",
    },
    { id: "h3", date: "29 Jan", label: "Tết (Lunar New Year)", closed: true },
    { id: "h4", date: "30 Jan", label: "Tết, day 2", closed: true },
  ],
}, { sync: "venue", live: { week: [0, 1, 2, 3, 4, 5, 6].map(() => ({ open: true, from: "10:00", to: "23:00" })), kitchenStops: 30, holidays: [] } });

export type Regional = {
  legal: string;
  currency: string;
  timezone: string;
  staffLang: string;
  receiptFooter: string;
  invoiceSeries: string;
};
export const regionalStore = createStore<Regional>("yanyin:regional", {
  legal: "Samarkand Restaurant Co., Ltd",
  currency: "VND",
  timezone: "Asia/Ho_Chi_Minh",
  staffLang: "auto",
  receiptFooter: "Thank you! Wi-Fi: Samarkand_Guest",
  invoiceSeries: "1C26TSK",
}, { sync: "venue", live: { legal: "", currency: "VND", timezone: "Asia/Ho_Chi_Minh", staffLang: "auto", receiptFooter: "", invoiceSeries: "" } });

/* ------------------------------------------------------------ Journal */

export type JournalArea =
  | "menu"
  | "money"
  | "team"
  | "orders"
  | "stock"
  | "settings"
  | "shift"
  | "kitchen"
  | "checklist";
export type JournalRow = {
  id: string;
  at: string;
  day: "today" | "yesterday" | string;
  who: string;
  area: JournalArea;
  text: string;
  /** Money or access changes are marked so the owner sees them first. */
  sensitive?: boolean;
  /** Values for the placeholders in text ({dish}, {item}…), so the line translates. */
  vars?: Record<string, string | number>;
};
export const journalStore = createStore<JournalRow[]>("yanyin:journal", [
  {
    id: "j1",
    at: "12:44",
    day: "today",
    who: "staff-huong",
    area: "orders",
    text: "Discount 10% «Regular guest» on bill #1042",
    sensitive: true,
  },
  {
    id: "j2",
    at: "12:31",
    day: "today",
    who: "staff-linh",
    area: "orders",
    text: "Cancelled Lagman ×1 on table 6 · reason: guest changed mind",
  },
  {
    id: "j3",
    at: "11:58",
    day: "today",
    who: "staff-dima",
    area: "menu",
    text: "Stop-list: Lamb shashlik ran out",
  },
  {
    id: "j3a",
    at: "11:06",
    day: "today",
    who: "staff-linh",
    area: "checklist",
    text: "Confirmed: {item}",
    vars: { item: "Fill the station: water, ice, lemons" },
  },
  {
    id: "j3b",
    at: "10:48",
    day: "today",
    who: "staff-lan",
    area: "checklist",
    text: "Confirmed: {item} · {value}",
    vars: { item: "Drinks fridge temperature", value: "4 °C" },
  },
  {
    id: "j3c",
    at: "10:31",
    day: "today",
    who: "staff-dima",
    area: "kitchen",
    text: "Cooking method updated: {dish}",
    vars: { dish: "Samarkand plov" },
  },
  {
    id: "j4",
    at: "10:02",
    day: "today",
    who: "staff-huong",
    area: "shift",
    text: "Opened the shift · cash 2,000,000 ₫",
  },
  {
    id: "j5",
    at: "09:40",
    day: "today",
    who: "owner",
    area: "menu",
    text: "Price of Samarkand plov 145k → 155k",
    sensitive: true,
  },
  {
    id: "j6",
    at: "23:12",
    day: "yesterday",
    who: "staff-huong",
    area: "shift",
    text: "Closed the shift · cash counted, −20,000 ₫",
    sensitive: true,
  },
  {
    id: "j6a",
    at: "21:40",
    day: "yesterday",
    who: "staff-dima",
    area: "kitchen",
    text: "Cannot make {dish} · {reason}",
    vars: { dish: "Lagman soup", reason: "Equipment broke" },
  },
  {
    id: "j6b",
    at: "19:15",
    day: "yesterday",
    who: "staff-thao",
    area: "kitchen",
    text: "Back on the menu: {dish}",
    vars: { dish: "Mango lemonade" },
  },
  {
    id: "j7",
    at: "18:05",
    day: "yesterday",
    who: "owner",
    area: "team",
    text: "Gave Linh the right «Give a discount»",
    sensitive: true,
  },
  {
    id: "j8",
    at: "16:20",
    day: "yesterday",
    who: "staff-huong",
    area: "stock",
    text: "Write-off: milk 2 l · expired",
  },
  {
    id: "j9",
    at: "11:10",
    day: "yesterday",
    who: "owner",
    area: "settings",
    text: "Service charge 0% → 5% for dine-in",
  },
  {
    id: "j10",
    at: "09:30",
    day: "yesterday",
    who: "staff-huong",
    area: "money",
    text: "Paid supplier Hải Sản Đà Nẵng · 3,450,000 ₫",
    sensitive: true,
  },
], { sync: "venue" });
let seq = 0;
/** Every change goes here: who, when, where, what. */
export function logAction(
  area: JournalArea,
  text: string,
  sensitive = false,
  who = "owner",
  vars?: Record<string, string | number>,
) {
  const now = new Date();
  journalStore.set([
    {
      id: `jl${now.getTime().toString(36)}${seq++}`,
      at: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
      day: "today",
      who,
      area,
      text,
      sensitive,
      vars,
    },
    ...journalStore.get(),
  ]);
}

/** The service rate the owner set in HQ (Samarkand in the demo); other venues keep their menu's rate. */
export function useServiceRate(venue: string, fallback: number) {
  const r = moneyRulesStore.use();
  return venue === "Samarkand" ? r.service / 100 : fallback;
}

/** Service rate right now (non-reactive read for sums computed outside React state). */
export const serviceRate = () => moneyRulesStore.get().service / 100;
/** A dishes subtotal with the venue's service charge. */
export const plusService = (n: number) => Math.round(n * (1 + serviceRate()));

/**
 * One bill, one formula, everywhere (waiter, guest, HQ): dishes not cancelled
 * and not yet paid, minus the discount, plus service, plus VAT when prices are
 * without it, rounded the venue's way.
 */
export function billOf(
  lines: { price: number; qty: number; cancelled?: unknown; paid?: boolean }[],
  discount?: { kind: "percent" | "amount" | "free"; value: number },
) {
  const r = moneyRulesStore.get();
  const subtotal = lines.reduce(
    (s, l) => s + (l.cancelled || l.paid ? 0 : l.price * l.qty),
    0,
  );
  const off = !discount
    ? 0
    : discount.kind === "percent"
      ? Math.round((subtotal * discount.value) / 100)
      : Math.min(discount.value, subtotal);
  const after = subtotal - off;
  const service = Math.round((after * r.service) / 100);
  const vat = r.vatIncluded
    ? Math.round(after - after / (1 + r.vat / 100))
    : Math.round((after * r.vat) / 100);
  const raw = after + service + (r.vatIncluded ? 0 : vat);
  const step = r.rounding === "none" ? 1 : Number(r.rounding);
  const total = Math.round(raw / step) * step;
  return {
    subtotal,
    discount: off,
    service,
    vat,
    vatIncluded: r.vatIncluded,
    rate: r.service,
    total,
    rounding: total - raw,
  };
}
