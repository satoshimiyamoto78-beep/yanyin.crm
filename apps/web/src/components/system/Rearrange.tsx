"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { haptic } from "@/lib/haptics";

/*
 * Rearrange in place, the way a phone home screen does it (iOS, One UI):
 * hold ONE block or button and only that one lifts; drag it anywhere and the
 * others glide out of its way; let go and it settles into its new place.
 * Nothing else enters an edit mode. Holding and letting go without moving
 * opens a small menu for that item (hide it, arrange the whole screen).
 *
 * One engine for every screen and role: vertical block lists (homes,
 * overviews, the cabinet), two-column grids and the horizontal quick strip.
 * The page scrolls by itself near the screen edge; a horizontal strip
 * scrolls itself near its own edges.
 *
 * Smoothness: the finger moves the lifted item by writing its transform
 * straight to the DOM (no React render per move); the others move with FLIP
 * animations started from where they are on screen right now, so a move that
 * interrupts another never jumps. The new order is saved once, on drop.
 */

export type RearrangeAction = { label: string; icon: LucideIcon; onClick: () => void; danger?: boolean };

type Slot = { x: number; y: number; w: number; h: number };
type Live = {
  id: string;
  pointer: number;
  /** Where the finger went down (client coordinates). */
  x0: number;
  y0: number;
  /** Last finger position (client coordinates). */
  cx: number;
  cy: number;
  active: boolean;
  moved: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** Finger and slot at the moment of the lift, in container coordinates. */
  start: { x: number; y: number };
  slot0: Slot;
  /** The item just swapped with: not swapped again until the finger leaves it. */
  last?: string;
  /** When the last swap happened: the next waits for the glide to get going. */
  swapAt?: number;
  raf?: number;
  sink?: Animation;
};

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const LIFT = 1.04;
/** Milliseconds for the swap pause (read in pointer handlers only). */
function clockMs() {
  return performance.now();
}

