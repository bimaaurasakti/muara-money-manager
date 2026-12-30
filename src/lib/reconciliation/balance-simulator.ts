import type { CandidateTransaction } from "./transfer-detector";

export interface SimulatedRowBalance {
  balanceAfterCents: number;
  deltaCents: number;
  applied: boolean;
}

export interface WalletSimulationSummary {
  walletName: string;
  startingBalanceCents: number;
  projectedBalanceCents: number;
  netChangeCents: number;
  selectedCount: number;
}

export interface SimulateStagingBalancesInput {
  transactions: CandidateTransaction[];
  selectedRowIds: string[];
  /** Starting balances in cents, keyed by lowercase wallet name */
  startingBalancesCents: Record<string, number>;
  /** Optional primary wallet being imported; focuses summary cards and inbound transfer row balances */
  focusWalletName?: string;
}

export interface SimulateStagingBalancesResult {
  rowBalances: Record<string, SimulatedRowBalance>;
  walletSummaries: WalletSimulationSummary[];
}

function getTransactionDeltaCents(tx: CandidateTransaction): number {
  if (tx.type === "INCOME") return tx.amountCents;
  // Both EXPENSE and outbound TRANSFER reduce the source wallet's balance.
  return -tx.amountCents;
}

/**
 * Simulates per-wallet chronological running balances for staging import rows.
 * Only rows present in `selectedRowIds` modify the running balance.
 * For TRANSFER rows with a distinct `targetWalletName`, both source (-amount)
 * and target (+amount) wallets are updated.
 */
export function simulateStagingBalances({
  transactions,
  selectedRowIds,
  startingBalancesCents,
  focusWalletName,
}: SimulateStagingBalancesInput): SimulateStagingBalancesResult {
  const selectedSet = new Set(selectedRowIds);
  const focusWalletKey = focusWalletName?.trim().toLowerCase() || null;

  const chronological = transactions
    .map((tx, index) => ({ tx, index }))
    .sort((a, b) => {
      const dateA = a.tx.date || "";
      const dateB = b.tx.date || "";
      if (dateA !== dateB) return dateA.localeCompare(dateB);

      const timeA = a.tx.time || "";
      const timeB = b.tx.time || "";
      if (timeA !== timeB) return timeA.localeCompare(timeB);

      return a.index - b.index;
    });

  const runningByWallet = new Map<string, number>();
  const displayNameByWallet = new Map<string, string>();
  const startingByWallet = new Map<string, number>();
  const selectedCountByWallet = new Map<string, number>();
  const walletOrder: string[] = [];

  const ensureWallet = (rawWallet: string): string => {
    const walletKey = rawWallet.toLowerCase();
    if (!runningByWallet.has(walletKey)) {
      const startCents = startingBalancesCents[walletKey] ?? 0;
      runningByWallet.set(walletKey, startCents);
      startingByWallet.set(walletKey, startCents);
      displayNameByWallet.set(walletKey, rawWallet);
      selectedCountByWallet.set(walletKey, 0);
      walletOrder.push(walletKey);
    }
    return walletKey;
  };

  const rowBalances: Record<string, SimulatedRowBalance> = {};

  for (const { tx } of chronological) {
    const rawSource = tx.sourceWalletName || "Unknown Wallet";
    const sourceKey = ensureWallet(rawSource);

    const rawTarget = tx.type === "TRANSFER" && tx.targetWalletName ? tx.targetWalletName : null;
    const targetKey =
      rawTarget && rawTarget.toLowerCase() !== sourceKey ? ensureWallet(rawTarget) : null;

    const isApplied = selectedSet.has(tx.id);
    const sourceDeltaCents = isApplied ? getTransactionDeltaCents(tx) : 0;
    const sourceBalanceAfter = runningByWallet.get(sourceKey)! + sourceDeltaCents;
    runningByWallet.set(sourceKey, sourceBalanceAfter);

    if (isApplied) {
      selectedCountByWallet.set(sourceKey, (selectedCountByWallet.get(sourceKey) ?? 0) + 1);
    }

    let targetBalanceAfter: number | null = null;
    if (targetKey) {
      const targetDeltaCents = isApplied ? tx.amountCents : 0;
      targetBalanceAfter = runningByWallet.get(targetKey)! + targetDeltaCents;
      runningByWallet.set(targetKey, targetBalanceAfter);
      if (isApplied) {
        selectedCountByWallet.set(targetKey, (selectedCountByWallet.get(targetKey) ?? 0) + 1);
      }
    }

    const showTargetRow = Boolean(focusWalletKey && targetKey && targetKey === focusWalletKey);
    rowBalances[tx.id] = showTargetRow
      ? {
          balanceAfterCents: targetBalanceAfter!,
          deltaCents: isApplied ? tx.amountCents : 0,
          applied: isApplied,
        }
      : {
          balanceAfterCents: sourceBalanceAfter,
          deltaCents: sourceDeltaCents,
          applied: isApplied,
        };
  }

  const summaryKeys =
    focusWalletKey && runningByWallet.has(focusWalletKey) ? [focusWalletKey] : walletOrder;

  const walletSummaries: WalletSimulationSummary[] = summaryKeys.map((walletKey) => {
    const startingBalanceCents = startingByWallet.get(walletKey) ?? 0;
    const projectedBalanceCents = runningByWallet.get(walletKey) ?? startingBalanceCents;
    return {
      walletName: displayNameByWallet.get(walletKey) ?? walletKey,
      startingBalanceCents,
      projectedBalanceCents,
      netChangeCents: projectedBalanceCents - startingBalanceCents,
      selectedCount: selectedCountByWallet.get(walletKey) ?? 0,
    };
  });

  return { rowBalances, walletSummaries };
}
