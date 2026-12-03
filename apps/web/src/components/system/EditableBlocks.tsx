"use client";

import { Check, Minus, Plus, SlidersHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { haptic } from "@/lib/haptics";
import { DragList } from "@/components/crew/DragList";
import { useTr } from "@/components/crew/prefs";
import { BlockLayoutPage, type Block } from "./BlockLayout";

/*
 * A screen of blocks the person arranges in place, like a phone home screen:
 * hold any block, the blocks wiggle, drag to move, minus to hide, plus to bring
 * one back, Done to finish. A button under the blocks opens the same choice as
 * a list. One component for every staff screen (the waiter's home, the
 * cabinet, …); the layout itself comes from useBlockLayout (saved per device).
 */

export type BlockLabels<T extends string> = Record<T, { label: string; hint: string }>;

export function EditableBlocks<T extends string>({
  layout,
  fallback,
  onChange,
  blocks,
  labels,
  title,
}: {
  layout: Block<T>[];
  fallback: Block<T>[];
  onChange: (l: Block<T>[]) => void;
  /** What each block shows; a block with no content is skipped. */
  blocks: Partial<Record<T, ReactNode>>;
  /** Names in English; translated here. */
  labels: BlockLabels<T>;
  /** The screen's name, for the list page and the button ("Customize the cabinet"). */
  title: string;
}) {
  const tr = useTr();
  const [editing, setEditing] = useState(false);
  const [list, setList] = useState(false);
  const visible = layout.filter((b) => b.on && blocks[b.id]);
  const hidden = layout.filter((b) => !b.on);
  const translated = Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, { label: tr((v as { label: string }).label), hint: tr((v as { hint: string }).hint) }])) as BlockLabels<T>;
  return (
    <>
      <DragList
        items={visible}
        onLongPress={() => setEditing(true)}
        holdMs={editing ? 250 : 1500}
        onReorder={(vis) => onChange([...vis, ...layout.filter((b) => !vis.some((v) => v.id === b.id))])}
        render={(b, { dragging }) => (
          <div className={editing ? `edit-block ${dragging ? "is-dragging" : ""}` : ""}>
            {editing && (
              <button
                data-nodrag
                aria-label={tr("Hide “{name}”", { name: translated[b.id].label })}
                onClick={() => {
                  haptic("light");
                  onChange(layout.map((x) => (x.id === b.id ? { ...x, on: false } : x)));
                }}
                className="press absolute -top-3 -left-3 z-10 grid size-7 place-items-center rounded-full bg-g-ink text-white"
              >
                <Minus size={15} strokeWidth={3} />
              </button>
            )}
            <div className={editing ? "pointer-events-none select-none" : ""}>{blocks[b.id]}</div>
          </div>
        )}
      />

      {editing && hidden.length > 0 && (
        <section className="mt-8">
          <p className="text-[13px] font-semibold tracking-[0.06em] text-g-muted uppercase">{tr("Hidden")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {hidden.map((b) => (
              <button
                key={b.id}
                onClick={() => {
                  haptic("light");
                  onChange(layout.map((x) => (x.id === b.id ? { ...x, on: true } : x)));
                }}
                className="press flex h-10 items-center gap-1.5 rounded-full bg-g-fill pr-4 pl-2 text-[14px] font-semibold"
              >
                <span className="blue-grad grid size-6 place-items-center rounded-full">
                  <Plus size={14} strokeWidth={3} />
                </span>
                {translated[b.id].label}
              </button>
            ))}
          </div>
        </section>
      )}

      {editing &&
        createPortal(
          // Done: a clear black capsule at the bottom centre, above the tab bar.
          <button
            onClick={() => {
              haptic("success");
              setEditing(false);
            }}
            className="press animate-rise fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+80px)] left-1/2 z-[60] flex h-14 -translate-x-1/2 items-center gap-2 rounded-full bg-[#0b0b0f] px-8 text-[16px] font-semibold text-white ring-1 ring-white/15"
          >
            <Check size={18} strokeWidth={2.6} /> {tr("Done")}
          </button>,
          document.body,
        )}

      {!editing && (
        <button
          onClick={() => {
            haptic("light");
            setList(true);
          }}
          className="press mx-auto mt-12 flex h-12 items-center gap-2 rounded-full bg-g-fill px-5 text-[15px] font-semibold"
        >
          <SlidersHorizontal size={17} strokeWidth={2} /> {tr("Customize the screen")}
        </button>
      )}

      {list && (
        <BlockLayoutPage
          title={title}
          hint={tr("Choose what this screen shows and drag blocks into your order. You can also hold any block to edit it right there.")}
          labels={translated}
          layout={layout}
          fallback={fallback}
          onChange={onChange}
          onClose={() => setList(false)}
          done={tr("Done")}
          reset={tr("Reset to default")}
          showLabel={tr("Show")}
          hideLabel={tr("Hide")}
        />
      )}
    </>
  );
}

/**
 * Hold anywhere on an element to edit it (the quick strip): it sinks while
 * held, a move cancels so scrolling never triggers it, and the tap that ends
 * the hold is swallowed so the tile under the finger does not open.
 */
export function useHoldToEdit(onHold: () => void, ms = 900) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const at = useRef<[number, number]>([0, 0]);
  const el = useRef<HTMLElement | null>(null);
  const fired = useRef(false);
  const stop = () => {
    if (t.current) clearTimeout(t.current);
    t.current = null;
    if (el.current) {
      el.current.style.transition = "transform 0.25s cubic-bezier(0.22,1,0.36,1)";
      el.current.style.transform = "";
      el.current = null;
    }
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      stop();
      fired.current = false;
      at.current = [e.clientX, e.clientY];
      el.current = e.currentTarget as HTMLElement;
      el.current.style.transition = `transform ${ms}ms cubic-bezier(0.3,0,0.2,1)`;
      el.current.style.transform = "scale(0.97)";
      t.current = setTimeout(() => {
        stop();
        fired.current = true;
        haptic("success");
        onHold();
      }, ms);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (Math.hypot(e.clientX - at.current[0], e.clientY - at.current[1]) > 8) stop();
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClickCapture: (e: React.MouseEvent) => {
      if (!fired.current) return;
      fired.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };
}
