import { printersStore, type PrintJob, type PrinterDef } from "../demo-settings";
import type { PrintDoc } from "./doc";
import { sendTo, type Driver, type PrintResult } from "./drivers";
import { renderRaster } from "./render";

/*
 * The one call the apps use: print(job, doc). It finds the venue printers that
 * take this job, renders the slip once per paper width and sends it through
 * each printer's driver. Kitchen and bar tickets beep. If no printer takes the
 * job, or every printer fails, the browser's print dialog is the fallback so
 * nothing is lost.
 */

export type { PrintDoc, PrintLine } from "./doc";
export { text, rule, gap } from "./doc";
export type { Driver, PrintResult } from "./drivers";
export { pairUsb, webUsbSupported } from "./drivers";

/** The driver a printer uses: set by the admin, or picked from how it is connected. */
export function driverOf(p: PrinterDef): Driver {
  if (p.driver) return p.driver;
  if (p.conn === "usb") return "webusb";
  if (p.conn === "bt") return "rawbt";
  return "epos";
}

const LOUD: PrintJob[] = ["hot", "cold", "bar"];

/** Prints on one printer. */
export async function printOn(p: PrinterDef, doc: PrintDoc, job?: PrintJob): Promise<PrintResult> {
  const { raster, canvas } = await renderRaster(doc, p.width);
  const opts = { cut: true, beep: !!job && LOUD.includes(job), copies: p.copies };
  return sendTo(driverOf(p), { address: p.address, paper: p.width, raster, canvas, opts });
}

/** Prints a job on every printer that takes it; falls back to the print dialog. */
export async function print(job: PrintJob, doc: PrintDoc): Promise<PrintResult[]> {
  const targets = printersStore.get().filter((p) => p.jobs.includes(job) && p.status !== "offline");
  const results = await Promise.all(targets.map((p) => printOn(p, doc, job)));
  if (!results.some((r) => r.ok)) {
    const { raster, canvas } = await renderRaster(doc, 80);
    results.push(await sendTo("browser", { address: "", paper: 80, raster, canvas, opts: {} }));
  }
  return results;
}

/** A slip that shows the printer works and how it is set up. */
export function testPage(p: PrinterDef, venue = "yanyin"): PrintDoc {
  const now = new Date();
  return {
    title: "Test page",
    sub: `${p.name} · ${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
    lines: [
      { t: "text", l: "Driver", r: driverOf(p) },
      { t: "text", l: "Paper", r: `${p.width} mm` },
      { t: "text", l: "Address", r: p.address || "—" },
      { t: "rule" },
      { t: "text", l: "Tiếng Việt: Phở bò, cà phê sữa đá", size: "m" },
      { t: "text", l: "Русский: Плов, лагман, шашлык", size: "m" },
      { t: "text", l: "English: Lamb shashlik × 2", size: "m" },
      { t: "rule" },
      { t: "text", l: "Big kitchen text", size: "xl", bold: true, center: true },
    ],
    footer: `${venue} · yanyin`,
  };
}
export { kitchenTicket, preCheck } from "./slips";
