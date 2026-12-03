"use client";

import { ArrowRight, Building2 } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { ReportTable } from "@/components/system/ReportTable";
import { compactMoney } from "@/components/crew/CrewApp";
import { useTr } from "@/components/crew/prefs";
import { go } from "@/lib/surfaces";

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
const VENUES: V[] = [
  { id: "samarkand", name: "Samarkand", kind: "Uzbek restaurant", href: go("hq", "?as=owner"), today: 14_620_000, month: 322_500_000, last: 296_000_000, guests: 2_140, food: 31, labour: 24, open: true },
  { id: "zabey", name: "Zabey", kind: "Hookah lounge and pizza", href: go("hq", "?as=owner&venue=zabey"), today: 9_850_000, month: 211_300_000, last: 224_900_000, guests: 1_180, food: 27, labour: 21, open: true },
];

export function MultiVenue({ notify }: { notify: (t: string) => void }) {
  const tr = useTr();
  const sum = (k: "today" | "month" | "last" | "guests") => VENUES.reduce((n, v) => n + v[k], 0);
  const month = sum("month");
  const delta = Math.round(((month - sum("last")) / sum("last")) * 100);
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
            value: (v) => v.month / v.last,
            render: (v) => {
              const d = Math.round(((v.month - v.last) / v.last) * 100);
              return <span className={d >= 0 ? "text-g-green" : "text-[#e5484d]"}>{`${d >= 0 ? "+" : ""}${d}%`}</span>;
            },
            align: "right",
          },
          { key: "avg", label: tr("Avg bill"), value: (v) => v.month / v.guests, render: (v) => compactMoney(Math.round(v.month / v.guests / 1000) * 1000), align: "right" },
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
