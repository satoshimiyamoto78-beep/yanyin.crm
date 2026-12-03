"use client";

import { Check, Minus, Plus } from "lucide-react";
import { Fragment, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { haptic } from "@/lib/haptics";
import type { Block } from "./BlockLayout";

/*
 * The quick strip arranged in place, like icons on a phone home screen: hold
 * the strip, the buttons wiggle; drag one and the others make room under the
 * finger; minus hides a button, the faded ones at the end come back with plus;
 * Done finishes. No separate list page. The layout comes from useBlockLayout.
 */

type Drag = {
  id: string;
  w: number;
  h: number;
  dx: number;
  dy: number;
  x: number;
  y: number;
};

export function EditableStrip<T extends string>({
  layout,
  onChange,
  tiles,
  editing,
  onEditing,
  labels,
  doneLabel,
  hideLabel,
  showLabel,
  wrap,
  big,
}: {
  layout: Block<T>[];
  onChange: (l: Block<T>[]) => void;
  tiles: Record<T, ReactNode>;
  editing: boolean;
  onEditing: (on: boolean) => void;
  /** Already translated button names, for screen readers. */
  labels: Record<T, string>;
  doneLabel: string;
  hideLabel: (name: string) => string;
  showLabel: (name: string) => string;
  /** The strip container (the shared Strip). */
  wrap: (children: ReactNode) => ReactNode;
  /** Buttons that span both rows of the strip; their holder must span them too. */
  big: (id: T) => boolean;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const refs = useRef(new Map<T, HTMLDivElement>());
  const visible = layout.filter((b) => b.on);
  const hidden = layout.filter((b) => !b.on);

  // Move the dragged button to the slot of whichever button is under the finger.
  const over = (x: number, y: number, id: T) => {
    for (const b of visible) {
      if (b.id === id) continue;
      const r = refs.current.get(b.id)?.getBoundingClientRect();
      if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom)
        continue;
      const vis = visible.filter((v) => v.id !== id);
      const at = vis.findIndex((v) => v.id === b.id);
      const from = visible.findIndex((v) => v.id === id);
      const to = visible.findIndex((v) => v.id === b.id);
      vis.splice(from < to ? at + 1 : at, 0, visible[from]!);
      haptic("tick");
      onChange([...vis, ...hidden]);
      return;
    }
  };

  if (!editing)
    return (
      <>
        {wrap(
          visible.map((b) => <Fragment key={b.id}>{tiles[b.id]}</Fragment>),
        )}
      </>
    );

  return (
    <>
      {wrap(
        <>
          {visible.map((b) => (
            <div
              key={b.id}
              ref={(el) => {
                if (el) refs.current.set(b.id, el);
                else refs.current.delete(b.id);
              }}
              className={`edit-tile relative ${big(b.id) ? "row-span-2" : ""} ${drag?.id === b.id ? "opacity-25" : ""}`}
              style={{ touchAction: "none" }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
                const r = e.currentTarget.getBoundingClientRect();
                e.currentTarget.setPointerCapture(e.pointerId);
                haptic("light");
                setDrag({
                  id: b.id,
                  w: r.width,
                  h: r.height,
                  dx: e.clientX - r.left,
                  dy: e.clientY - r.top,
                  x: e.clientX,
                  y: e.clientY,
                });
              }}
              onPointerMove={(e) => {
                if (drag?.id !== b.id) return;
                setDrag({ ...drag, x: e.clientX, y: e.clientY });
                over(e.clientX, e.clientY, b.id);
              }}
              onPointerUp={() => setDrag(null)}
              onPointerCancel={() => setDrag(null)}
            >
              <div className="pointer-events-none select-none">
                {tiles[b.id]}
              </div>
              <button
                data-nodrag
                aria-label={hideLabel(labels[b.id])}
                onClick={() => {
                  haptic("light");
                  onChange(
                    layout.map((x) =>
                      x.id === b.id ? { ...x, on: false } : x,
                    ),
                  );
                }}
                className="press absolute -top-1.5 -left-1.5 z-10 grid size-6 place-items-center rounded-full bg-g-ink text-white ring-2 ring-white/70"
              >
                <Minus size={13} strokeWidth={3} />
              </button>
            </div>
          ))}
          {hidden.map((b) => (
            <button
              key={b.id}
              aria-label={showLabel(labels[b.id])}
              onClick={() => {
                haptic("light");
                const vis = [...visible, { ...b, on: true }];
                onChange([...vis, ...hidden.filter((h) => h.id !== b.id)]);
              }}
              className={`press relative text-left ${big(b.id) ? "row-span-2" : ""}`}
            >
              <div className="pointer-events-none opacity-40 grayscale select-none">
                {tiles[b.id]}
              </div>
              <span className="blue-grad absolute -top-1.5 -left-1.5 z-10 grid size-6 place-items-center rounded-full ring-2 ring-white/70">
                <Plus size={13} strokeWidth={3} />
              </span>
            </button>
          ))}
        </>,
      )}
      {createPortal(
        <>
          {drag && (
            <div
              className="pointer-events-none fixed z-[70] scale-105 drop-shadow-xl"
              style={{
                left: drag.x - drag.dx,
                top: drag.y - drag.dy,
                width: drag.w,
                height: drag.h,
              }}
            >
              {tiles[drag.id as T]}
            </div>
          )}
          <button
            onClick={() => {
              haptic("success");
              onEditing(false);
            }}
            className="press animate-rise fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+80px)] left-1/2 z-[60] flex h-14 -translate-x-1/2 items-center gap-2 rounded-full bg-[#0b0b0f] px-8 text-[16px] font-semibold text-white ring-1 ring-white/15"
          >
            <Check size={18} strokeWidth={2.6} /> {doneLabel}
          </button>
        </>,
        document.body,
      )}
    </>
  );
}
