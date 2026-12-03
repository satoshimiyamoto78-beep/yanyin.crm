/*
 * ESC/POS bytes for a 1-bit picture (docs/14 §3: we print tickets as images,
 * so Vietnamese and Cyrillic come out right on every printer, whatever its
 * code pages). Pure functions, no browser APIs: testable anywhere.
 */

/** A 1-bit picture: rows of `bytesPerRow` bytes, the high bit is the left dot, 1 = black. */
export type Raster = { width: number; height: number; bytesPerRow: number; bits: Uint8Array };

/** Packs grey pixels (0 black … 255 white, row by row) into a raster with Floyd–Steinberg dithering. */
export function toRaster(grey: Uint8ClampedArray | number[], width: number, height: number, threshold = 128): Raster {
  const bytesPerRow = Math.ceil(width / 8);
  const bits = new Uint8Array(bytesPerRow * height);
  const err = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) err[i] = grey[i]!;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = err[i]!;
      const black = old < threshold;
      if (black) bits[y * bytesPerRow + (x >> 3)]! |= 0x80 >> (x & 7);
      const e = old - (black ? 0 : 255);
      if (x + 1 < width) err[i + 1]! += (e * 7) / 16;
      if (y + 1 < height) {
        if (x > 0) err[i + width - 1]! += (e * 3) / 16;
        err[i + width]! += (e * 5) / 16;
        if (x + 1 < width) err[i + width + 1]! += e / 16;
      }
    }
  return { width, height, bytesPerRow, bits };
}

/** Grey values from RGBA canvas pixels (transparent counts as white paper). */
export function greyFromRgba(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    const a = rgba[i + 3]! / 255;
    const lum = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
    out[j] = Math.round(lum * a + 255 * (1 - a));
  }
  return out;
}

/** Rows sent per GS v 0 command; cheap printers have small buffers. */
const BAND = 128;

/**
 * The whole job: reset, the picture in bands, paper feed, optional beep
 * (kitchen), partial cut. `copies` repeats the picture with a cut after each.
 */
export function escposJob(r: Raster, o: { cut?: boolean; beep?: boolean; copies?: number } = {}): Uint8Array {
  const parts: number[][] = [[0x1b, 0x40]]; // ESC @ — reset
  if (o.beep) parts.push([0x1b, 0x42, 3, 2]); // ESC B n t — 3 beeps (Xprinter, Epson with buzzer)
  const copies = Math.max(1, Math.min(5, o.copies ?? 1));
  for (let c = 0; c < copies; c++) {
    for (let y = 0; y < r.height; y += BAND) {
      const h = Math.min(BAND, r.height - y);
      const head = [0x1d, 0x76, 0x30, 0x00, r.bytesPerRow & 0xff, r.bytesPerRow >> 8, h & 0xff, h >> 8]; // GS v 0
      parts.push(head, Array.from(r.bits.subarray(y * r.bytesPerRow, (y + h) * r.bytesPerRow)));
    }
    parts.push([0x1b, 0x64, 4]); // ESC d 4 — feed past the cutter
    if (o.cut !== false) parts.push([0x1d, 0x56, 0x42, 0x00]); // GS V B 0 — partial cut
  }
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let k = 0;
  for (const p of parts) {
    out.set(p, k);
    k += p.length;
  }
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
