import { describe, it, expect } from "vitest";
import { simulateStagingBalances } from "@/lib/reconciliation/balance-simulator";
import type { CandidateTransaction } from "@/lib/reconciliation/transfer-detector";

const makeTx = (
  overrides: Partial<CandidateTransaction> & { id: string }
): CandidateTransaction => ({
  sourceWalletName: "BCA (Baim)",
  amountCents: 100_000_00,
  type: "EXPENSE",
  date: "2026-09-01",
  time: "10:00:00",
  description: "Test Tx",
  ...overrides,
});

describe("simulateStagingBalances", () => {
  it("calculates chronological running balance per wallet regardless of input order", () => {
    const txs: CandidateTransaction[] = [
      // Out of chronological order (newest first)
      makeTx({
        id: "tx-3",
        date: "2026-09-03",
        time: "09:00:00",
        type: "TRANSFER",
        amountCents: 200_00, // -200
      }),
      makeTx({
        id: "tx-1",
        date: "2026-09-01",
        time: "08:00:00",
        type: "INCOME",
        amountCents: 500_00, // +500
      }),
      makeTx({
        id: "tx-2",
        date: "2026-09-02",
        time: "12:00:00",
        type: "EXPENSE",
        amountCents: 150_00, // -150
      }),
    ];

    const result = simulateStagingBalances({
      transactions: txs,
      selectedRowIds: ["tx-1", "tx-2", "tx-3"],
      startingBalancesCents: { "bca (baim)": 1_000_00 },
    });

    // Chronological: 1000 + 500 = 1500 -> 1500 - 150 = 1350 -> 1350 - 200 = 1150
    expect(result.rowBalances["tx-1"]).toEqual({
      balanceAfterCents: 1_500_00,
      deltaCents: 500_00,
      applied: true,
    });
    expect(result.rowBalances["tx-2"]).toEqual({
      balanceAfterCents: 1_350_00,
      deltaCents: -150_00,
      applied: true,
    });
    expect(result.rowBalances["tx-3"]).toEqual({
      balanceAfterCents: 1_150_00,
      deltaCents: -200_00,
      applied: true,
    });

    expect(result.walletSummaries).toEqual([
      {
        walletName: "BCA (Baim)",
        startingBalanceCents: 1_000_00,
        projectedBalanceCents: 1_150_00,
        netChangeCents: 150_00,
        selectedCount: 3,
      },
    ]);
  });

  it("excludes unselected rows from modifying running balance", () => {
    const txs: CandidateTransaction[] = [
      makeTx({ id: "tx-1", date: "2026-09-01", type: "INCOME", amountCents: 500_00 }),
      makeTx({ id: "tx-2", date: "2026-09-02", type: "EXPENSE", amountCents: 300_00, isDuplicate: true }),
      makeTx({ id: "tx-3", date: "2026-09-03", type: "EXPENSE", amountCents: 100_00 }),
    ];

    const result = simulateStagingBalances({
      transactions: txs,
      selectedRowIds: ["tx-1", "tx-3"],
      startingBalancesCents: { "bca (baim)": 1_000_00 },
    });

    expect(result.rowBalances["tx-1"].balanceAfterCents).toBe(1_500_00);
    expect(result.rowBalances["tx-2"]).toEqual({
      balanceAfterCents: 1_500_00,
      deltaCents: 0,
      applied: false,
    });
    expect(result.rowBalances["tx-3"].balanceAfterCents).toBe(1_400_00);
    expect(result.walletSummaries[0].projectedBalanceCents).toBe(1_400_00);
    expect(result.walletSummaries[0].selectedCount).toBe(2);
  });

  it("isolates running balances across multiple wallets", () => {
    const txs: CandidateTransaction[] = [
      makeTx({ id: "bca-1", sourceWalletName: "BCA (Baim)", date: "2026-09-01", type: "EXPENSE", amountCents: 100_00 }),
      makeTx({ id: "dana-1", sourceWalletName: "DANA (Baim)", date: "2026-09-01", type: "INCOME", amountCents: 250_00 }),
    ];

    const result = simulateStagingBalances({
      transactions: txs,
      selectedRowIds: ["bca-1", "dana-1"],
      startingBalancesCents: {
        "bca (baim)": 2_000_00,
        "dana (baim)": 500_00,
      },
    });

    expect(result.rowBalances["bca-1"].balanceAfterCents).toBe(1_900_00);
    expect(result.rowBalances["dana-1"].balanceAfterCents).toBe(750_00);
    expect(result.walletSummaries).toHaveLength(2);
  });

  it("uses original array order as tie-breaker when date and time match", () => {
    const txs: CandidateTransaction[] = [
      makeTx({ id: "a", date: "2026-09-01", time: null, type: "INCOME", amountCents: 200_00 }),
      makeTx({ id: "b", date: "2026-09-01", time: null, type: "EXPENSE", amountCents: 50_00 }),
    ];

    const result = simulateStagingBalances({
      transactions: txs,
      selectedRowIds: ["a", "b"],
      startingBalancesCents: { "bca (baim)": 0 },
    });

    expect(result.rowBalances["a"].balanceAfterCents).toBe(200_00);
    expect(result.rowBalances["b"].balanceAfterCents).toBe(150_00);
  });

  it("credits target wallet on inbound TRANSFER and filters summary to focusWalletName (Blu BCA Oktober 2026)", () => {
    const txs: CandidateTransaction[] = [
      makeTx({
        id: "oct-1",
        date: "2026-10-01",
        time: null,
        sourceWalletName: "Dana (Baim)",
        targetWalletName: "Blu BCA (Baim)",
        type: "TRANSFER",
        amountCents: 20_800_00,
        description: "Dana Masuk dari DANA",
      }),
      makeTx({
        id: "oct-2",
        date: "2026-10-05",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "EXPENSE",
        amountCents: 7_480_00,
        description: "K24 Wadungasri",
      }),
      makeTx({
        id: "oct-3",
        date: "2026-10-07",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "EXPENSE",
        amountCents: 5_000_000_00,
        description: "Topup Floq",
      }),
      makeTx({
        id: "oct-4",
        date: "2026-10-10",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        targetWalletName: "BCA (Baim)",
        type: "TRANSFER",
        amountCents: 50_000_00,
        description: "Transfer ke BCA",
      }),
      makeTx({
        id: "oct-5",
        date: "2026-10-11",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "INCOME",
        amountCents: 150_000_00,
        description: "Dana Masuk Nafia",
      }),
      makeTx({
        id: "oct-6",
        date: "2026-10-11",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "EXPENSE",
        amountCents: 150_000_00,
        description: "SPBU 5460121",
      }),
      makeTx({
        id: "oct-7",
        date: "2026-10-24",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "INCOME",
        amountCents: 200_000_00,
        description: "Dana Masuk Nafia",
      }),
      makeTx({
        id: "oct-8",
        date: "2026-10-26",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "EXPENSE",
        amountCents: 100_000_00,
        description: "SPBU Rest Area",
      }),
      makeTx({
        id: "oct-9",
        date: "2026-10-31",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "INCOME",
        amountCents: 492_36,
        description: "Bunga",
      }),
      makeTx({
        id: "oct-10",
        date: "2026-10-31",
        time: null,
        sourceWalletName: "Blu BCA (Baim)",
        type: "EXPENSE",
        amountCents: 98_47,
        description: "Pajak Bunga",
      }),
    ];

    const result = simulateStagingBalances({
      transactions: txs,
      selectedRowIds: txs.map((t) => t.id),
      startingBalancesCents: {
        "blu bca (baim)": 5_180_850_48,
        "dana (baim)": 365_000_00,
        "bca (baim)": 111_500_25,
      },
      focusWalletName: "Blu BCA (Baim)",
    });

    expect(result.rowBalances["oct-1"]).toEqual({
      balanceAfterCents: 5_201_650_48,
      deltaCents: 20_800_00,
      applied: true,
    });
    expect(result.rowBalances["oct-4"]).toEqual({
      balanceAfterCents: 144_170_48,
      deltaCents: -50_000_00,
      applied: true,
    });
    expect(result.rowBalances["oct-10"]).toEqual({
      balanceAfterCents: 244_564_37,
      deltaCents: -98_47,
      applied: true,
    });

    expect(result.walletSummaries).toEqual([
      {
        walletName: "Blu BCA (Baim)",
        startingBalanceCents: 5_180_850_48,
        projectedBalanceCents: 244_564_37,
        netChangeCents: -4_936_286_11,
        selectedCount: 10,
      },
    ]);
  });

  it("updates both source and target wallet balances on a two-sided TRANSFER without focusWalletName", () => {
    const txs: CandidateTransaction[] = [
      makeTx({
        id: "tr-1",
        date: "2026-10-10",
        sourceWalletName: "Blu BCA (Baim)",
        targetWalletName: "BCA (Baim)",
        type: "TRANSFER",
        amountCents: 50_000_00,
      }),
    ];

    const result = simulateStagingBalances({
      transactions: txs,
      selectedRowIds: ["tr-1"],
      startingBalancesCents: {
        "blu bca (baim)": 200_000_00,
        "bca (baim)": 100_000_00,
      },
    });

    expect(result.walletSummaries).toEqual([
      {
        walletName: "Blu BCA (Baim)",
        startingBalanceCents: 200_000_00,
        projectedBalanceCents: 150_000_00,
        netChangeCents: -50_000_00,
        selectedCount: 1,
      },
      {
        walletName: "BCA (Baim)",
        startingBalanceCents: 100_000_00,
        projectedBalanceCents: 150_000_00,
        netChangeCents: 50_000_00,
        selectedCount: 1,
      },
    ]);
  });
});
