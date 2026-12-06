"use client";

import { compactMoney as compactCur, money as moneyCur, sym, useCurrency } from "@/lib/currency";
import { CurrencyPicker } from "./CurrencyPicker";

import {
  AlertTriangle,
  Bluetooth,
  Cable,
  CalendarDays,
  ChefHat,
  ListChecks,
  Coins,
  FileText,
  Gift,
  HandCoins,
  Network,
  Plus,
  Printer,
  Receipt,
  ShieldCheck,
  Sparkles,
  Store,
  Tag,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { haptic } from "@/lib/haptics";
import {
  discountsStore,
  hoursStore,
  journalStore,
  logAction,
  moneyRulesStore,
  PRINT_JOBS,
  printersStore,
  promosStore,
  regionalStore,
  type Discount,
  type JournalArea,
  type PrinterDef,
  type Promo,
} from "@/lib/demo-settings";
import { driverOf, pairUsb, printOn, testPage, webUsbSupported, type Driver } from "@/lib/print";
import { rolesStore } from "@/lib/demo-hr";
import { TEAM } from "@/lib/demo-team";
import { Sheet } from "@/components/guest/ui";
import {
  Choice,
  Field,
  Group,
  Row,
  Switch,
  TextField,
} from "@/components/system/Kit";
import { PersonPic } from "@/components/system/PersonPic";
import { compactMoney } from "@/components/crew/CrewApp";
import { useTr } from "@/components/crew/prefs";

/*
 * The rest of the venue settings (docs/07 §94), each a page in the same
 * pattern as the basic ones: grouped rows, switches on the right, one Done.
 * Every change is written to the action journal.
 */

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** A settings page: big title, sections, one Done at the bottom. */
export function Page({
  label,
  onClose,
  onDone,
  children,
  done,
}: {
  label: string;
  onClose: () => void;
  onDone: () => void;
  children: ReactNode;
  done?: string;
}) {
  const tr = useTr();
  return (
    <Sheet
      open
      wide
      onClose={onClose}
      label={label}
      footer={
        <button
          type="button"
          onClick={() => {
            haptic("success");
            onDone();
            onClose();
          }}
          className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
        >
          {done ?? tr("Done")}
        </button>
      }
    >
      <div className="grid gap-5 px-5 pt-2 pb-10">
        <h2 className="text-[28px] leading-tight font-bold tracking-[-0.025em]">
          {label}
        </h2>
        {children}
      </div>
    </Sheet>
  );
}

/** A round time chip: the native picker opens over it. */
export function TimeChip({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <span className="relative inline-flex h-9 min-w-[72px] items-center justify-center rounded-full bg-g-card px-3 text-[14px] font-semibold tabular-nums">
      {value}
      <input
        type="time"
        aria-label={label}
        value={value === "00:00" ? "00:00" : value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </span>
  );
}

/** A number with a unit in a round field. */
function NumField({
  value,
  onChange,
  unit,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  unit: string;
  label: string;
}) {
  return (
    <span className="flex h-9 items-center gap-1 rounded-full bg-g-card px-3">
      <input
        inputMode="numeric"
        aria-label={label}
        value={value ? value.toLocaleString("en-US") : "0"}
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "")))}
        className="w-16 bg-transparent text-right text-[14px] font-semibold outline-none tabular-nums"
      />
      <span className="text-[13px] text-g-muted">{unit}</span>
    </span>
  );
}

