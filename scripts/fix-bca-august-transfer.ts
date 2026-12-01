import { config } from "dotenv";
import * as path from "path";

// Load environment variables from .env.local
config({ path: path.resolve(process.cwd(), ".env.local") });

import { createClient } from "@libsql/client";

const TURSO_DATABASE_URL = process.env.TURSO_DATABASE_URL || "file:local.db";
const TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN || undefined;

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

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes("--apply");
  const isDryRun = !isApply || args.includes("--dry-run");

  console.log("================================================================================");
  console.log("🔧 MUARA MONEY MANAGER - DATA REMEDIATION SCRIPT: BCA AUGUST 31, 2026 INCOME");
  console.log("================================================================================");
  console.log(`📡 Database URL : ${TURSO_DATABASE_URL.replace(/:\/\/.*@/, "://***@")}`);
  console.log(`⚙️  Execution Mode: ${isApply ? "🔴 LIVE APPLY (Mutations will be committed)" : "🟡 DRY-RUN (Read-Only Simulation)"}`);
  console.log("--------------------------------------------------------------------------------");

  const client = createClient({
    url: TURSO_DATABASE_URL,
    authToken: TURSO_AUTH_TOKEN,
  });

  try {
    // 1. Locate BCA Account
    const accResult = await client.execute({
      sql: "SELECT id, name, type, initial_balance, current_balance FROM accounts WHERE name LIKE '%BCA%' ORDER BY id ASC",
      args: [],
    });

    if (accResult.rows.length === 0) {
      console.error("❌ Error: No BCA account found in database.");
      process.exit(1);
    }

    const bcaAccount = accResult.rows.find((r) => String(r.name).includes("Baim")) || accResult.rows[0];
    const bcaAccountId = String(bcaAccount.id);
    const bcaAccountName = String(bcaAccount.name);

    console.log(`🏦 Target BCA Account: ${bcaAccountName} (${bcaAccountId})`);
    console.log(`   Initial Balance    : ${formatRupiah(Number(bcaAccount.initial_balance))}`);
    console.log(`   Recorded Balance   : ${formatRupiah(Number(bcaAccount.current_balance))}`);
    console.log("--------------------------------------------------------------------------------");

    // 2. Locate Problematic August 31 Transaction
    const txResult = await client.execute({
      sql: `SELECT id, account_id, target_account_id, date, time, amount, type, description, category_id 
            FROM transactions 
            WHERE date = '2026-08-31' AND amount = 1707400000
            LIMIT 5`,
      args: [],
    });

    if (txResult.rows.length === 0) {
      console.error("❌ Error: Transaction on 2026-08-31 with amount Rp 17.074.000,00 not found!");
      process.exit(1);
    }

    const targetTx = txResult.rows[0];
    const txId = String(targetTx.id);
    const currentTxType = String(targetTx.type);
    const currentAccountId = String(targetTx.account_id);
    const currentTargetAccountId = targetTx.target_account_id ? String(targetTx.target_account_id) : null;
    const txAmount = Number(targetTx.amount);

    console.log(`🔍 Found Target Transaction:`);
    console.log(`   ID              : ${txId}`);
    console.log(`   Date            : ${targetTx.date} ${targetTx.time || ""}`);
    console.log(`   Description     : ${targetTx.description}`);
    console.log(`   Amount          : ${formatRupiah(txAmount)} (${txAmount} cents)`);
    console.log(`   Current Type    : ${currentTxType}`);
    console.log(`   Current Account : ${currentAccountId} (${currentAccountId === bcaAccountId ? bcaAccountName : "Other"})`);
    console.log(`   Target Account  : ${currentTargetAccountId || "None"} (${currentTargetAccountId === bcaAccountId ? bcaAccountName : "Other"})`);
    console.log("--------------------------------------------------------------------------------");

    // 3. Locate Income Category ('💲 Pemasukan Utama' or first INCOME category)
    const catResult = await client.execute({
      sql: "SELECT id, name, type FROM categories WHERE type = 'INCOME' ORDER BY CASE WHEN name LIKE '%Pemasukan Utama%' THEN 0 ELSE 1 END, name ASC LIMIT 1",
      args: [],
    });

    let incomeCatId = targetTx.category_id ? String(targetTx.category_id) : null;
    let incomeCatName = "Current Category";
    if (catResult.rows.length > 0) {
      incomeCatId = String(catResult.rows[0].id);
      incomeCatName = String(catResult.rows[0].name);
    }
    console.log(`📁 Target Income Category: ${incomeCatName} (${incomeCatId})`);
    console.log("--------------------------------------------------------------------------------");

    // 4. Calculate Expected Balance for BCA (Baim) after converting self-transfer to INCOME
    const bcaTxsResult = await client.execute({
      sql: `SELECT id, account_id, target_account_id, type, amount 
            FROM transactions 
            WHERE account_id = ? OR target_account_id = ?`,
      args: [bcaAccountId, bcaAccountId],
    });

    let bcaTotalIncome = 0;
    let bcaTotalExpense = 0;
    let bcaTotalTransferOut = 0;
    let bcaTotalTransferIn = 0;

    for (const row of bcaTxsResult.rows) {
      const isTargetTx = String(row.id) === txId;
      const type = isTargetTx ? "INCOME" : String(row.type);
      const accId = isTargetTx ? bcaAccountId : String(row.account_id);
      const tgtId = isTargetTx ? null : (row.target_account_id ? String(row.target_account_id) : null);
      const amt = Number(row.amount);

      if (accId === bcaAccountId) {
        if (type === "INCOME") bcaTotalIncome += amt;
        else if (type === "EXPENSE") bcaTotalExpense += amt;
        else if (type === "TRANSFER") bcaTotalTransferOut += amt;
      }

      if (tgtId === bcaAccountId && type === "TRANSFER") {
        bcaTotalTransferIn += amt;
      }
    }

    const bcaInitialBal = Number(bcaAccount.initial_balance);
    const calculatedNewBcaBal = bcaInitialBal + bcaTotalIncome - bcaTotalExpense - bcaTotalTransferOut + bcaTotalTransferIn;

    console.log("📊 Balance Calculation for BCA (Baim):");
    console.log(`   Initial Balance    : ${formatRupiah(bcaInitialBal)}`);
    console.log(`   Total Income (+)   : ${formatRupiah(bcaTotalIncome)} (includes Rp 17.074.000,00 payroll)`);
    console.log(`   Total Expense (-)  : ${formatRupiah(bcaTotalExpense)}`);
    console.log(`   Total Trsf Out (-) : ${formatRupiah(bcaTotalTransferOut)}`);
    console.log(`   Total Trsf In (+)  : ${formatRupiah(bcaTotalTransferIn)}`);
    console.log(`   --------------------------------------------------------`);
    console.log(`   Recorded in DB     : ${formatRupiah(Number(bcaAccount.current_balance))}`);
    console.log(`   Expected New Bal   : ${formatRupiah(calculatedNewBcaBal)}`);
    console.log(`   Matches PDF End Bal: ${calculatedNewBcaBal === 1718409422 ? "✅ EXACT MATCH (Rp 17.184.094,22)" : "⚠️ Differs from August End Saldo"}`);
    console.log("--------------------------------------------------------------------------------");

    if (isDryRun && !isApply) {
      console.log("🟡 DRY-RUN COMPLETE: NO CHANGES WERE WRITTEN TO THE DATABASE.");
      console.log("   To execute and apply these changes permanently to your Turso Database, run:");
      console.log("\n   npx tsx scripts/fix-bca-august-transfer.ts --apply\n");
      console.log("================================================================================");
      process.exit(0);
    }

    // 5. APPLY CHANGES
    console.log("🚀 APPLYING CHANGES TO TURSO DATABASE...");
    const nowIso = new Date().toISOString();

    const batchStatements = [
      {
        sql: `UPDATE transactions 
              SET account_id = ?, 
                  target_account_id = NULL, 
                  type = 'INCOME', 
                  category_id = ?
              WHERE id = ?`,
        args: [bcaAccountId, incomeCatId, txId],
      },
      {
        sql: `UPDATE accounts SET current_balance = ?, updated_at = ? WHERE id = ?`,
        args: [calculatedNewBcaBal, nowIso, bcaAccountId],
      },
    ];

    console.log(`   [1/2] Queueing transaction fix: INCOME on ${bcaAccountName} (target_account_id = NULL)...`);
    console.log(`   [2/2] Queueing balance update of ${bcaAccountName} -> ${formatRupiah(calculatedNewBcaBal)}...`);

    await client.batch(batchStatements, "write");
    console.log("   ✅ Atomic transaction batch committed successfully!");

    console.log("--------------------------------------------------------------------------------");
    console.log("🎉 SUCCESS: DATABASE HAS BEEN FULLY REMEDIATED!");
    console.log(`   - Transaction ${txId} is now INCOME on ${bcaAccountName}.`);
    console.log(`   - ${bcaAccountName} current_balance updated to ${formatRupiah(calculatedNewBcaBal)}.`);
    console.log("================================================================================");
  } catch (err) {
    console.error("❌ Remediation encountered an error:", err);
    process.exit(1);
  } finally {
    client.close();
  }
}

main();
