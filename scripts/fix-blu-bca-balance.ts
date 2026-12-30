import { config } from "dotenv";
import * as path from "path";

// Load environment variables from .env.local
config({ path: path.resolve(process.cwd(), ".env.local") });

import { createClient } from "@libsql/client";

const TURSO_DATABASE_URL = process.env.TURSO_DATABASE_URL || "file:local.db";
const TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN || undefined;

const TARGET_ACCOUNT_NUMBER = "000777929188";
const TARGET_ACCOUNT_NAME = "Blu BCA (Baim)";
const TARGET_INITIAL_BALANCE_CENTS = 100000; // Rp 1.000,00 (selisih historis sebelum 2026-08-01)

// Checkpoints dari mutasi resmi bluAccount - 000777929188 (dalam sen)
const EXPECTED_BAL_2026_07_31 = 16276381; // Rp 162.763,81 (Saldo Awal Agustus 2026 CSV)
const EXPECTED_BAL_2026_08_31 = 15661193; // Rp 156.611,93 (Saldo Akhir Agustus / Awal September 2026 CSV)
const EXPECTED_BAL_2026_09_30 = 518085048; // Rp 5.180.850,48 (Saldo Akhir September 2026 CSV)

function formatRupiah(cents: number): string {
  const isNegative = cents < 0;
  const absValue = Math.abs(cents) / 100;
  const formatted = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absValue);
  return isNegative ? `-${formatted}` : formatted;
}

