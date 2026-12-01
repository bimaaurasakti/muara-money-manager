import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  parseIndonesianCurrency,
  extractPdfRawText,
  parseBcaPdfStatement,
} from "@/lib/parser/pdf-statement-parser";
import { calculateRunningBalances, TransactionRow, AccountMetadata } from "@/components/transactions/transactions-client";

describe("BCA August 2026 Statement Parser & Running Balance Fixes", () => {
  describe("parseIndonesianCurrency adaptive format support", () => {
    it("correctly parses standard US/BCA PDF format (comma thousand, dot decimal)", () => {
      expect(parseIndonesianCurrency("17,074,000.00")).toEqual({
        amount: 17074000,
        amountCents: 1707400000,
      });

      expect(parseIndonesianCurrency("6,155,000.57")).toEqual({
        amount: 6155000.57,
        amountCents: 615500057,
      });

      expect(parseIndonesianCurrency("93.65")).toEqual({
        amount: 93.65,
        amountCents: 9365,
      });

      expect(parseIndonesianCurrency("110,000.57")).toEqual({
        amount: 110000.57,
        amountCents: 11000057,
      });
    });

    it("still correctly parses Indonesian standard format (dot thousand, comma decimal)", () => {
      expect(parseIndonesianCurrency("10.000,00")).toEqual({
        amount: 10000,
        amountCents: 1000000,
      });

      expect(parseIndonesianCurrency("24.526.500,00")).toEqual({
        amount: 24526500,
        amountCents: 2452650000,
      });

      expect(parseIndonesianCurrency("Rp 1.707.400,00")).toEqual({
        amount: 1707400,
        amountCents: 170740000,
      });
    });
  });

  describe("extractPdfRawText with pdf-parse v2", () => {
    it("successfully extracts text and transactions from data-example/BCA_AUG_2026.pdf", async () => {
      const pdfPath = path.resolve(process.cwd(), "data-example/BCA_AUG_2026.pdf");
      expect(fs.existsSync(pdfPath)).toBe(true);

      const buffer = fs.readFileSync(pdfPath);
      const text = await extractPdfRawText(buffer);
      expect(text).toBeTruthy();
      expect(text.length).toBeGreaterThan(100);
      expect(text).toContain("REKENING TAHAPAN");
      expect(text).toContain("0501191549");
      expect(text).toContain("17,184,094.22");

      const parsed = parseBcaPdfStatement(text, "BCA (Baim)");
      const payrollTx = parsed.transactions.find((t) => t.date === "2026-08-31" && t.description.includes("PYBCA"));
      expect(payrollTx).toBeDefined();
      expect(payrollTx!.amountCents).toBe(1707400000);
      expect(payrollTx!.type).toBe("INCOME");
    }, 15000);
  });

  describe("parseBcaPdfStatement with August 2026 digital text", () => {
    const augustBcaText = `
REKENING TAHAPAN XPRESI
NO. REKENING : 0501191549
NAMA : BIMA AURASAKTI ROCHMATULLAH
PERIODE : AGUSTUS 2026
MATA UANG : IDR

TANGGAL KETERANGAN CBG MUTASI SALDO
1 /1
01/08 SALDO AWAL 6,155,000.57
01/08 BIAYA ADM 0998 10,000.00 DB 6,145,000.57
02/08 KARTU DEBIT SPBU54.601117NGAGL 6019005055989045 100,000.00 DB
02/08 TRSF E-BANKING CR 0208/FTSCY/WS95271 200000.00 RIZQI FATIMAH AZ Z 200,000.00 6,245,000.57
03/08 TRSF E-BANKING DB 0308/FTFVA/WS95271 72345/DANA 081261531480 6,225,000.00 DB 20,000.57
24/08 TRSF E-BANKING CR 2408/FTSCY/WS95011 24526500.00 LM UTI UMI ADHIYATI 24,526,500.00 24,546,500.57
26/08 TRSF E-BANKING DB 2608/FTFVA/WS95271 72345/DANA 081261531480 13,000,000.00 DB 11,546,500.57
29/08 TRSF E-BANKING DB 2908/FTFVA/WS95271 72345/DANA 081261531480 11,436,500.00 DB 110,000.57
31/08 TRSF E-BANKING CR 3108/PYBCA/WS95051 17,074,000.00
31/08 BUNGA 93.65 17,184,094.22
SALDO AWAL : 6,155,000.57
MUTASI CR : 41,800,593.65 4
MUTASI DB : 30,771,500.00 5
SALDO AKHIR : 17,184,094.22
`;

    it("correctly extracts 31/08 payroll CR and BUNGA with exact amounts and directions", () => {
      const result = parseBcaPdfStatement(augustBcaText, "BCA (Baim)");
      expect(result.detectedBank).toBe("BCA");
      expect(result.transactions.length).toBe(9);

      // Find 31/08 TRSF E-BANKING CR
      const payrollTx = result.transactions.find((t) => t.date === "2026-08-31" && t.description.includes("PYBCA"));
      expect(payrollTx).toBeDefined();
      expect(payrollTx!.amountCents).toBe(1707400000); // Rp 17.074.000,00 (not 95051!)
      expect(payrollTx!.type).toBe("INCOME"); // CR must be INCOME or transfer-in, never EXPENSE!

      // Find 31/08 BUNGA
      const bungaTx = result.transactions.find((t) => t.date === "2026-08-31" && t.description.includes("BUNGA"));
      expect(bungaTx).toBeDefined();
      expect(bungaTx!.amountCents).toBe(9365); // Rp 93,65
      expect(bungaTx!.type).toBe("INCOME"); // Bunga is credit/income
    });
  });

  describe("calculateRunningBalances with Transfer In & Bunga", () => {
    it("computes correct positive running balance for transfer into BCA followed by bunga", () => {
      const accountsMetadata: AccountMetadata[] = [
        {
          id: "acc-bca",
          name: "BCA (Baim)",
          initialBalance: 11000057, // Rp 110.000,57
        },
        {
          id: "acc-penampung",
          name: "Penampung (External)",
          initialBalance: 0,
        },
      ];

      const txs: TransactionRow[] = [
        {
          id: "tx-transfer-in",
          date: "2026-08-31",
          time: "10:00:00",
          amount: 1707400000, // Rp 17.074.000,00
          type: "TRANSFER",
          description: "TRSF E-BANKING CR PYBCA",
          note: null,
          sourceType: "MANUAL",
          transferPairId: null,
          accountId: "acc-penampung",
          accountName: "Penampung (External)",
          targetAccountId: "acc-bca",
          targetAccountName: "BCA (Baim)",
          categoryName: "🔄 Pindah Uang",
        },
        {
          id: "tx-bunga",
          date: "2026-08-31",
          time: "12:00:00",
          amount: 9365, // Rp 93,65
          type: "INCOME",
          description: "BUNGA",
          note: null,
          sourceType: "MANUAL",
          transferPairId: null,
          accountId: "acc-bca",
          accountName: "BCA (Baim)",
          targetAccountId: null,
          targetAccountName: null,
          categoryName: "💵 Keuangan & Investasi",
        },
      ];

      const runningBalances = calculateRunningBalances(txs, accountsMetadata);

      const balTransfer = runningBalances.get("tx-transfer-in");
      expect(balTransfer).toBeDefined();
      // For BCA (Baim) as target:
      expect(balTransfer?.targetBalance).toBe(1718400057); // 110.000,57 + 17.074.000,00 = 17.184.000,57

      const balBunga = runningBalances.get("tx-bunga");
      expect(balBunga).toBeDefined();
      // BCA (Baim) balance after bunga:
      expect(balBunga?.sourceBalance).toBe(1718409422); // 17.184.000,57 + 93,65 = 17.184.094,22
    });

    it("guards against self-transfer (accountId === targetAccountId) producing negative balance artifacts", () => {
      const accountsMetadata: AccountMetadata[] = [
        {
          id: "acc-bca",
          name: "BCA (Baim)",
          initialBalance: 11000057, // Rp 110.000,57
        },
      ];

      const selfTransferTx: TransactionRow = {
        id: "tx-self-transfer",
        date: "2026-08-31",
        time: "10:00:00",
        amount: 1707400000,
        type: "TRANSFER",
        description: "Self Transfer Anomaly",
        note: null,
        sourceType: "MANUAL",
        transferPairId: null,
        accountId: "acc-bca",
        accountName: "BCA (Baim)",
        targetAccountId: "acc-bca",
        targetAccountName: "BCA (Baim)",
        categoryName: "🔄 Pindah Uang",
      };

      const runningBalances = calculateRunningBalances([selfTransferTx], accountsMetadata);
      const res = runningBalances.get("tx-self-transfer");
      expect(res).toBeDefined();
      // Self-transfer should never result in negative source balance when starting with positive funds
      expect(res?.sourceBalance).toBeGreaterThanOrEqual(0);
    });
  });
});