function Seg<T extends string | number>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <div className="flex rounded-full bg-g-fill p-1">
      {options.map((o) => (
        <button
          key={String(o.id)}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => (haptic("tick"), onChange(o.id))}
          className={`h-10 min-w-0 flex-1 truncate rounded-full px-2 text-[13.5px] font-semibold transition-colors ${value === o.id ? "bg-white text-g-ink shadow-[0_1px_3px_rgba(11,11,15,0.12)] [[data-scheme=dark]_&]:bg-g-card" : "text-g-muted"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const sub = "mb-2 px-1 text-[14px] font-semibold text-g-ink-2";

/* ------------------------------------------------------------ Printers */

const CONN: Record<
  PrinterDef["conn"],
  { label: string; icon: typeof Network }
> = {
  lan: { label: "Network", icon: Network },
  usb: { label: "USB", icon: Cable },
  bt: { label: "Bluetooth", icon: Bluetooth },
};

const DRIVER: Record<"auto" | Driver, { label: string; hint: string }> = {
  auto: { label: "Auto", hint: "" },
  epos: { label: "Epson", hint: "Epson TM-m30III or TM-T82 on the network: the browser prints straight to it. Open the printer address once on this tablet and trust its certificate." },
  webusb: { label: "USB", hint: "A printer plugged into this tablet or Mac by cable. Works in Chrome and Edge; not on Windows." },
  rawbt: { label: "RawBT", hint: "Xprinter, Sunmi and Bluetooth printers through the free RawBT app on an Android tablet." },
  browser: { label: "Dialog", hint: "The system print dialog. Works with any printer the device knows." },
};

export function PrintersPage({
  onClose,
  notify,
}: {
  onClose: () => void;
  notify: (t: string) => void;
}) {
  const tr = useTr();
  const list = printersStore.use();
  const [edit, setEdit] = useState<PrinterDef | null>(null);
  // Every job should land somewhere; a job with no printer is shown as a warning.
  const orphan = PRINT_JOBS.filter(
    (j) => !list.some((p) => p.jobs.includes(j.id) && p.status !== "offline"),
  );
  return (
    <Page label={tr("Printers")} onClose={onClose} onDone={() => {}}>
      {orphan.length > 0 && (
        <p className="chip-orange flex items-start gap-2 rounded-[22px] px-4 py-3 text-[13.5px] font-semibold">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          {tr("Nothing prints: {list}", {
            list: orphan.map((j) => tr(j.label)).join(", "),
          })}
        </p>
      )}
      <Group>
        {list.map((p) => {
          const C = CONN[p.conn];
          return (
            <Row
              key={p.id}
              icon={C.icon}
              title={tr(p.name)}
              sub={`${p.jobs.map((j) => tr(PRINT_JOBS.find((x) => x.id === j)!.label)).join(", ")} · ${p.width} ${tr("mm")}`}
              onClick={() => (haptic("light"), setEdit(p))}
              right={
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${p.status === "online" ? "chip-green" : p.status === "paper" ? "chip-orange" : "chip-red"}`}
                >
                  {tr(
                    p.status === "online"
                      ? "online"
                      : p.status === "paper"
                        ? "no paper"
                        : "offline",
                  )}
                </span>
              }
            />
          );
        })}
      </Group>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => (
            haptic("light"),
            setEdit({
              id: `p${list.length + 1}`,
              name: "New printer",
              conn: "lan",
              address: "",
              width: 80,
              copies: 1,
              jobs: [],
              status: "online",
            })
          )}
          className="press flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold"
        >
          <Plus size={17} className="text-g-blue" /> {tr("Add a printer")}
        </button>
        <button
          type="button"
          onClick={() => {
            haptic("success");
            void Promise.all(list.filter((x) => x.status !== "offline").map((x) => printOn(x, testPage(x)))).then((rs) => {
              const bad = rs.filter((r) => !r.ok).length;
              notify(bad ? tr("{n} printers did not answer", { n: bad }) : tr("Test page sent to every printer"));
            });
          }}
          className="press flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold"
        >
          <Printer size={17} className="text-g-blue" /> {tr("Test all")}
        </button>
      </div>
      <p className="px-1 text-[12.5px] text-g-muted">
        {tr(
          "Network printers are found on the venue Wi-Fi. USB and Bluetooth printers connect through a station tablet, which passes the print on.",
        )}
      </p>
      {edit && (
        <PrinterSheet
          p={edit}
          onClose={() => setEdit(null)}
          onTest={(d) =>
            void printOn(d, testPage(d)).then((r) =>
              notify(
                r.ok
                  ? tr("Test page sent to {name}", { name: tr(d.name) })
                  : tr("{name} did not print: {why}", { name: tr(d.name), why: r.error }),
              ),
            )
          }
          onRemove={
            list.some((x) => x.id === edit.id)
              ? () => {
                  printersStore.set(list.filter((x) => x.id !== edit.id));
                  logAction("settings", `Removed printer «${edit.name}»`);
                  setEdit(null);
                }
              : undefined
          }
          onSave={(p) => {
            printersStore.set(
              list.some((x) => x.id === p.id)
                ? list.map((x) => (x.id === p.id ? p : x))
                : [...list, p],
            );
            logAction("settings", `Printer «${p.name}»: ${p.jobs.join(", ")}`);
            notify(tr("Saved"));
            setEdit(null);
          }}
        />
      )}
    </Page>
  );
}

