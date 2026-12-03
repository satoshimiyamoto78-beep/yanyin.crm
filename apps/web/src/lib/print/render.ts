import type { PrintDoc, PrintLine } from "./doc";
import { greyFromRgba, toRaster, type Raster } from "./escpos";

/*
 * Draws a PrintDoc on a canvas at the printer's dot width (80 mm paper =
 * 576 dots, 58 mm = 384) with the app font, so every language prints. The
 * canvas is also the on-screen preview.
 */

export const DOTS: Record<58 | 80, number> = { 58: 384, 80: 576 };
const FONT = 'Onest, "Noto Sans", system-ui, sans-serif';
const SIZE = { s: 20, m: 24, l: 30, xl: 40 } as const;

function wrap(ctx: CanvasRenderingContext2D, s: string, max: number): string[] {
  const out: string[] = [];
  for (const para of s.split("\n")) {
    let cur = "";
    for (const w of para.split(" ")) {
      const next = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(next).width <= max || !cur) cur = next;
      else {
        out.push(cur);
        cur = w;
      }
    }
    out.push(cur);
  }
  return out;
}

/** Lays out and draws the doc; with `measure` only returns the height. */
function draw(ctx: CanvasRenderingContext2D, doc: PrintDoc, width: number, paint: boolean): number {
  const pad = 8;
  const inner = width - pad * 2;
  let y = 6;
  const font = (px: number, bold = false) => (ctx.font = `${bold ? 700 : 500} ${px}px ${FONT}`);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";
  const center = (l: string) => {
    ctx.textAlign = "center";
    ctx.fillText(l, width / 2, y);
  };
  if (doc.flag) {
    font(SIZE.m, true);
    if (paint) {
      ctx.fillRect(0, y, width, 40);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText(doc.flag, width / 2, y + 8);
      ctx.fillStyle = "#000";
    }
    y += 48;
  }
  font(SIZE.xl, true);
  for (const l of wrap(ctx, doc.title, inner)) {
    if (paint) center(l);
    y += SIZE.xl + 6;
  }
  if (doc.sub) {
    font(SIZE.s);
    for (const l of wrap(ctx, doc.sub, inner)) {
      if (paint) center(l);
      y += SIZE.s + 6;
    }
  }
  y += 6;
  const line = (ln: PrintLine) => {
    if (ln.t === "gap") return void (y += ln.h ?? 8);
    if (ln.t === "rule") {
      if (paint) {
        ctx.beginPath();
        ctx.setLineDash(ln.dashed ? [8, 6] : []);
        ctx.lineWidth = 2;
        ctx.moveTo(pad, y + 6);
        ctx.lineTo(width - pad, y + 6);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      return void (y += 14);
    }
    const px = SIZE[ln.size ?? "m"];
    font(px, ln.bold);
    const rw = ln.r ? ctx.measureText(ln.r).width + 16 : 0;
    const rows = wrap(ctx, ln.l, inner - rw);
    rows.forEach((row, k) => {
      if (paint) {
        ctx.textAlign = ln.center ? "center" : "left";
        ctx.fillText(row, ln.center ? width / 2 : pad, y);
        if (k === 0 && ln.r) {
          ctx.textAlign = "right";
          ctx.fillText(ln.r, width - pad, y);
        }
      }
      y += px + 6;
    });
  };
  doc.lines.forEach(line);
  if (doc.footer) {
    y += 8;
    font(SIZE.s);
    for (const l of wrap(ctx, doc.footer, inner)) {
      if (paint) center(l);
      y += SIZE.s + 6;
    }
  }
  return Math.ceil(y + 10);
}

/** The doc drawn on a white canvas `width` dots wide. */
export function renderCanvas(doc: PrintDoc, width: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = 10;
  const h = draw(c.getContext("2d")!, doc, width, false);
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, h);
  draw(ctx, doc, width, true);
  return c;
}

/** The doc as a 1-bit raster for ESC/POS or ePOS. */
export async function renderRaster(doc: PrintDoc, paper: 58 | 80): Promise<{ raster: Raster; canvas: HTMLCanvasElement }> {
  // Make sure the app font is loaded before drawing, or the first print falls back to a system font.
  try {
    await document.fonts.load(`700 24px ${FONT}`);
  } catch {
    /* draw with what is there */
  }
  const width = DOTS[paper];
  const canvas = renderCanvas(doc, width);
  const px = canvas.getContext("2d")!.getImageData(0, 0, width, canvas.height).data;
  return { raster: toRaster(greyFromRgba(px), width, canvas.height, 150), canvas };
}
