import { describe, it, expect } from "vitest";
import { payPeriodStart, toLocalIso } from "./pay-period";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

describe("payPeriodStart", () => {
  it("falls back to the 1st with no pay day", () => {
    expect(toLocalIso(payPeriodStart(d(2026, 10, 9), null))).toBe("2026-10-01");
  });
  it("uses this month's payday once reached", () => {
    expect(toLocalIso(payPeriodStart(d(2026, 10, 27), 25))).toBe("2026-10-25");
    expect(toLocalIso(payPeriodStart(d(2026, 10, 25), 25))).toBe("2026-10-25");
  });
  it("uses last month's payday before it", () => {
    expect(toLocalIso(payPeriodStart(d(2026, 10, 9), 25))).toBe("2026-09-25");
  });
  it("crosses the year boundary", () => {
    expect(toLocalIso(payPeriodStart(d(2026, 1, 5), 25))).toBe("2025-12-25");
  });
  it("clamps day 31 in short months", () => {
    expect(toLocalIso(payPeriodStart(d(2026, 3, 5), 31))).toBe("2026-02-28");
    expect(toLocalIso(payPeriodStart(d(2026, 2, 28), 31))).toBe("2026-02-28");
  });
});
