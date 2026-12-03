import { describe, it, expect } from "vitest";
import { deduplicateDanaTransactions } from "@/lib/parser/file-preprocessor";
import { parseBcaPdfStatement } from "@/lib/parser/pdf-statement-parser";

describe("BCA September 2026 Ingestion Regression Fixes", () => {
  it("deduplicateDanaTransactions preserves opposite-type and timestamp-less transactions on the same date & amount", () => {
    const items = [
      {
        date: "2026-09-30",
        time: null,
        amountCents: 594500000,
        type: "INCOME" as const,
        description: "TRSF E-BANKING CR 3009/PYBCA/WS95051",
      },
      {
        date: "2026-09-30",
        time: null,
        amountCents: 594500000,
        type: "TRANSFER" as const,
        description: "TRSF E-BANKING DB 3009/FTFVA/WS95271 72345/DANA",
      },
    ];

    const result = deduplicateDanaTransactions(items);
    expect(result).toHaveLength(2);
    expect(result[0].type).toBe("INCOME");
    expect(result[1].type).toBe("TRANSFER");
  });

  it("deduplicateDanaTransactions still deduplicates same-minute same-type DANA split payment rows", () => {
    const items = [
      {
        date: "2026-09-12",
        time: "14:22:05",
        amountCents: 5000000,
        type: "EXPENSE" as const,
        description: "QRIS Payment Merchant",
      },
      {
        date: "2026-09-12",
        time: "14:22:10",
        amountCents: 5000000,
        type: "EXPENSE" as const,
        description: "Saldo DANA",
      },
    ];

    const result = deduplicateDanaTransactions(items);
    expect(result).toHaveLength(1);
  });

  it("parseBcaPdfStatement preserves transaction right before mixed-case page break and parses CR/DB 5.945.000 pair", () => {
    const sampleRawText = `
REKENING TAHAPAN XPRESI
NO. REKENING : 0501191549
NAMA : BIMA AURASAKTI ROCHMATULLAH
PERIODE : SEPTEMBER 2026
01/09 SALDO AWAL 17,184,094.22
14/09 BI-FAST CR
TANGGAL :13/09
BIF TRANSFER DR
501
Nafia Mufidah Fatc
50,000.00 809,000.22
Bersambung ke halaman berikut
-- 1 of 2 --
C A T A T A N :
R e k e n i n g i n i .
TANGGAL KETERANGAN CBG MUTASI SALDO
2 /2
30/09 TRSF E-BANKING CR 3009/PYBCA/WS95051 5,945,000.00
30/09 TRSF E-BANKING DB 3009/FTFVA/WS95271
72345/DANA
-
-
081261531480
5,945,000.00 DB 567,400.22
SALDO AWAL : 17,184,094.22
MUTASI CR : 7,205,000.00 7
MUTASI DB : 23,821,694.00 13
SALDO AKHIR : 567,400.22
`;

    const parsed = parseBcaPdfStatement(sampleRawText, "BCA (Baim)");
    expect(parsed.transactions).toHaveLength(3);
    expect(parsed.transactions[0]).toMatchObject({
      date: "2026-09-14",
      type: "INCOME",
      amountCents: 5000000,
    });
    expect(parsed.transactions[1]).toMatchObject({
      date: "2026-09-30",
      type: "INCOME",
      amountCents: 594500000,
    });
    expect(parsed.transactions[2]).toMatchObject({
      date: "2026-09-30",
      type: "EXPENSE",
      amountCents: 594500000,
    });
  });
});