export function Rearrange<T extends { id: string }>({
  items,
  render,
  onReorder,
  actions,
  holdMs = 340,
  className = "",
  itemClassName,
  after,
  enabled = true,
}: {
  items: T[];
  render: (item: T, s: { lifted: boolean }) => ReactNode;
  /** The new order, once, when the item is dropped. */
  onReorder: (items: T[]) => void;
  /** The menu of an item held and let go without moving. */
  actions?: (item: T) => RearrangeAction[];
  holdMs?: number;
  className?: string;
  itemClassName?: (item: T) => string;
  /** Extra children at the end of the container (an "Edit" button), not movable. */
  after?: ReactNode;
  enabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const outers = useRef(new Map<string, HTMLDivElement>());
  const inners = useRef(new Map<string, HTMLDivElement>());
  const slots = useRef(new Map<string, Slot>());
  const live = useRef<Live | null>(null);
  const before = useRef<Map<string, DOMRect> | null>(null);
  const swallow = useRef(false);
  const ids = items.map((i) => i.id).join("|");
  const [order, setOrder] = useState<string[]>(() => items.map((i) => i.id));
  const [lifted, setLifted] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null);

  // Follow the parent's order whenever nobody is dragging.
  useEffect(() => {
    if (!live.current?.active) setOrder(ids.split("|").filter(Boolean));
  }, [ids]);

  const byId = new Map(items.map((i) => [i.id, i]));
  // Each item's content is built once and reused while only the order changes:
  // React skips an element it has seen before, so a swap moves boxes instead of
  // redrawing every illustrated tile (that redraw was the lag under the finger).
  const nodes = useMemo(
    () => new Map(items.map((it) => [it.id, render(it, { lifted: it.id === lifted })])),
    [items, render, lifted],
  );

  const shown = [...order.filter((id) => byId.has(id)), ...items.map((i) => i.id).filter((id) => !order.includes(id))].map((id) => byId.get(id)!);

  /* ---------------------------------------------------------------- geometry */
  const origin = () => {
    const c = box.current!;
    const r = c.getBoundingClientRect();
    return { left: r.left - c.scrollLeft, top: r.top - c.scrollTop };
  };
  const rel = (x: number, y: number) => {
    const o = origin();
    return { x: x - o.left, y: y - o.top };
  };
  const measure = (id: string): Slot | null => {
    const el = outers.current.get(id);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const o = origin();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  };
  const measureAll = () => {
    slots.current.clear();
    outers.current.forEach((_, id) => {
      const s = measure(id);
      if (s) slots.current.set(id, s);
    });
  };

  /** Put the lifted item under the finger: its slot may have moved since the lift. */
  const place = () => {
    const l = live.current;
    if (!l?.active) return;
    const el = inners.current.get(l.id);
    const s = slots.current.get(l.id);
    if (!el || !s) return;
    const p = rel(l.cx, l.cy);
    const tx = p.x - l.start.x - (s.x - l.slot0.x);
    const ty = p.y - l.start.y - (s.y - l.slot0.y);
    el.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${LIFT})`;
  };

  /** The item under the finger (well inside it, so edges never flicker) takes the lifted item's place. */
  const hit = () => {
    const l = live.current;
    if (!l?.active) return;
    const p = rel(l.cx, l.cy);
    if (l.last) {
      const s = slots.current.get(l.last);
      if (!s || p.x < s.x || p.x > s.x + s.w || p.y < s.y || p.y > s.y + s.h) l.last = undefined;
    }
    if (l.swapAt && clockMs() - l.swapAt < 90) return;
    for (const [id, s] of slots.current) {
      if (id === l.id || id === l.last) continue;
      // A small margin only, so a neighbour gives way as soon as the finger reaches it.
      const ix = Math.min(s.w * 0.14, 14);
      const iy = Math.min(s.h * 0.14, 14);
      if (p.x < s.x + ix || p.x > s.x + s.w - ix || p.y < s.y + iy || p.y > s.y + s.h - iy) continue;
      setOrder((cur) => {
        const from = cur.indexOf(l.id);
        const to = cur.indexOf(id);
        if (from < 0 || to < 0 || from === to) return cur;
        // Remember where everyone is on screen now: the layout effect glides them from here.
        before.current = new Map();
        outers.current.forEach((el, k) => before.current!.set(k, el.getBoundingClientRect()));
        const next = [...cur];
        next.splice(from, 1);
        next.splice(to, 0, l.id);
        return next;
      });
      l.last = id;
      l.swapAt = clockMs();
      haptic("tick");
      return;
    }
  };

  // FLIP: every item that changed place starts where it was on screen and glides to its new slot.
  useLayoutEffect(() => {
    const prev = before.current;
    before.current = null;
    if (!prev) return;
    const dragged = live.current?.id;
    outers.current.forEach((el, id) => {
      if (id === dragged) return;
      el.getAnimations().forEach((a) => a.cancel());
    });
    measureAll();
    outers.current.forEach((el, id) => {
      if (id === dragged) return;
      const was = prev.get(id);
      const now = el.getBoundingClientRect();
      if (!was) return;
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      el.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }], { duration: 320, easing: EASE });
    });
    place();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs after each live reorder
  }, [order]);

  /* ---------------------------------------------------------- the page scroll */
  // While an item is lifted the page must not scroll under the finger.
  useEffect(() => {
    const stop = (e: TouchEvent) => {
      if (live.current?.active) e.preventDefault();
    };
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, []);

  /** Near an edge, scroll: a horizontal strip scrolls itself, everything else scrolls the page. */
  const edgeScroll = () => {
    const l = live.current;
    if (!l?.active) return;
    const c = box.current!;
    let moved = false;
    if (c.scrollWidth > c.clientWidth + 2) {
      const r = c.getBoundingClientRect();
      const d = l.cx < r.left + 48 ? -(r.left + 48 - l.cx) : l.cx > r.right - 48 ? l.cx - (r.right - 48) : 0;
      if (d) {
        const before = c.scrollLeft;
        c.scrollLeft += Math.max(-14, Math.min(14, d * 0.3));
        moved = c.scrollLeft !== before;
      }
    } else {
      const top = 90;
      const bottom = window.innerHeight - 120;
      const d = l.cy < top ? -(top - l.cy) : l.cy > bottom ? l.cy - bottom : 0;
      if (d) {
        const y = window.scrollY;
        window.scrollBy(0, Math.max(-16, Math.min(16, d * 0.25)));
        moved = window.scrollY !== y;
      }
    }
    if (moved) {
      place();
      hit();
    }
    l.raf = requestAnimationFrame(edgeScroll);
  };

  /* --------------------------------------------------------------- the finger */
  const lift = (id: string) => {
    const l = live.current;
    if (!l || l.id !== id) return;
    l.sink?.cancel();
    measureAll();
    const s = slots.current.get(id);
    if (!s) return;
    l.active = true;
    l.start = rel(l.cx, l.cy);
    l.slot0 = s;
    outers.current.get(id)?.setPointerCapture?.(l.pointer);
    const el = inners.current.get(id);
    if (el) {
      el.style.transition = `transform 0.18s ${EASE}`;
      el.style.transform = `translate3d(0, 0, 0) scale(${LIFT})`;
      setTimeout(() => {
        if (live.current?.id === id) el.style.transition = "none";
      }, 180);
    }
    haptic("light");
    setLifted(id);
    l.raf = requestAnimationFrame(edgeScroll);
  };

  const down = (e: React.PointerEvent, id: string) => {
    if (!enabled || e.button > 0 || live.current) return;
    const t = e.target as Element;
    if (t.closest("[data-nodrag]") || t.closest("[data-hold]")) return;
    const el = inners.current.get(id);
    live.current = {
      id,
      pointer: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      cx: e.clientX,
      cy: e.clientY,
      active: false,
      moved: false,
      start: { x: 0, y: 0 },
      slot0: { x: 0, y: 0, w: 0, h: 0 },
      // The held item sinks a little while the finger waits: the hold is felt, not guessed.
      sink: el?.animate([{ transform: "scale(1)" }, { transform: "scale(0.97)" }], { duration: holdMs, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "forwards" }),
      timer: setTimeout(() => lift(id), holdMs),
    };
  };

  const move = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l || e.pointerId !== l.pointer) return;
    l.cx = e.clientX;
    l.cy = e.clientY;
    if (!l.active) {
      // Moving before the hold ends is a scroll or a swipe, not a drag.
      if (Math.hypot(e.clientX - l.x0, e.clientY - l.y0) > 8) cancelHold();
      return;
    }
    if (!l.moved && Math.hypot(e.clientX - l.x0, e.clientY - l.y0) > 6) l.moved = true;
    place();
    hit();
  };

  const cancelHold = () => {
    const l = live.current;
    if (!l) return;
    clearTimeout(l.timer);
    if (l.sink) {
      l.sink.reverse();
      l.sink.onfinish = () => l.sink?.cancel();
    }
    live.current = null;
  };

  const up = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l || e.pointerId !== l.pointer) return;
    if (!l.active) return cancelHold();
    if (l.raf) cancelAnimationFrame(l.raf);
    swallow.current = true;
    setTimeout(() => (swallow.current = false), 350);
    const el = inners.current.get(l.id);
    const final = [...order];
    const changed = final.join("|") !== ids;
    // Settle: from under the finger into the slot.
    if (el) {
      const from = el.style.transform;
      el.style.transform = "";
      el.style.transition = "";
      el.animate([{ transform: from }, { transform: "translate3d(0, 0, 0) scale(1)" }], { duration: 280, easing: EASE });
    }
    const id = l.id;
    const out = outers.current.get(id);
    live.current = null;
    setLifted(null);
    if (changed) {
      haptic("success");
      onReorder(final.map((k) => byId.get(k)!).filter(Boolean));
    } else if (!l.moved && actions && out) {
      setMenu({ id, rect: out.getBoundingClientRect() });
    }
  };

  const cancel = () => {
    const l = live.current;
    if (!l) return;
    if (!l.active) return cancelHold();
    if (l.raf) cancelAnimationFrame(l.raf);
    const el = inners.current.get(l.id);
    if (el) {
      el.style.transform = "";
      el.style.transition = "";
    }
    live.current = null;
    setLifted(null);
    setOrder(ids.split("|").filter(Boolean));
  };

  const menuItem = menu ? byId.get(menu.id) : undefined;

  return (
    <>
      <div ref={box} className={className}>
        {shown.map((it) => {
          const up_ = lifted === it.id;
          return (
            <div
              key={it.id}
              ref={(el) => {
                if (el) outers.current.set(it.id, el);
                else outers.current.delete(it.id);
              }}
              onPointerDown={(e) => down(e, it.id)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={cancel}
              onContextMenu={(e) => e.preventDefault()}
              onClickCapture={(e) => {
                if (!swallow.current) return;
                e.preventDefault();
                e.stopPropagation();
              }}
              className={`relative min-w-0 [-webkit-touch-callout:none] ${itemClassName?.(it) ?? ""}`}
              style={{ zIndex: up_ ? 30 : undefined, touchAction: up_ ? "none" : undefined }}
            >
              <div
                ref={(el) => {
                  if (el) inners.current.set(it.id, el);
                  else inners.current.delete(it.id);
                }}
                className={`h-full will-change-transform ${up_ ? "rearrange-lifted select-none" : ""}`}
              >
                {nodes.get(it.id)}
              </div>
            </div>
          );
        })}
        {after}
      </div>
      {menu && menuItem && actions && <ItemMenu rect={menu.rect} actions={actions(menuItem)} onClose={() => setMenu(null)} />}
    </>
  );
}

/** The small menu of one held item, next to it, like a phone's long-press menu. */
function ItemMenu({ rect, actions, onClose }: { rect: DOMRect; actions: RearrangeAction[]; onClose: () => void }) {
  const W = 232;
  const H = actions.length * 48 + 12;
  const left = Math.max(12, Math.min(window.innerWidth - W - 12, rect.left + rect.width / 2 - W / 2));
  const below = rect.bottom + 10 + H < window.innerHeight - 90;
  const top = below ? Math.min(rect.bottom + 10, window.innerHeight - H - 12) : Math.max(12, rect.top - H - 10);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    window.addEventListener("scroll", onClose, { passive: true });
    return () => {
      window.removeEventListener("keydown", k);
      window.removeEventListener("scroll", onClose);
    };
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[90]" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="menu"
        className="absolute animate-[more-in_0.22s_cubic-bezier(0.22,1,0.36,1)] overflow-hidden rounded-[20px] bg-g-bg p-1.5 shadow-[0_18px_50px_-12px_rgba(11,11,15,0.45)] ring-1 ring-black/5 [[data-scheme=dark]_&]:ring-white/10"
        style={{ left, top, width: W, transformOrigin: below ? "top center" : "bottom center" }}
      >
        {actions.map((a) => (
          <button
            key={a.label}
            role="menuitem"
            type="button"
            onClick={() => {
              haptic("light");
              onClose();
              a.onClick();
            }}
            className={`press flex h-12 w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-semibold ${a.danger ? "text-g-orange" : "text-g-ink"}`}
          >
            <a.icon size={18} strokeWidth={2} className={a.danger ? "shrink-0" : "shrink-0 text-g-muted"} />
            <span className="truncate">{a.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
