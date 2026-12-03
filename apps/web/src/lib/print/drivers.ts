import { escposJob, toBase64, type Raster } from "./escpos";

/*
 * How a picture reaches the paper (docs/14 §4). One renderer, four drivers:
 *  - epos:    Epson ePOS-Print over HTTPS straight from the browser (TM-m30III, TM-T82 LAN).
 *  - webusb:  a USB printer plugged into the tablet or Mac (Chrome/Edge; not Windows).
 *  - rawbt:   the RawBT app on an Android tablet bridges to Xprinter LAN/Bluetooth and Sunmi.
 *  - browser: the system print dialog; works everywhere, the last resort and the preview.
 */

export type Driver = "epos" | "webusb" | "rawbt" | "browser";
export type JobOpts = { cut?: boolean; beep?: boolean; copies?: number };
export type PrintResult = { ok: true; via: Driver } | { ok: false; via: Driver; error: string };

const fail = (via: Driver, error: string): PrintResult => ({ ok: false, via, error });

/* ---------- Epson ePOS-Print (XML over HTTP(S) to the printer) ---------- */

export function eposXml(r: Raster, o: JobOpts = {}): string {
  const img = `<image width="${r.width}" height="${r.height}" color="color_1" mode="mono">${toBase64(r.bits)}</image>`;
  const one = `${img}<feed line="3"/>${o.cut === false ? "" : '<cut type="feed"/>'}`;
  const body = Array.from({ length: Math.max(1, Math.min(5, o.copies ?? 1)) }, () => one).join("");
  const sound = o.beep ? '<sound pattern="pattern_a" repeat="2"/>' : "";
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
    `<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">${sound}${body}</epos-print>` +
    "</s:Body></s:Envelope>"
  );
}

/** The printer's ePOS endpoint; a bare IP gets https (an HTTPS page cannot call plain HTTP). */
export function eposUrl(address: string): string {
  const a = address.trim().replace(/\/+$/, "");
  const base = /^https?:\/\//.test(a) ? a : `https://${a}`;
  return `${base}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000`;
}

async function viaEpos(address: string, r: Raster, o: JobOpts): Promise<PrintResult> {
  if (!address.trim()) return fail("epos", "no address");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(eposUrl(address), {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", "If-Modified-Since": "Thu, 01 Jan 1970 00:00:00 GMT", SOAPAction: '""' },
      body: eposXml(r, o),
      signal: ctl.signal,
    });
    const xml = await res.text();
    if (/success="true"/.test(xml)) return { ok: true, via: "epos" };
    const code = /code="([^"]*)"/.exec(xml)?.[1];
    return fail("epos", code || `HTTP ${res.status}`);
  } catch (e) {
    // A certificate the tablet does not trust yet looks like a network error here.
    return fail("epos", e instanceof Error && e.name === "AbortError" ? "timeout" : "unreachable (open the printer address once and trust its certificate)");
  } finally {
    clearTimeout(t);
  }
}

/* ---------- WebUSB ---------- */

type UsbEndpoint = { endpointNumber: number; direction: "in" | "out"; type: string };
type UsbAlt = { interfaceClass: number; endpoints: UsbEndpoint[] };
type UsbDevice = {
  opened: boolean;
  configuration: { interfaces: { interfaceNumber: number; alternate: UsbAlt }[] } | null;
  open(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  transferOut(ep: number, data: BufferSource): Promise<unknown>;
  productName?: string;
};
type Usb = { getDevices(): Promise<UsbDevice[]>; requestDevice(o: { filters: { classCode?: number }[] }): Promise<UsbDevice> };
const usb = (): Usb | undefined => (typeof navigator !== "undefined" ? (navigator as unknown as { usb?: Usb }).usb : undefined);

export const webUsbSupported = () => !!usb();

/** Asks the person to pick a USB printer (needs a tap); remembered by the browser afterwards. */
export async function pairUsb(): Promise<string | null> {
  const u = usb();
  if (!u) return null;
  try {
    const d = await u.requestDevice({ filters: [{ classCode: 7 }] });
    return d.productName ?? "USB printer";
  } catch {
    return null;
  }
}

async function viaWebUsb(bytes: Uint8Array): Promise<PrintResult> {
  const u = usb();
  if (!u) return fail("webusb", "this browser has no WebUSB");
  const [d] = await u.getDevices();
  if (!d) return fail("webusb", "no paired USB printer");
  try {
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    const itf = d.configuration!.interfaces.find((i) => i.alternate.interfaceClass === 7) ?? d.configuration!.interfaces[0]!;
    const ep = itf.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
    if (!ep) return fail("webusb", "printer has no output endpoint");
    await d.claimInterface(itf.interfaceNumber).catch(() => undefined);
    for (let i = 0; i < bytes.length; i += 16384) await d.transferOut(ep.endpointNumber, bytes.slice(i, i + 16384));
    return { ok: true, via: "webusb" };
  } catch (e) {
    return fail("webusb", e instanceof Error ? e.message : "USB error");
  }
}

/* ---------- RawBT (Android bridge app) ---------- */

function viaRawBt(bytes: Uint8Array): PrintResult {
  if (typeof window === "undefined") return fail("rawbt", "no window");
  if (!/Android/i.test(navigator.userAgent)) return fail("rawbt", "RawBT runs on Android only");
  window.location.href = `rawbt:base64,${toBase64(bytes)}`;
  return { ok: true, via: "rawbt" };
}

/* ---------- Browser print dialog ---------- */

function viaBrowser(canvas: HTMLCanvasElement, paper: 58 | 80): PrintResult {
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(f);
  const doc = f.contentDocument!;
  doc.open();
  doc.write(
    `<!doctype html><html><head><style>@page{size:${paper}mm auto;margin:0}body{margin:0}img{width:${paper - 6}mm;display:block;margin:0 auto}</style></head><body><img src="${canvas.toDataURL("image/png")}"></body></html>`,
  );
  doc.close();
  const img = doc.querySelector("img")!;
  const go = () => {
    f.contentWindow?.focus();
    f.contentWindow?.print();
    setTimeout(() => f.remove(), 60_000);
  };
  if (img.complete) go();
  else img.onload = go;
  return { ok: true, via: "browser" };
}

/** Sends a rendered slip through one driver. */
export async function sendTo(driver: Driver, a: { address: string; paper: 58 | 80; raster: Raster; canvas: HTMLCanvasElement; opts: JobOpts }): Promise<PrintResult> {
  if (driver === "epos") return viaEpos(a.address, a.raster, a.opts);
  if (driver === "webusb") return viaWebUsb(escposJob(a.raster, a.opts));
  if (driver === "rawbt") return viaRawBt(escposJob(a.raster, a.opts));
  return viaBrowser(a.canvas, a.paper);
}
