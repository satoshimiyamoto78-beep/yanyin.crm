"use client";

import { Check, Minus, Plus } from "lucide-react";
import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
  /** Released: the clone glides into its slot, then disappears. */
  drop?: boolean;
};

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** Clock for spacing out moves; only read in pointer handlers. */
const now = () => performance.now();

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
  const rects = useRef(new Map<T, DOMRect>());
  const quiet = useRef(0);
  const visible = layout.filter((b) => b.on);
  const hidden = layout.filter((b) => !b.on);
  const order = layout.map((b) => `${b.id}${b.on ? "" : "-"}`).join(",");

  // FLIP: after every reorder each tile starts where it was and glides to its
  // new place, so the others visibly make room instead of jumping.
  useLayoutEffect(() => {
    const next = new Map<T, DOMRect>();
    refs.current.forEach((el, id) => {
      // Measure the real slot, without any move still in flight.
      el.style.transition = "none";
      el.style.transform = "";
      const r = el.getBoundingClientRect();
      next.set(id, r);
      const was = rects.current.get(id);
      if (!was || !editing) return;
      const dx = was.left - r.left;
      const dy = was.top - r.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      void el.offsetWidth;
      el.style.transition = `transform 0.34s ${EASE}`;
      el.style.transform = "";
    });
    rects.current = next;
  }, [order, editing]);

  // Move the dragged button to the slot of whichever button is under the finger.
  // The finger has to reach the middle of a tile, and moves are spaced out, so the
  // row never flickers back and forth while tiles are still gliding.
  const over = (x: number, y: number, id: T) => {
    if (now() < quiet.current) return;
    for (const b of visible) {
      if (b.id === id) continue;
      const r = rects.current.get(b.id);
      if (!r) continue;
      const mx = r.width * 0.22;
      const my = r.height * 0.22;
      if (
        x < r.left + mx ||
        x > r.right - mx ||
        y < r.top + my ||
        y > r.bottom - my
      )
        continue;
      const vis = visible.filter((v) => v.id !== id);
      const at = vis.findIndex((v) => v.id === b.id);
      const from = visible.findIndex((v) => v.id === id);
      const to = visible.findIndex((v) => v.id === b.id);
      vis.splice(from < to ? at + 1 : at, 0, visible[from]!);
      haptic("tick");
      quiet.current = now() + 300;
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
              className={`relative ${big(b.id) ? "row-span-2" : ""}`}
              style={{ touchAction: "none" }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
                const r = e.currentTarget.getBoundingClientRect();
                e.currentTarget.setPointerCapture(e.pointerId);
                // Fresh slots: the strip may have scrolled since the last layout.
                refs.current.forEach((el, id) =>
                  rects.current.set(id, el.getBoundingClientRect()),
                );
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
                if (drag?.id !== b.id || drag.drop) return;
                setDrag({ ...drag, x: e.clientX, y: e.clientY });
                over(e.clientX, e.clientY, b.id);
              }}
              onPointerUp={(e) => {
                if (drag?.id !== b.id) return;
                // Glide the lifted copy into the slot, then put the tile back.
                const r = e.currentTarget.getBoundingClientRect();
                haptic("light");
                setDrag({
                  ...drag,
                  drop: true,
                  x: r.left + drag.dx,
                  y: r.top + drag.dy,
                });
                setTimeout(() => setDrag(null), 240);
              }}
              onPointerCancel={() => setDrag(null)}
            >
              <div
                className={`edit-tile pointer-events-none select-none transition-opacity duration-200 ${drag?.id === b.id ? "opacity-0" : ""}`}
              >
                {tiles[b.id]}
              </div>
              {drag?.id === b.id && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-[24px] bg-white/10 ring-1 ring-white/25 ring-inset"
                />
              )}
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
              className="pointer-events-none fixed top-0 left-0 z-[70]"
              style={{
                width: drag.w,
                height: drag.h,
                transform: `translate3d(${drag.x - drag.dx}px, ${drag.y - drag.dy}px, 0) scale(${drag.drop ? 1 : 1.07})`,
                transition: drag.drop
                  ? `transform 0.24s ${EASE}, filter 0.24s ${EASE}`
                  : "none",
                filter: drag.drop
                  ? "drop-shadow(0 0 0 rgba(0,0,0,0))"
                  : "drop-shadow(0 18px 28px rgba(0,0,0,0.35))",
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