function PrinterSheet({
  p,
  onClose,
  onSave,
  onTest,
  onRemove,
}: {
  p: PrinterDef;
  onClose: () => void;
  onSave: (p: PrinterDef) => void;
  onTest: (d: PrinterDef) => void;
  onRemove?: () => void;
}) {
  const tr = useTr();
  const [d, setD] = useState(p);
  const drv = d.driver ?? "auto";
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr(p.name)}
      footer={
        <button
          type="button"
          disabled={!d.name.trim()}
          onClick={() => (haptic("success"), onSave(d))}
          className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
        >
          {tr("Save")}
        </button>
      }
    >
      <div className="grid gap-5 px-5 pt-1 pb-10">
        <Field label={tr("Name")}>
          <TextField
            value={tr(d.name)}
            onChange={(v) => setD({ ...d, name: v })}
          />
        </Field>
        <div>
          <p className={sub}>{tr("Connection")}</p>
          <Seg
            value={d.conn}
            onChange={(conn) => setD({ ...d, conn })}
            options={(["lan", "usb", "bt"] as const).map((c) => ({
              id: c,
              label: tr(CONN[c].label),
            }))}
          />
        </div>
        <Field
          label={d.conn === "lan" ? tr("IP address") : tr("Device")}
          hint={
            d.conn === "lan"
              ? tr(
                  "Found on the Wi-Fi; type it only if search does not see it.",
                )
              : tr("Through a station tablet: it must stay on.")
          }
        >
          <TextField
            value={d.address}
            onChange={(v) => setD({ ...d, address: v })}
            placeholder={d.conn === "lan" ? "192.168.1.40" : "XP-58"}
          />
        </Field>
        <div>
          <p className={sub}>{tr("How it prints")}</p>
          <Seg
            value={drv}
            onChange={(v) => setD({ ...d, driver: v === "auto" ? undefined : v })}
            options={(["auto", "epos", "webusb", "rawbt", "browser"] as const).map((id) => ({
              id,
              label: tr(DRIVER[id].label),
            }))}
          />
          <p className="mt-2 px-1 text-[12.5px] text-g-muted">{tr(DRIVER[drv === "auto" ? driverOf(d) : drv].hint)}</p>
          {(drv === "webusb" || (drv === "auto" && d.conn === "usb")) && webUsbSupported() && (
            <button
              type="button"
              onClick={() =>
                void pairUsb().then((name) => name && setD((x) => ({ ...x, address: name })))
              }
              className="press mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-g-fill text-[14px] font-semibold"
            >
              <Cable size={15} className="text-g-blue" /> {tr("Pair the USB printer")}
            </button>
          )}
        </div>
        <div>
          <p className={sub}>{tr("What it prints")}</p>
          <Group>
            {PRINT_JOBS.map((j) => (
              <Row
                key={j.id}
                title={tr(j.label)}
                sub={tr(j.hint)}
                right={
                  <Switch
                    on={d.jobs.includes(j.id)}
                    onChange={(v) =>
                      setD({
                        ...d,
                        jobs: v
                          ? [...d.jobs, j.id]
                          : d.jobs.filter((x) => x !== j.id),
                      })
                    }
                    label={tr(j.label)}
                  />
                }
              />
            ))}
          </Group>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className={sub}>{tr("Paper")}</p>
            <Seg
              value={d.width}
              onChange={(width) => setD({ ...d, width })}
              options={[
                { id: 58 as const, label: "58 mm" },
                { id: 80 as const, label: "80 mm" },
              ]}
            />
          </div>
          <div>
            <p className={sub}>{tr("Copies")}</p>
            <Seg
              value={d.copies}
              onChange={(copies) => setD({ ...d, copies })}
              options={[1, 2, 3].map((n) => ({ id: n, label: String(n) }))}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => (haptic("success"), onTest(d))}
            className="press flex h-11 items-center justify-center gap-1.5 rounded-full bg-g-fill text-[14px] font-semibold"
          >
            <Printer size={15} className="text-g-blue" /> {tr("Test page")}
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="press flex h-11 items-center justify-center gap-1.5 rounded-full bg-g-fill text-[14px] font-semibold text-[#e5484d]"
            >
              <Trash2 size={15} /> {tr("Remove")}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------ Taxes, service, tips */

