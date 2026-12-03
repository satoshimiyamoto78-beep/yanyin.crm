"use client";

import { EyeOff, SlidersHorizontal } from "lucide-react";
import { useState, type ReactNode } from "react";
import { BlockLayoutPage, type Block } from "./BlockLayout";
import { Rearrange } from "./Rearrange";
import { STRIP_CLASS, StripSquare } from "./Strip";

/*
 * The quick strip arranged in place, like icons on a phone home screen: hold
 * ONE button, only it lifts; drag it and the others glide aside; let go and it
 * stays. Hold and let go without moving: hide it or customize the strip. The
 * Edit square at the end opens the full list (show, hide, order, reset).
 * Every role's strip uses this; the layout comes from useBlockLayout.
 */
export function ArrangeStrip<T extends string>({
  layout,
  fallback,
  onChange,
  tiles,
  big,
  labels,
  t,
  extra,
}: {
  layout: Block<T>[];
  fallback: Block<T>[];
  onChange: (l: Block<T>[]) => void;
  /** What each button shows; a button with no content is skipped. */
  tiles: Partial<Record<T, ReactNode>>;
  /** Buttons that span both rows of the strip. */
  big?: (id: T) => boolean;
  /** Already translated button names. */
  labels: Record<T, string>;
  /** Already translated words. */
  t: { edit: string; title: string; hint: string; hide: (name: string) => string; customize: string; done: string; reset: string; show: string; hideShort: string };
  /** Fixed buttons after the movable ones (before Edit). */
  extra?: ReactNode;
}) {
  const [list, setList] = useState(false);
  const visible = layout.filter((b) => b.on && tiles[b.id]);
  return (
    <>
      <Rearrange
        items={visible}
        className={STRIP_CLASS}
        itemClassName={(b) => (big?.(b.id) ? "row-span-2" : "")}
        onReorder={(vis) => onChange([...vis, ...layout.filter((b) => !vis.some((v) => v.id === b.id))])}
        actions={(b) => [
          { label: t.hide(labels[b.id]), icon: EyeOff, onClick: () => onChange(layout.map((x) => (x.id === b.id ? { ...x, on: false } : x))) },
          { label: t.customize, icon: SlidersHorizontal, onClick: () => setList(true) },
        ]}
        render={(b) => tiles[b.id]}
        after={
          <>
            {extra}
            <StripSquare icon={<SlidersHorizontal size={21} strokeWidth={1.9} />} label={t.edit} onClick={() => setList(true)} />
          </>
        }
      />
      {list && (
        <BlockLayoutPage
          title={t.title}
          hint={t.hint}
          labels={Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, { label: v as string, hint: "" }])) as Record<T, { label: string; hint: string }>}
          layout={layout.filter((b) => tiles[b.id])}
          fallback={fallback.filter((b) => tiles[b.id])}
          onChange={(own) => onChange([...own, ...layout.filter((b) => !tiles[b.id])])}
          onClose={() => setList(false)}
          done={t.done}
          reset={t.reset}
          showLabel={t.show}
          hideLabel={t.hideShort}
        />
      )}
    </>
  );
}

/** The strip's words in the person's language (tr is the app's translator). */
export function stripWords(tr: (s: string, v?: Record<string, string | number>) => string) {
  return {
    edit: tr("Edit"),
    title: tr("Quick buttons"),
    hint: tr("Choose which buttons the strip shows and drag them into your order. You can also hold any button on the screen and move it right there."),
    hide: (name: string) => tr("Hide “{name}”", { name }),
    customize: tr("Customize buttons"),
    done: tr("Done"),
    reset: tr("Reset to default"),
    show: tr("Show"),
    hideShort: tr("Hide"),
  };
}
