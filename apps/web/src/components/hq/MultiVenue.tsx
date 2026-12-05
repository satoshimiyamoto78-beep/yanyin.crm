"use client";

import { ArrowRight, Building2 } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { ReportTable } from "@/components/system/ReportTable";
import { compactMoney } from "@/components/crew/CrewApp";
import { useTr } from "@/components/crew/prefs";
import { go } from "@/lib/surfaces";
import { LIVE } from "@/lib/live";
import { useAccess } from "@/lib/auth";
import { CUR, TAKINGS } from "@/lib/demo-money";
import { hqSales, salesIn, salesOn, sum } from "@/lib/live-sales";
import { cloudVenue } from "@/lib/venue-sync";

/*
 * Several venues (docs/07 §98): the owner sees all of them together and each
 * on its own row: takings today and this month, guests, the average bill,
 * food cost and labour as a share of takings, and how the month compares
 * with the last one. A venue opens its own console; access, menus and stock
 * stay per venue, the owner and the plan are shared.
 */

type V = {
  id: string;
  name: string;
  kind: string;
  href: string;
  today: number;
  month: number;
  last: number;
  guests: number;
  food: number;
  labour: number;
  open: boolean;
};
const DEMO_VENUES: V[] = [
  { id: "samarkand", name: "Samarkand", kind: "Uzbek restaurant", href: go("hq", "?as=owner"), today: 14_620_000, month: 322_500_000, last: 296_000_000, guests: 2_140, food: 31, labour: 24, open: true },
  { id: "zabey", name: "Zabey", kind: "Hookah lounge and pizza", href: go("hq", "?as=owner&venue=zabey"), today: 9_850_000, month: 211_300_000, last: 224_900_000, guests: 1_180, food: 27, labour: 21, open: true },
];

/** Live (ADR-035): the venues of this account, with the open one's real takings. */
function useLiveVenues(): V[] {
  const access = useAccess().access;
  hqSales.use(); // read again when new sales arrive
  const open = cloudVenue.use();
  // The open venue's figures from its paid orders (lib/live-sales.ts); the others open in their own console.
  const month = salesIn(0, CUR.passed);
  const today = sum(salesOn(0));
  const last = Math.round((TAKINGS[4] ?? 0) * (CUR.passed / CUR.prevTotal));
  return (access?.venues ?? []).map((v) => {
    const mine = v.locationId === open?.locationId;
    return {
      id: v.slug,
      name: v.name,
      kind: "",
      href: go("hq"),
      today: mine ? today : 0,
      month: mine ? sum(month) : 0,
      last: mine ? last : 0,
      guests: mine ? month.reduce((n, x) => n + (x.guests ?? 0), 0) : 0,
      food: 0,
      labour: 0,
      open: v.status === "open",
    };
  });
}

export function MultiVenue({ notify }: { notify: (t: string) => void }) {
  const tr = useTr();
  const live = useLiveVenues();
  const VENUES = LIVE ? live : DEMO_VENUES;
  const sum = (k: "today" | "month" | "last" | "guests") => VENUES.reduce((n, v) => n + v[k], 0);
  const month = sum("month");
  const delta = sum("last") ? Math.round(((month - sum("last")) / sum("last")) * 100) : 0;
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {(
          [
            [tr("Today, all venues"), compactMoney(sum("today"))],
            [tr("This month"), compactMoney(month)],
            [tr("vs last month"), `${delta >= 0 ? "+" : ""}${delta}%`],
            [tr("Guests this month"), sum("guests").toLocaleString("en-US")],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-[22px] bg-g-fill p-4">
            <p className="text-[12.5px] font-semibold text-g-muted">{k}</p>
            <p className="text-[24px] leading-tight font-bold tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <ReportTable
        rows={VENUES}
        rowKey={(v) => v.id}
        primary="month"
        mobileHide={["avg", "labour"]}
        cols={[
          { key: "name", label: tr("Venue"), value: (v) => v.name, render: (v) => <span className="font-semibold">{v.name}</span> },
          { key: "today", label: tr("Today"), value: (v) => v.today, render: (v) => compactMoney(v.today), align: "right", total: compactMoney(VENUES.reduce((n, v) => n + v.today, 0)) },
          { key: "month", label: tr("Month"), value: (v) => v.month, render: (v) => compactMoney(v.month), align: "right", total: compactMoney(VENUES.reduce((n, v) => n + v.month, 0)) },
          {
            key: "delta",
            label: tr("vs last"),
            value: (v) => (v.last ? v.month / v.last : 0),
            render: (v) => {
              const d = v.last ? Math.round(((v.month - v.last) / v.last) * 100) : 0;
              return <span className={d >= 0 ? "text-g-green" : "text-[#e5484d]"}>{`${d >= 0 ? "+" : ""}${d}%`}</span>;
            },
            align: "right",
          },
          { key: "avg", label: tr("Avg bill"), value: (v) => (v.guests ? v.month / v.guests : 0), render: (v) => compactMoney(v.guests ? Math.round(v.month / v.guests / 1000) * 1000 : 0), align: "right" },
          { key: "food", label: tr("Food cost"), value: (v) => v.food, render: (v) => `${v.food}%`, align: "right" },
          { key: "labour", label: tr("Labour"), value: (v) => v.labour, render: (v) => `${v.labour}%`, align: "right" },
        ]}
      />
      <div className="grid gap-2 md:grid-cols-2">
        {VENUES.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => (haptic("light"), v.id === "samarkand" ? notify(tr("You are in {name}", { name: v.name })) : notify(tr("{name}: its own console opens with its menu, team and stock", { name: v.name })))}
            className="press flex items-center gap-3 rounded-[22px] bg-g-fill p-4 text-left"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-g-card text-g-blue">
              <Building2 size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-bold">{v.name}</span>
              <span className="block truncate text-[12.5px] text-g-muted">
                {tr(v.kind)} · {tr(v.open ? "open now" : "closed")}
              </span>
            </span>
            <span className="flex items-center gap-1 text-[13.5px] font-semibold text-g-blue">
              {tr("Open the console")} <ArrowRight size={15} />
            </span>
          </button>
        ))}
      </div>
      <p className="px-1 text-[12.5px] text-g-muted">
        {tr("Each venue keeps its own menu, team, stock and settings. A person can work in several; the owner and the plan are shared.")}
      </p>
    </div>
  );
}
