import { describe, expect, it } from "vitest";
import { currencyDigits, formatMoney, moneyInput, parseMoney } from "../src/money";

describe("any currency (ADR-038)", () => {
  it("keeps dong whole and dollars in cents", () => {
    expect(currencyDigits("VND")).toBe(0);
    expect(currencyDigits("USD")).toBe(2);
    expect(formatMoney(180000, "VND")).toBe("180,000 ₫");
    expect(formatMoney(1250, "USD")).toBe("$12.50");
    expect(formatMoney(8800, "CNY")).toBe("¥88.00");
  });
  it("parses what people type", () => {
    expect(parseMoney("12.5", "USD")).toBe(1250);
    expect(parseMoney("1,234.56", "EUR")).toBe(123456);
    expect(parseMoney("180 000", "VND")).toBe(180000);
    expect(moneyInput(1250, "USD")).toBe("12.50");
    expect(moneyInput(180000, "VND")).toBe("180,000");
  });
});
