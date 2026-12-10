import { describe, expect, it } from "vitest";
import { cleanNote, crc16, validVietQr, vietQrPayload } from "../src/vietqr";

describe("vietqr", () => {
  it("crc16 matches the CCITT-FALSE check value", () => {
    expect(crc16("123456789")).toBe("29B1");
  });

  it("builds a dynamic payload with amount and note", () => {
    const p = vietQrPayload({ bin: "970436", account: "0071000123456", amount: 350000, note: "Bàn 12 / B4821" });
    expect(p.startsWith("000201010212")).toBe(true);
    expect(p).toContain("0010A000000727");
    expect(p).toContain("0006970436");
    expect(p).toContain("01130071000123456");
    expect(p).toContain("0208QRIBFTTA");
    expect(p).toContain("5303704");
    expect(p).toContain("5406350000");
    expect(p).toContain("5802VN");
    expect(p).toContain("BAN 12 B4821");
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });

  it("static payload has no amount", () => {
    const p = vietQrPayload({ bin: "970422", account: "123456789" });
    expect(p.startsWith("000201010211")).toBe(true);
    expect(p).not.toContain("5406");
  });

  it("rejects bad details", () => {
    expect(validVietQr({ bin: "97043", account: "123" })).toBe(false);
    expect(() => vietQrPayload({ bin: "x", account: "1" })).toThrow();
  });

  it("cleans notes", () => {
    expect(cleanNote("Đơn hàng số 5 — cảm ơn!")).toBe("DON HANG SO 5 CAM ON");
  });
});