export function MoneyRulesPage({
  onClose,
  notify,
}: {
  onClose: () => void;
  notify: (t: string) => void;
}) {
  const tr = useTr();
  const r = moneyRulesStore.use();
  const put = (p: Partial<typeof r>) => moneyRulesStore.set({ ...r, ...p });
  // A worked example so the owner sees what the guest pays.
  const food = 500_000;
  const net = r.vatIncluded ? food / (1 + r.vat / 100) : food;
  const vat = r.vatIncluded ? food - net : (food * r.vat) / 100;
  const service = (food * r.service) / 100;
  const raw = (r.vatIncluded ? food : food + vat) + service;
  const step = r.rounding === "none" ? 1 : Number(r.rounding);
  const total = Math.round(raw / step) * step;
  return (
    <Page
      label={tr("Taxes, service and tips")}
      onClose={onClose}
      onDone={() => (
        logAction(
          "settings",
          `VAT ${r.vat}% ${r.vatIncluded ? "in prices" : "on top"} · service ${r.service}% · rounding ${r.rounding}`,
          true,
        ),
        notify(tr("Saved"))
      )}
    >
      <div>
        <p className={sub}>{tr("VAT")}</p>
        <Seg
          value={r.vat}
          onChange={(vat) => put({ vat })}
          options={[0, 8, 10].map((n) => ({ id: n, label: `${n}%` }))}
        />
        <p className="mt-1.5 mb-2 px-1 text-[12.5px] text-g-muted">
          {tr("8% for restaurants until the end of 2026, then 10%")}
        </p>
        <Group>
          <Row
            icon={Receipt}
            title={tr("Prices in the menu include VAT")}
            sub={tr(
              r.vatIncluded
                ? "The guest pays the menu price"
                : "VAT is added to the bill",
            )}
            right={
              <Switch
                on={r.vatIncluded}
                onChange={(vatIncluded) => put({ vatIncluded })}
                label={tr("Prices in the menu include VAT")}
              />
            }
          />
        </Group>
      </div>
      <div>
        <p className={sub}>{tr("Service charge")}</p>
        <Seg
          value={r.service}
          onChange={(service) => put({ service })}
          options={[0, 5, 7, 10].map((n) => ({ id: n, label: `${n}%` }))}
        />
        {r.service > 0 && (
          <div className="mt-2">
            <Seg
              value={r.serviceWhen}
              onChange={(serviceWhen) => put({ serviceWhen })}
              options={[
                { id: "all" as const, label: tr("Every bill") },
                { id: "dinein" as const, label: tr("In the hall") },
                { id: "groups" as const, label: tr("Big groups") },
              ]}
            />
            {r.serviceWhen === "groups" && (
              <p className="mt-2 flex items-center justify-between gap-2 rounded-full bg-g-fill py-1.5 pr-1.5 pl-4 text-[14px] font-semibold">
                {tr("From guests at the table")}
                <NumField
                  value={r.serviceGroup}
                  onChange={(serviceGroup) => put({ serviceGroup })}
                  unit=""
                  label={tr("From guests at the table")}
                />
              </p>
            )}
          </div>
        )}
      </div>
      <div>
        <p className={sub}>{tr("Tips")}</p>
        <Group>
          <Row
            icon={HandCoins}
            title={tr("Offer tips when paying")}
            sub={r.tips.map((t) => `${t}%`).join(" · ")}
            right={
              <Switch
                on={r.tipsAsk}
                onChange={(tipsAsk) => put({ tipsAsk })}
                label={tr("Offer tips when paying")}
              />
            }
          />
        </Group>
        {r.tipsAsk && (
          <div className="mt-2 grid gap-2">
            <Choice
              multi
              value={r.tips.map(String)}
              onChange={(v) =>
                v.length &&
                put({
                  tips: v
                    .map(Number)
                    .sort((a, b) => a - b)
                    .slice(0, 3),
                })
              }
              options={["3", "5", "8", "10", "15", "20"].map((p) => ({
                id: p,
                label: `${p}%`,
              }))}
            />
            <Seg
              value={r.tipsTo}
              onChange={(tipsTo) => put({ tipsTo })}
              options={[
                { id: "person" as const, label: tr("To the waiter") },
                { id: "pool" as const, label: tr("Shared by the shift") },
              ]}
            />
          </div>
        )}
      </div>
      <div>
        <p className={sub}>{tr("Round the bill")}</p>
        <Seg
          value={r.rounding}
          onChange={(rounding) => put({ rounding })}
          options={[
            { id: "none" as const, label: tr("No") },
            { id: "500" as const, label: "500" },
            { id: "1000" as const, label: "1 000" },
            { id: "5000" as const, label: "5 000" },
          ]}
        />
      </div>
      <div className="rounded-[24px] bg-g-fill p-4">
        <p className="text-[13px] font-semibold text-g-blue">
          {tr("A bill of 500k in the menu")}
        </p>
        {[
          [tr("Food and drinks"), food],
          [
            r.vatIncluded
              ? tr("of which VAT {n}%", { n: r.vat })
              : tr("VAT {n}%", { n: r.vat }),
            vat,
          ],
          [tr("Service {n}%", { n: r.service }), service],
        ].map(([k, v]) => (
          <p
            key={k as string}
            className="mt-1 flex justify-between text-[14px]"
          >
            <span className="text-g-muted">{k}</span>
            <span className="font-semibold tabular-nums">
              {moneyCur(v as number)}
            </span>
          </p>
        ))}
        <p className="mt-2 flex justify-between border-t border-g-line pt-2 text-[17px] font-bold">
          <span>{tr("The guest pays")}</span>
          <span className="tabular-nums">
            {moneyCur(total)}
          </span>
        </p>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ Discounts and promotions */

export function DiscountsPage({
  onClose,
  notify,
}: {
  onClose: () => void;
  notify: (t: string) => void;
}) {
  const tr = useTr();
  const list = discountsStore.use();
  const promos = promosStore.use();
  const roles = rolesStore.use();
  const [edit, setEdit] = useState<Discount | null>(null);
  const [promo, setPromo] = useState<Promo | null>(null);
  const label = (d: Discount) =>
    d.kind === "percent"
      ? `−${d.value}%`
      : d.kind === "amount"
        ? `−${compactMoney(d.value)}`
        : tr("free");
  return (
    <Page
      label={tr("Discounts and promotions")}
      onClose={onClose}
      onDone={() => {}}
    >
      <p className="px-1 text-[13px] text-g-muted">
        {tr(
          "Waiters pick a discount from this list, never a free number. A role that may not give it asks a manager to confirm on their phone.",
        )}
      </p>
      <Group title={tr("Discounts")}>
        {list.map((d) => (
          <Row
            key={d.id}
            icon={d.kind === "free" ? Gift : Tag}
            title={`${tr(d.name)} · ${label(d)}`}
            sub={`${d.roles.map((r) => tr(roles.find((x) => x.id === r)?.name ?? r)).join(", ")}${d.reason ? ` · ${tr("with a reason")}` : ""}`}
            onClick={() => (haptic("light"), setEdit(d))}
            right={
              <Switch
                on={d.on}
                onChange={(on) =>
                  discountsStore.set(
                    list.map((x) => (x.id === d.id ? { ...x, on } : x)),
                  )
                }
                label={tr(d.name)}
              />
            }
          />
        ))}
      </Group>
      <button
        type="button"
        onClick={() => (
          haptic("light"),
          setEdit({
            id: `d${list.length + 1}`,
            name: "",
            kind: "percent",
            value: 10,
            roles: ["admin"],
            reason: false,
            on: true,
          })
        )}
        className="press -mt-2 flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold"
      >
        <Plus size={17} className="text-g-blue" /> {tr("New discount")}
      </button>
      <Group title={tr("Promotions by time")}>
        {promos.map((p) => (
          <Row
            key={p.id}
            icon={Sparkles}
            title={tr(p.name)}
            sub={`${tr(p.text)} · ${p.days.map((d) => tr(DAYS[d]!)).join(" ")} ${p.from}–${p.to}`}
            onClick={() => (haptic("light"), setPromo(p))}
            right={
              <Switch
                on={p.on}
                onChange={(on) =>
                  promosStore.set(
                    promos.map((x) => (x.id === p.id ? { ...x, on } : x)),
                  )
                }
                label={tr(p.name)}
              />
            }
          />
        ))}
      </Group>
      <button
        type="button"
        onClick={() => (
          haptic("light"),
          setPromo({
            id: `pr${promos.length + 1}`,
            name: "",
            text: "",
            days: [0, 1, 2, 3, 4],
            from: "15:00",
            to: "17:00",
            on: true,
          })
        )}
        className="press -mt-2 flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold"
      >
        <Plus size={17} className="text-g-blue" /> {tr("New promotion")}
      </button>
      <p className="px-1 text-[12.5px] text-g-muted">
        {tr(
          "Promotions switch on by themselves at the set time: guests see them on the menu, the bill applies them.",
        )}
      </p>

      {edit && (
        <Sheet
          open
          onClose={() => setEdit(null)}
          label={tr("Discount")}
          footer={
            <button
              type="button"
              disabled={edit.name.trim().length < 2}
              onClick={() => {
                discountsStore.set(
                  list.some((x) => x.id === edit.id)
                    ? list.map((x) => (x.id === edit.id ? edit : x))
                    : [...list, edit],
                );
                logAction(
                  "money",
                  `Discount «${edit.name}» ${label(edit)}`,
                  true,
                );
                haptic("success");
                notify(tr("Saved"));
                setEdit(null);
              }}
              className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
            >
              {tr("Save")}
            </button>
          }
        >
          <div className="grid gap-5 px-5 pt-1 pb-10">
            <Field label={tr("Name")}>
              <TextField
                value={tr(edit.name)}
                onChange={(name) => setEdit({ ...edit, name })}
                placeholder={tr("For example, Birthday")}
              />
            </Field>
            <div>
              <p className={sub}>{tr("Kind")}</p>
              <Seg
                value={edit.kind}
                onChange={(kind) => setEdit({ ...edit, kind })}
                options={[
                  { id: "percent" as const, label: tr("Percent") },
                  { id: "amount" as const, label: tr("Amount") },
                  { id: "free" as const, label: tr("Free item") },
                ]}
              />
              {edit.kind !== "free" && (
                <p className="mt-2 flex items-center justify-between gap-2 rounded-full bg-g-fill py-1.5 pr-1.5 pl-4 text-[14px] font-semibold">
                  {tr("Size")}
                  <NumField
                    value={edit.value}
                    onChange={(value) => setEdit({ ...edit, value })}
                    unit={edit.kind === "percent" ? "%" : sym()}
                    label={tr("Size")}
                  />
                </p>
              )}
            </div>
            <div>
              <p className={sub}>{tr("Who may give it")}</p>
              <Choice
                multi
                value={edit.roles}
                onChange={(r) => r.length && setEdit({ ...edit, roles: r })}
                options={roles
                  .filter((r) => r.id !== "owner")
                  .map((r) => ({ id: r.id, label: tr(r.name) }))}
              />
            </div>
            <Group>
              <Row
                icon={FileText}
                title={tr("Ask for a reason")}
                sub={tr("The reason goes to the journal and the shift report")}
                right={
                  <Switch
                    on={edit.reason}
                    onChange={(reason) => setEdit({ ...edit, reason })}
                    label={tr("Ask for a reason")}
                  />
                }
              />
            </Group>
          </div>
        </Sheet>
      )}
      {promo && (
        <Sheet
          open
          onClose={() => setPromo(null)}
          label={tr("Promotion")}
          footer={
            <button
              type="button"
              disabled={promo.name.trim().length < 2}
              onClick={() => {
                promosStore.set(
                  promos.some((x) => x.id === promo.id)
                    ? promos.map((x) => (x.id === promo.id ? promo : x))
                    : [...promos, promo],
                );
                logAction(
                  "money",
                  `Promotion «${promo.name}» ${promo.from}–${promo.to}`,
                );
                haptic("success");
                notify(tr("Saved"));
                setPromo(null);
              }}
              className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
            >
              {tr("Save")}
            </button>
          }
        >
          <div className="grid gap-5 px-5 pt-1 pb-10">
            <Field label={tr("Name")}>
              <TextField
                value={tr(promo.name)}
                onChange={(name) => setPromo({ ...promo, name })}
                placeholder={tr("Happy hour")}
              />
            </Field>
            <Field label={tr("What the guest gets")}>
              <TextField
                value={tr(promo.text)}
                onChange={(text) => setPromo({ ...promo, text })}
                placeholder={tr("−20% on lemonades and beer")}
              />
            </Field>
            <div>
              <p className={sub}>{tr("Days")}</p>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((d, i) => {
                  const on = promo.days.includes(i);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() => (
                        haptic("tick"),
                        setPromo({
                          ...promo,
                          days: on
                            ? promo.days.filter((x) => x !== i)
                            : [...promo.days, i].sort(),
                        })
                      )}
                      className={`press size-11 rounded-full text-[13.5px] font-semibold ${on ? "blue-grad" : "bg-g-fill text-g-ink-2"}`}
                    >
                      {tr(d)}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="flex items-center justify-between gap-2 rounded-full bg-g-fill py-1.5 pr-1.5 pl-4 text-[14px] font-semibold">
              {tr("Time")}
              <span className="flex items-center gap-1.5">
                <TimeChip
                  value={promo.from}
                  onChange={(from) => setPromo({ ...promo, from })}
                  label={tr("From")}
                />
                –
                <TimeChip
                  value={promo.to}
                  onChange={(to) => setPromo({ ...promo, to })}
                  label={tr("To")}
                />
              </span>
            </p>
          </div>
        </Sheet>
      )}
    </Page>
  );
}

/* ------------------------------------------------------------ Opening hours */

export function HoursPage({
  onClose,
  notify,
}: {
  onClose: () => void;
  notify: (t: string) => void;
}) {
  const tr = useTr();
  const h = hoursStore.use();
  const put = (p: Partial<typeof h>) => hoursStore.set({ ...h, ...p });
  const setDay = (i: number, p: Partial<(typeof h.week)[number]>) =>
    put({ week: h.week.map((d, k) => (k === i ? { ...d, ...p } : d)) });
  const [newDay, setNewDay] = useState({ date: "", label: "" });
  return (
    <Page
      label={tr("Opening hours")}
      onClose={onClose}
      onDone={() => (
        logAction("settings", "Opening hours changed"),
        notify(tr("Saved"))
      )}
    >
      <Group>
        {h.week.map((d, i) => (
          <div
            key={i}
            className="flex min-h-14 items-center gap-3 px-2.5 py-1.5"
          >
            <span className="w-10 shrink-0 text-[15px] font-semibold">
              {tr(DAYS[i]!)}
            </span>
            {d.open ? (
              <span className="flex flex-1 items-center gap-1.5">
                <TimeChip
                  value={d.from}
                  onChange={(from) => setDay(i, { from })}
                  label={tr("From")}
                />
                –
                <TimeChip
                  value={d.to}
                  onChange={(to) => setDay(i, { to })}
                  label={tr("To")}
                />
              </span>
            ) : (
              <span className="flex-1 text-[14px] text-g-muted">
                {tr("Closed")}
              </span>
            )}
            <Switch
              on={d.open}
              onChange={(open) => setDay(i, { open })}
              label={tr(DAYS[i]!)}
            />
          </div>
        ))}
      </Group>
      <div>
        <p className={sub}>
          <ChefHat size={15} className="mr-1.5 inline text-g-blue" />
          {tr("Kitchen stops taking orders")}
        </p>
        <Seg
          value={h.kitchenStops}
          onChange={(kitchenStops) => put({ kitchenStops })}
          options={[0, 30, 60].map((n) => ({
            id: n,
            label: n ? tr("{n} min before closing", { n }) : tr("At closing"),
          }))}
        />
      </div>
      <Group title={tr("Holidays and special days")}>
        {h.holidays.map((x) => (
          <Row
            key={x.id}
            icon={CalendarDays}
            title={`${tr(x.date.split(" ")[0]!)} ${tr(x.date.split(" ")[1] ?? "")} · ${tr(x.label)}`}
            sub={x.closed ? tr("Closed") : `${x.from}–${x.to}`}
            right={
              <button
                type="button"
                aria-label={tr("Remove")}
                onClick={() =>
                  put({ holidays: h.holidays.filter((y) => y.id !== x.id) })
                }
                className="press grid size-9 place-items-center rounded-full bg-g-card text-[#e5484d]"
              >
                <Trash2 size={15} />
              </button>
            }
          />
        ))}
      </Group>
      <div className="flex gap-2">
        <input
          value={newDay.date}
          onChange={(e) => setNewDay({ ...newDay, date: e.target.value })}
          placeholder={tr("8 Mar")}
          className="h-12 w-24 rounded-full bg-g-fill px-4 text-[15px] outline-none"
        />
        <input
          value={newDay.label}
          onChange={(e) => setNewDay({ ...newDay, label: e.target.value })}
          placeholder={tr("What day")}
          className="h-12 min-w-0 flex-1 rounded-full bg-g-fill px-4 text-[15px] outline-none"
        />
        <button
          type="button"
          disabled={!newDay.date.trim() || !newDay.label.trim()}
          aria-label={tr("Add")}
          onClick={() => (
            put({
              holidays: [
                ...h.holidays,
                {
                  id: `h${h.holidays.length + 1}`,
                  date: newDay.date.trim(),
                  label: newDay.label.trim(),
                  closed: true,
                },
              ],
            }),
            setNewDay({ date: "", label: "" }),
            haptic("success")
          )}
          className="blue-grad press grid size-12 shrink-0 place-items-center rounded-full"
        >
          <Plus size={18} />
        </button>
      </div>
      <p className="px-1 text-[12.5px] text-g-muted">
        {tr(
          "After hours guests still see the menu but cannot order; bookings and the schedule follow these hours.",
        )}
      </p>
    </Page>
  );
}

/* ------------------------------------------------------------ Regional and fiscal */

export function RegionalPage({
  onClose,
  notify,
  tax,
}: {
  onClose: () => void;
  notify: (t: string) => void;
  tax: string;
}) {
  const tr = useTr();
  const r = regionalStore.use();
  const put = (p: Partial<typeof r>) => regionalStore.set({ ...r, ...p });
  const currency = useCurrency();
  const [picking, setPicking] = useState(false);
  return (
    <Page
      label={tr("Company and region")}
      onClose={onClose}
      onDone={() => (
        logAction("settings", "Company details changed", true),
        notify(tr("Saved"))
      )}
    >
      <Field
        label={tr("Legal name")}
        hint={tr("Printed on receipts and e-invoices")}
      >
        <TextField
          value={r.legal}
          onChange={(legal) => put({ legal })}
          prefix={<Store size={17} />}
        />
      </Field>
      <Group>
        <Row icon={ShieldCheck} title={tr("Tax code")} sub={tax} />
        <Row
          icon={FileText}
          title={tr("E-invoice series")}
          sub={r.invoiceSeries}
        />
        <Row icon={Coins} title={tr("Currency")} sub={`${currency} · ${sym(currency)}`} onClick={() => setPicking(true)} />
        <Row
          icon={CalendarDays}
          title={tr("Time zone")}
          sub="Asia/Ho_Chi_Minh · GMT+7"
        />
      </Group>
      <div>
        <p className={sub}>{tr("Staff apps language")}</p>
        <Seg
          value={r.staffLang}
          onChange={(staffLang) => put({ staffLang })}
          options={[
            { id: "auto", label: tr("Each their own") },
            { id: "vi", label: "Tiếng Việt" },
            { id: "en", label: "English" },
          ]}
        />
      </div>
      <Field label={tr("Line at the bottom of the receipt")}>
        <TextField
          value={r.receiptFooter}
          onChange={(receiptFooter) => put({ receiptFooter })}
        />
      </Field>
      <p className="px-1 text-[12.5px] text-g-muted">
        {tr(
          "Time zone and tax rules come from the country pack. The currency is the venue's own: any in the world, until the first payment.",
        )}
      </p>
      {picking && <CurrencyPicker onClose={() => setPicking(false)} notify={notify} />}
    </Page>
  );
}

/* ------------------------------------------------------------ Action journal */

const AREAS: {
  id: JournalArea | "all" | "sensitive";
  label: string;
  icon: typeof Tag;
}[] = [
  { id: "all", label: "All", icon: FileText },
  { id: "sensitive", label: "Money and access", icon: Wallet },
  { id: "orders", label: "Orders", icon: Receipt },
  { id: "menu", label: "Menu", icon: Tag },
  { id: "team", label: "Team", icon: Users },
  { id: "shift", label: "Shifts", icon: CalendarDays },
  { id: "kitchen", label: "Kitchen", icon: ChefHat },
  { id: "checklist", label: "Checklists", icon: ListChecks },
  { id: "stock", label: "Stock", icon: Store },
  { id: "settings", label: "Settings", icon: ShieldCheck },
];

export function JournalPage({ onClose }: { onClose: () => void }) {
  const tr = useTr();
  const rows = journalStore.use();
  const [area, setArea] = useState<(typeof AREAS)[number]["id"]>("all");
  const [q, setQ] = useState("");
  const shown = rows.filter(
    (r) =>
      (area === "all" ||
        (area === "sensitive" ? r.sensitive : r.area === area)) &&
      (!q ||
        `${r.text} ${Object.values(r.vars ?? {}).join(" ")}`
          .toLowerCase()
          .includes(q.toLowerCase())),
  );
  const days = [...new Set(shown.map((r) => r.day))];
  const who = (id: string) => TEAM.find((p) => p.id === id);
  return (
    <Page
      label={tr("Action journal")}
      onClose={onClose}
      onDone={() => {}}
      done={tr("Close")}
    >
      <p className="-mt-3 px-1 text-[13px] text-g-muted">
        {tr(
          "Who changed what and when. Nobody can edit or delete it, the owner included.",
        )}
      </p>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={tr("Search: plov, discount, #1042")}
        className="h-12 w-full rounded-full bg-g-fill px-4 text-[15px] outline-none"
      />
      <div className="no-scrollbar -mx-5 -mt-2 flex gap-1.5 overflow-x-auto px-5">
        {AREAS.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={area === a.id}
            onClick={() => (haptic("tick"), setArea(a.id))}
            className={`press flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold whitespace-nowrap ${area === a.id ? "bg-g-ink text-white [[data-scheme=dark]_&]:bg-[#fff] [[data-scheme=dark]_&]:text-[#0b0b0f]" : "bg-g-fill text-g-ink-2"}`}
          >
            <a.icon size={14} /> {tr(a.label)}
          </button>
        ))}
      </div>
      {days.map((d) => (
        <div key={d}>
          <p className={sub}>
            {tr(d === "today" ? "Today" : d === "yesterday" ? "Yesterday" : d)}
          </p>
          <div className="stagger grid gap-1.5">
            {shown
              .filter((r) => r.day === d)
              .map((r) => {
                const p = who(r.who);
                return (
                  <div
                    key={r.id}
                    className="flex items-start gap-3 rounded-[20px] bg-g-fill p-3"
                  >
                    <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-g-card text-[13px] font-bold">
                      {p ? <PersonPic p={p} /> : tr("You").slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] leading-snug">
                        {tr(
                          r.text,
                          r.vars &&
                            Object.fromEntries(
                              Object.entries(r.vars).map(([k, v]) => [
                                k,
                                typeof v === "string" ? tr(v) : v,
                              ]),
                            ),
                        )}
                      </span>
                      <span className="mt-0.5 block text-[12px] text-g-muted">
                        {p?.name ?? tr("Owner")} · {r.at}
                      </span>
                    </span>
                    {r.sensitive && (
                      <Wallet
                        size={14}
                        className="mt-1 shrink-0 text-g-orange"
                      />
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      ))}
      {!shown.length && (
        <p className="rounded-[20px] bg-g-fill p-4 text-[14px] text-g-muted">
          {tr("Nothing found")}
        </p>
      )}
    </Page>
  );
}
