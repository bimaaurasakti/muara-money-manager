import { describe, it, expect } from "vitest";
import { buildContinuousMonths } from "@/lib/transactions/month-range";

describe("buildContinuousMonths", () => {
  it("fills missing empty months between earliest transaction month and current month", () => {
    const result = buildContinuousMonths(["2026-09", "2026-08"], "2026-12");
    expect(result).toEqual([
      "2026-12",
      "2026-11",
      "2026-10",
      "2026-09",
      "2026-08",
    ]);
  });

  it("handles cross-year ranges continuously in descending order", () => {
    const result = buildContinuousMonths(["2025-11", "2026-01"], "2026-02");
    expect(result).toEqual([
      "2026-02",
      "2026-01",
      "2025-12",
      "2025-11",
    ]);
  });

  it("returns only currentYM when no transaction months exist", () => {
    const result = buildContinuousMonths([], "2026-12");
    expect(result).toEqual(["2026-12"]);
  });

  it("includes future transaction months if any exist beyond currentYM", () => {
    const result = buildContinuousMonths(["2026-11", "2027-01"], "2026-12");
    expect(result).toEqual([
      "2027-01",
      "2026-12",
      "2026-11",
    ]);
  });
});