function formatCheckpoint(label: string, actual: number, expected: number): string {
  const diff = actual - expected;
  const status = diff === 0 ? "✅ EXACT MATCH" : `⚠️ DIFF ${formatRupiah(diff)}`;
  return `   ${label.padEnd(20)}: ${formatRupiah(actual).padStart(16)} (expected ${formatRupiah(expected)}) -> ${status}`;
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes("--apply");
  const isDryRun = !isApply || args.includes("--dry-run");

  console.log("================================================================================");
  console.log("🔧 MUARA MONEY MANAGER - DATA REMEDIATION SCRIPT: BLU BCA (BAIM) BALANCE");
  console.log("================================================================================");
  console.log(`📡 Database URL : ${TURSO_DATABASE_URL.replace(/:\/\/.*@/, "://***@")}`);
  console.log(`⚙️  Execution Mode: ${isApply ? "🔴 LIVE APPLY (Mutations will be committed)" : "🟡 DRY-RUN (Read-Only Simulation)"}`);
  console.log("--------------------------------------------------------------------------------");

  const client = createClient({
    url: TURSO_DATABASE_URL,
    authToken: TURSO_AUTH_TOKEN,
  });

  try {
    // 1. Locate Blu BCA (Baim) account
    const accResult = await client.execute({
      sql: `SELECT id, name, type, account_number, initial_balance, current_balance
            FROM accounts
            WHERE account_number = ? OR name = ?
            ORDER BY CASE WHEN account_number = ? THEN 0 ELSE 1 END, id ASC`,
      args: [TARGET_ACCOUNT_NUMBER, TARGET_ACCOUNT_NAME, TARGET_ACCOUNT_NUMBER],
    });

    if (accResult.rows.length === 0) {
      console.error(`❌ Error: Account '${TARGET_ACCOUNT_NAME}' (${TARGET_ACCOUNT_NUMBER}) not found.`);
      process.exit(1);
    }

    const bluAccount = accResult.rows[0];
    const bluAccountId = String(bluAccount.id);
    const bluAccountName = String(bluAccount.name);
    const recordedInitialBalance = Number(bluAccount.initial_balance);
    const recordedCurrentBalance = Number(bluAccount.current_balance);

    console.log(`🏦 Target Account : ${bluAccountName} (${bluAccountId})`);
    console.log(`   Account Number : ${bluAccount.account_number || "-"}`);
    console.log(`   Recorded Init  : ${formatRupiah(recordedInitialBalance)} (${recordedInitialBalance} cents)`);
    console.log(`   Recorded Bal   : ${formatRupiah(recordedCurrentBalance)} (${recordedCurrentBalance} cents)`);
    console.log("--------------------------------------------------------------------------------");

    // 2. Fetch all transactions touching Blu BCA (Baim)
    const txsResult = await client.execute({
      sql: `SELECT id, account_id, target_account_id, date, time, type, amount
            FROM transactions
            WHERE account_id = ? OR target_account_id = ?
            ORDER BY date ASC, COALESCE(time, '') ASC, id ASC`,
      args: [bluAccountId, bluAccountId],
    });

    let totalIncome = 0;
    let totalExpense = 0;
    let totalTransferOut = 0;
    let totalTransferIn = 0;

    let running = TARGET_INITIAL_BALANCE_CENTS;
    let balJul31 = TARGET_INITIAL_BALANCE_CENTS;
    let balAug31 = TARGET_INITIAL_BALANCE_CENTS;
    let balSep30 = TARGET_INITIAL_BALANCE_CENTS;

    for (const row of txsResult.rows) {
      const accId = String(row.account_id);
      const tgtId = row.target_account_id ? String(row.target_account_id) : null;
      const type = String(row.type);
      const amt = Number(row.amount);
      const date = String(row.date);

      let delta = 0;
      if (accId === bluAccountId) {
        if (type === "INCOME") {
          totalIncome += amt;
          delta += amt;
        } else if (type === "EXPENSE") {
          totalExpense += amt;
          delta -= amt;
        } else if (type === "TRANSFER") {
          totalTransferOut += amt;
          delta -= amt;
        }
      }

      if (tgtId === bluAccountId && type === "TRANSFER") {
        totalTransferIn += amt;
        delta += amt;
      }

      running += delta;
      if (date <= "2026-07-31") balJul31 = running;
      if (date <= "2026-08-31") balAug31 = running;
      if (date <= "2026-09-30") balSep30 = running;
    }

    const calculatedNewBalance =
      TARGET_INITIAL_BALANCE_CENTS + totalIncome - totalExpense - totalTransferOut + totalTransferIn;

    console.log(`📊 Balance Calculation for ${bluAccountName} (${txsResult.rows.length} transactions):`);
    console.log(`   Target Initial Bal : ${formatRupiah(TARGET_INITIAL_BALANCE_CENTS)} (${TARGET_INITIAL_BALANCE_CENTS} cents)`);
    console.log(`   Total Income (+)   : ${formatRupiah(totalIncome)}`);
    console.log(`   Total Expense (-)  : ${formatRupiah(totalExpense)}`);
    console.log(`   Total Trsf Out (-) : ${formatRupiah(totalTransferOut)}`);
    console.log(`   Total Trsf In (+)  : ${formatRupiah(totalTransferIn)}`);
    console.log(`   --------------------------------------------------------`);
    console.log(`   Recorded in DB     : ${formatRupiah(recordedCurrentBalance)}`);
    console.log(`   Expected New Bal   : ${formatRupiah(calculatedNewBalance)}`);
    console.log(`   Adjustment Delta   : ${formatRupiah(calculatedNewBalance - recordedCurrentBalance)}`);
    console.log("--------------------------------------------------------------------------------");
    console.log("🧾 Statement Checkpoints (using Target Initial Balance Rp 1.000,00):");
    console.log(formatCheckpoint("As of 2026-07-31", balJul31, EXPECTED_BAL_2026_07_31));
    console.log(formatCheckpoint("As of 2026-08-31", balAug31, EXPECTED_BAL_2026_08_31));
    console.log(formatCheckpoint("As of 2026-09-30", balSep30, EXPECTED_BAL_2026_09_30));
    console.log("--------------------------------------------------------------------------------");

    if (isDryRun && !isApply) {
      console.log("🟡 DRY-RUN COMPLETE: NO CHANGES WERE WRITTEN TO THE DATABASE.");
      console.log("   To execute and apply these changes permanently to your database, run:");
      console.log("\n   npx tsx scripts/fix-blu-bca-balance.ts --apply\n");
      console.log("================================================================================");
      return;
    }

    // 3. Apply atomic idempotent update
    console.log("🚀 APPLYING CHANGES TO DATABASE...");
    const nowIso = new Date().toISOString();

    await client.batch(
      [
        {
          sql: `UPDATE accounts
                SET initial_balance = ?, current_balance = ?, updated_at = ?
                WHERE id = ?`,
          args: [TARGET_INITIAL_BALANCE_CENTS, calculatedNewBalance, nowIso, bluAccountId],
        },
      ],
      "write"
    );

    console.log("   ✅ Atomic account update committed successfully!");
    console.log("--------------------------------------------------------------------------------");
    console.log("🎉 SUCCESS: BLU BCA (BAIM) BALANCE REMEDIATED!");
    console.log(`   - initial_balance : ${formatRupiah(TARGET_INITIAL_BALANCE_CENTS)} (${TARGET_INITIAL_BALANCE_CENTS} cents)`);
    console.log(`   - current_balance : ${formatRupiah(calculatedNewBalance)} (${calculatedNewBalance} cents)`);
    console.log("================================================================================");
  } catch (err) {
    console.error("❌ Remediation encountered an error:", err);
    process.exit(1);
  } finally {
    client.close();
  }
}

main();
