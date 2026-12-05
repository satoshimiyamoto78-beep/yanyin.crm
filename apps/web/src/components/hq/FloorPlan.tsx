"use client";

import { Check, Move, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { createStore } from "@/lib/store";
import { logAction } from "@/lib/demo-settings";
import type { FloorTable } from "@/lib/demo-floor";
import { Sheet } from "@/components/guest/ui";
import { useTr } from "@/components/crew/prefs";

/*
 * The floor plan (docs/07 §96): zones, and tables placed where they really
 * stand, with their shape and seats. "Live" colours each table by its state
 * (free, booked, eating, wants the bill); "Edit" lets the admin drag tables,
 * add and remove them, change seats and shape, and add zones. The numbers stay
 * the ones printed on the QR codes.
 */

export type PlanTable = {
  no: number;
  zone: string;
  x: number;
  y: number;
  shape: "round" | "square" | "long";
  seats: number;
};
export type Plan = { zones: string[]; tables: PlanTable[] };

const seedPlan = (tables: FloorTable[]): Plan => {
  const byZone: Record<string, FloorTable[]> = {};
  for (const t of tables) (byZone[t.zone] ??= []).push(t);
  return {
    zones: Object.keys(byZone),
    tables: Object.values(byZone).flatMap((ts) =>
      ts.map((t, i) => ({
        no: t.no,
        zone: t.zone,
        x: 14 + (i % 4) * 24,
        y: 18 + Math.floor(i / 4) * 30,
        shape: t.seats >= 6 ? "long" : t.seats <= 2 ? "round" : "square",
        seats: t.seats,
      })),
    ),
  };
};
let store: ReturnType<typeof createStore<Plan>> | null = null;
const planStore = (tables: FloorTable[]) =>
  (store ??= createStore<Plan>("yanyin:floor-plan", seedPlan(tables), { sync: "venue" }));

const STATE: Record<FloorTable["status"], string> = {
  free: "bg-g-card text-g-ink ring-1 ring-g-line",
  reserved: "bg-g-blue-soft text-g-blue",
  seated: "bg-g-tint-green text-g-green",
  ordered: "bg-g-tint-green text-g-green",
  bill: "bg-g-tint-orange text-g-orange",
};

export function FloorPlan({
  tables,
  onOpen,
  notify,
}: {
  tables: FloorTable[];
  onOpen: (no: number) => void;
  notify: (t: string) => void;
}) {
  const tr = useTr();
  const s = planStore(tables);
  const plan = s.use();
  const [zone, setZone] = useState(plan.zones[0] ?? "Hall");
  const [edit, setEdit] = useState(false);
  const [pick, setPick] = useState<PlanTable | null>(null);
  const [newZone, setNewZone] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ no: number; dx: number; dy: number } | null>(null);
  const live = (no: number) => tables.find((t) => t.no === no);
  const put = (p: Plan) => s.set(p);
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const r = box.current?.getBoundingClientRect();
    if (!d || !r) return;
    const x = Math.min(92, Math.max(6, ((e.clientX - r.left) / r.width) * 100 - d.dx));
    const y = Math.min(90, Math.max(8, ((e.clientY - r.top) / r.height) * 100 - d.dy));
    put({ ...plan, tables: plan.tables.map((t) => (t.no === d.no ? { ...t, x, y } : t)) });
  };
  const shown = plan.tables.filter((t) => t.zone === zone);
  return (
    <div className="grid gap-3">
      <div className="no-scrollbar -mx-5 flex items-center gap-1.5 overflow-x-auto px-5">
        {plan.zones.map((z) => (
          <button
            key={z}
            type="button"
            aria-pressed={zone === z}
            onClick={() => (haptic("tick"), setZone(z))}
            className={`press h-10 shrink-0 rounded-full px-4 text-[14px] font-semibold whitespace-nowrap ${zone === z ? "bg-g-ink text-white [[data-scheme=dark]_&]:bg-[#fff] [[data-scheme=dark]_&]:text-[#0b0b0f]" : "bg-g-fill text-g-ink-2"}`}
          >
            {tr(z)} · {plan.tables.filter((t) => t.zone === z).length}
          </button>
        ))}
        {edit && (
          <button
            type="button"
            onClick={() => (haptic("light"), setNewZone(""))}
            className="press flex h-10 shrink-0 items-center gap-1 rounded-full bg-g-fill px-3.5 text-[14px] font-semibold"
          >
            <Plus size={15} className="text-g-blue" /> {tr("Zone")}
          </button>
        )}
        <button
          type="button"
          onClick={() => (
            haptic(edit ? "success" : "light"),
            edit && (logAction("settings", "Floor plan changed"), notify(tr("Plan saved"))),
            setEdit(!edit)
          )}
          className={`press ml-auto flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold ${edit ? "blue-grad" : "bg-g-fill"}`}
        >
          {edit ? <Check size={16} /> : <Move size={16} className="text-g-blue" />}
          {edit ? tr("Done") : tr("Edit the plan")}
        </button>
      </div>

      <div
        ref={box}
        onPointerMove={edit ? move : undefined}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
        className={`relative aspect-[4/3] w-full touch-none overflow-hidden rounded-[26px] bg-g-fill md:aspect-[16/9] ${edit ? "bg-[radial-gradient(circle,var(--g-line)_1px,transparent_1px)] [background-size:22px_22px]" : ""}`}
      >
        {shown.map((t) => {
          const l = live(t.no);
          const w = t.shape === "long" ? 26 : 15;
          return (
            <button
              key={t.no}
              type="button"
              onPointerDown={(e) => {
                if (!edit) return;
                const r = box.current!.getBoundingClientRect();
                drag.current = {
                  no: t.no,
                  dx: ((e.clientX - r.left) / r.width) * 100 - t.x,
                  dy: ((e.clientY - r.top) / r.height) * 100 - t.y,
                };
                haptic("tick");
              }}
              onClick={() => (haptic("light"), edit ? setPick(t) : onOpen(t.no))}
              style={{ left: `${t.x}%`, top: `${t.y}%`, width: `${w}%` }}
              className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center shadow-[0_6px_18px_-10px_rgba(11,11,15,0.35)] transition-[box-shadow] ${t.shape === "round" ? "aspect-square rounded-full" : t.shape === "long" ? "aspect-[2/1] rounded-[18px]" : "aspect-square rounded-[18px]"} ${edit ? "cursor-grab bg-g-card ring-2 ring-g-blue/40 active:cursor-grabbing" : l ? STATE[l.status] : STATE.free}`}
            >
              <span className="text-[17px] leading-none font-bold tabular-nums">{t.no}</span>
              <span className="mt-0.5 text-[10.5px] font-semibold opacity-75 tabular-nums">
                {edit || !l || l.status === "free"
                  ? tr("{n} seat|{n} seats", { n: t.seats })
                  : l.status === "reserved"
                    ? (l.booking?.time ?? tr("booked"))
                    : tr("{n} guest|{n} guests", { n: l.guests })}
              </span>
            </button>
          );
        })}
        {!shown.length && (
          <p className="absolute inset-0 grid place-items-center text-[14px] text-g-muted">
            {tr("No tables in this zone yet")}
          </p>
        )}
      </div>

      {edit ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              const no = Math.max(0, ...plan.tables.map((t) => t.no)) + 1;
              put({ ...plan, tables: [...plan.tables, { no, zone, x: 50, y: 50, shape: "square", seats: 4 }] });
              haptic("success");
            }}
            className="press flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold"
          >
            <Plus size={17} className="text-g-blue" /> {tr("Add a table")}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 px-1 text-[12.5px] text-g-muted">
          {(
            [
              ["free", "Free"],
              ["reserved", "Booked"],
              ["ordered", "Eating"],
              ["bill", "Wants the bill"],
            ] as const
          ).map(([k, label]) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className={`size-3 rounded-full ${STATE[k]}`} /> {tr(label)}
            </span>
          ))}
        </div>
      )}
      {edit && (
        <p className="px-1 text-[12.5px] text-g-muted">
          {tr("Drag a table to where it stands. Tap it to change seats, shape or zone.")}
        </p>
      )}

      {pick && (
        <TableSheet
          t={pick}
          zones={plan.zones}
          onClose={() => setPick(null)}
          onRemove={() => (
            put({ ...plan, tables: plan.tables.filter((t) => t.no !== pick.no) }),
            setPick(null)
          )}
          onSave={(t) => (
            put({ ...plan, tables: plan.tables.map((x) => (x.no === pick.no ? t : x)) }),
            setPick(null)
          )}
        />
      )}
      {newZone !== null && (
        <Sheet
          open
          onClose={() => setNewZone(null)}
          label={tr("New zone")}
          footer={
            <button
              type="button"
              disabled={newZone.trim().length < 2}
              onClick={() => (
                put({ ...plan, zones: [...plan.zones, newZone.trim()] }),
                setZone(newZone.trim()),
                setNewZone(null),
                haptic("success")
              )}
              className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
            >
              {tr("Add")}
            </button>
          }
        >
          <div className="grid gap-3 px-5 pt-1 pb-10">
            <h2 className="text-[26px] font-bold tracking-[-0.025em]">{tr("New zone")}</h2>
            <input
              autoFocus
              value={newZone}
              onChange={(e) => setNewZone(e.target.value)}
              placeholder={tr("VIP room, bar counter, second floor")}
              className="h-12 w-full rounded-full bg-g-fill px-4 text-[15px] outline-none"
            />
          </div>
        </Sheet>
      )}
    </div>
  );
}

function TableSheet({
  t,
  zones,
  onClose,
  onSave,
  onRemove,
}: {
  t: PlanTable;
  zones: string[];
  onClose: () => void;
  onSave: (t: PlanTable) => void;
  onRemove: () => void;
}) {
  const tr = useTr();
  const [d, setD] = useState(t);
  const seg = (on: boolean) =>
    `h-10 flex-1 rounded-full text-[14px] font-semibold transition-colors ${on ? "bg-white text-g-ink shadow-[0_1px_3px_rgba(11,11,15,0.12)] [[data-scheme=dark]_&]:bg-g-card" : "text-g-muted"}`;
  return (
    <Sheet
      open
      onClose={onClose}
      label={tr("Table {n}", { n: t.no })}
      footer={
        <button
          type="button"
          onClick={() => (haptic("success"), onSave(d))}
          className="blue-grad press h-14 w-full rounded-full text-[16px] font-semibold"
        >
          {tr("Save")}
        </button>
      }
    >
      <div className="grid gap-5 px-5 pt-1 pb-10">
        <h2 className="text-[26px] font-bold tracking-[-0.025em]">{tr("Table {n}", { n: t.no })}</h2>
        <div>
          <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Seats")}</p>
          <div className="flex rounded-full bg-g-fill p-1">
            {[2, 4, 6, 8, 10].map((n) => (
              <button key={n} type="button" aria-pressed={d.seats === n} onClick={() => (haptic("tick"), setD({ ...d, seats: n }))} className={seg(d.seats === n)}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Shape")}</p>
          <div className="flex rounded-full bg-g-fill p-1">
            {(
              [
                ["round", "Round"],
                ["square", "Square"],
                ["long", "Long"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={d.shape === k} onClick={() => (haptic("tick"), setD({ ...d, shape: k }))} className={seg(d.shape === k)}>
                {tr(label)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 px-1 text-[13px] font-semibold text-g-ink-2">{tr("Zone")}</p>
          <div className="flex flex-wrap gap-1.5">
            {zones.map((z) => (
              <button
                key={z}
                type="button"
                aria-pressed={d.zone === z}
                onClick={() => (haptic("tick"), setD({ ...d, zone: z }))}
                className={`press h-10 rounded-full px-4 text-[14px] font-semibold ${d.zone === z ? "blue-grad" : "bg-g-fill text-g-ink-2"}`}
              >
                {tr(z)}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => (haptic("light"), onRemove())}
          className="press flex h-12 items-center justify-center gap-2 rounded-full bg-g-fill text-[15px] font-semibold text-[#e5484d]"
        >
          <Trash2 size={16} /> {tr("Remove the table")}
        </button>
        <p className="px-1 text-[12.5px] text-g-muted">
          {tr("The number stays on its printed QR code. A removed table's QR stops taking orders.")}
        </p>
      </div>
    </Sheet>
  );
}
