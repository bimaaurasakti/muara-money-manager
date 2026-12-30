import { describe, it, expect, vi } from "vitest";
import {
  isTransientNetworkError,
  isReadOnlySql,
  withTransientRetry,
} from "@/db/retry";

describe("db/retry", () => {
  it("detects transient network errors including nested cause codes", () => {
    expect(isTransientNetworkError(new TypeError("fetch failed"))).toBe(true);

    const connectTimeoutErr = Object.assign(new TypeError("fetch failed"), {
      cause: { code: "UND_ERR_CONNECT_TIMEOUT" },
    });
    expect(isTransientNetworkError(connectTimeoutErr)).toBe(true);

    const resetErr = { cause: { code: "ECONNRESET" } };
    expect(isTransientNetworkError(resetErr)).toBe(true);

    expect(isTransientNetworkError(new Error("socket hang up"))).toBe(true);
  });

  it("does not classify SQL or domain errors as transient network errors", () => {
    expect(isTransientNetworkError(new Error("SQLITE_CONSTRAINT: UNIQUE constraint failed"))).toBe(false);
    expect(isTransientNetworkError(new Error("no such table: foo"))).toBe(false);
    expect(isTransientNetworkError(null)).toBe(false);
    expect(isTransientNetworkError(undefined)).toBe(false);
  });

  it("identifies read-only SQL statements safely", () => {
    expect(isReadOnlySql("SELECT * FROM accounts")).toBe(true);
    expect(isReadOnlySql("  with cte as (select 1) select * from cte")).toBe(true);
    expect(isReadOnlySql("PRAGMA table_info(accounts)")).toBe(true);
    expect(isReadOnlySql("EXPLAIN SELECT 1")).toBe(true);

    expect(isReadOnlySql("INSERT INTO import_batches VALUES (1)")).toBe(false);
    expect(isReadOnlySql("UPDATE accounts SET current_balance = 0")).toBe(false);
    expect(isReadOnlySql("DELETE FROM transactions WHERE id = '1'")).toBe(false);
    expect(isReadOnlySql("CREATE TABLE foo (id TEXT)")).toBe(false);
  });

  it("retries transient failures and succeeds on subsequent attempt", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce("ok");

    const result = await withTransientRetry(fn, { maxRetries: 2, baseDelayMs: 1 });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient errors", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new Error("SQLITE_CONSTRAINT: UNIQUE"));

    await expect(withTransientRetry(fn, { maxRetries: 2, baseDelayMs: 1 })).rejects.toThrow(
      "SQLITE_CONSTRAINT"
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("rethrows after exhausting maxRetries on persistent transient failures", async () => {
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(new TypeError("fetch failed"));

    await expect(withTransientRetry(fn, { maxRetries: 2, baseDelayMs: 1 })).rejects.toThrow(
      "fetch failed"
    );
    expect(fn).toHaveBeenCalledTimes(3); // 1 initial + 2 retries
  });
});
