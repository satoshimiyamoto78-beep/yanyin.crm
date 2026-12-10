import { describe, expect, it } from "vitest";
import { buildEInvoice, taxCodeOk } from "../src/einvoice";

const seller = { name: "SAMARKAND CO., LTD", taxCode: "0401234567" };

describe("einvoice", () => {
  it("checks tax codes", () => {
    expect(taxCodeOk("0401234567")).toBe(true);
    expect(taxCodeOk("0401234567-001")).toBe(true);
    expect(taxCodeOk("012345678901")).toBe(true);
    expect(taxCodeOk("12345")).toBe(false);
  });

  it("takes VAT out of paid prices and groups by rate", () => {
    const d = buildEInvoice({
      ref: "o1",
      seller,
      pricesIncludeVat: true,
      lines: [
        { name: "Plov", qty: 2, unitPrice: 108000, vatRate: 8 },
        { name: "Beer", qty: 1, unitPrice: 55000, vatRate: 10 },
      ],
    });
    expect(d.total).toBe(271000);
    expect(d.byRate.map((r) => r.rate)).toEqual([8, 10]);
    expect(d.byRate[0]).toEqual({ rate: 8, base: 200000, vat: 16000 });
    expect(d.kind).toBe("pos");
  });

  it("adds VAT on net prices and marks company invoices", () => {
    const d = buildEInvoice({
      ref: "o2",
      seller,
      buyer: { name: "ACME", taxCode: "0312345678", email: "a@acme.vn" },
      lines: [{ name: "Set", qty: 1, unitPrice: 100000, vatRate: 10 }],
    });
    expect(d.vat).toBe(10000);
    expect(d.total).toBe(110000);
    expect(d.kind).toBe("vat");
  });

  it("refuses unknown rates and bad codes", () => {
    expect(() => buildEInvoice({ ref: "x", seller, lines: [{ name: "a", qty: 1, unitPrice: 1, vatRate: 7 }] })).toThrow();
    expect(() => buildEInvoice({ ref: "x", seller: { name: "a", taxCode: "1" }, lines: [] })).toThrow();
  });
});
