"use client";

import { EyeOff, SlidersHorizontal } from "lucide-react";
import { useState, type ReactNode } from "react";
import { haptic } from "@/lib/haptics";
import { useTr } from "@/components/crew/prefs";
import { BlockLayoutPage, type Block } from "./BlockLayout";
import { Rearrange } from "./Rearrange";

/*
 * A screen of blocks the person arranges in place, like a phone home screen:
 * hold ONE block, only it lifts; drag it and the others glide aside; let go
 * and it stays there. Hold and let go without moving: a small menu (hide it,
 * customize the screen). The button under the blocks opens the full list
 * (show, hide, order, reset). One component for every role's screens; the
 * layout itself comes from useBlockLayout (saved per device).
 */

export type BlockLabels<T extends string> = Record<T, { label: string; hint: string }>;

export function EditableBlocks<T extends string>({
  layout,
  fallback,
  onChange,
  blocks,
  labels,
  title,
  className = "",
  itemClassName,
}: {
  layout: Block<T>[];
  fallback: Block<T>[];
  onChange: (l: Block<T>[]) => void;
  /** What each block shows; a block with no content is skipped. */
  blocks: Partial<Record<T, ReactNode>>;
  /** Names in English; translated here. */
  labels: BlockLabels<T>;
  /** The screen's name, for the list page. */
  title: string;
  /** The container (a grid on wide screens, for example). */
  className?: string;
  itemClassName?: (id: T) => string;
}) {
  const tr = useTr();
  const [list, setList] = useState(false);
  const visible = layout.filter((b) => b.on && blocks[b.id]);
  const translated = Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, { label: tr((v as { label: string }).label), hint: tr((v as { hint: string }).hint) }])) as BlockLabels<T>;
  return (
    <>
      <Rearrange
        items={visible}
        className={className}
        itemClassName={itemClassName ? (b) => itemClassName(b.id) : undefined}
        onReorder={(vis) => onChange([...vis, ...layout.filter((b) => !vis.some((v) => v.id === b.id))])}
        actions={(b) => [
          { label: tr("Hide “{name}”", { name: translated[b.id].label }), icon: EyeOff, onClick: () => onChange(layout.map((x) => (x.id === b.id ? { ...x, on: false } : x))) },
          { label: tr("Customize the screen"), icon: SlidersHorizontal, onClick: () => setList(true) },
        ]}
        render={(b) => blocks[b.id]}
      />

      <button
        onClick={() => {
          haptic("light");
          setList(true);
        }}
        className="press mx-auto mt-12 flex h-12 items-center gap-2 rounded-full bg-g-fill px-5 text-[15px] font-semibold"
      >
        <SlidersHorizontal size={17} strokeWidth={2} /> {tr("Customize the screen")}
      </button>

      {list && (
        <BlockLayoutPage
          title={title}
          hint={tr("Choose what this screen shows and drag blocks into your order. You can also hold any block on the screen and move it right there.")}
          labels={translated}
          layout={layout.filter((b) => blocks[b.id])}
          fallback={fallback.filter((b) => blocks[b.id])}
          onChange={(own) => onChange([...own, ...layout.filter((b) => !blocks[b.id])])}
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
