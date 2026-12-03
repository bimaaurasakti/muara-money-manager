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
 */
export function simulateStagingBalances({
  transactions,
  selectedRowIds,
  startingBalancesCents,
}: SimulateStagingBalancesInput): SimulateStagingBalancesResult {
  const selectedSet = new Set(selectedRowIds);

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

  const rowBalances: Record<string, SimulatedRowBalance> = {};

  for (const { tx } of chronological) {
    const rawWallet = tx.sourceWalletName || "Unknown Wallet";
    const walletKey = rawWallet.toLowerCase();

    if (!runningByWallet.has(walletKey)) {
      const startCents = startingBalancesCents[walletKey] ?? 0;
      runningByWallet.set(walletKey, startCents);
      startingByWallet.set(walletKey, startCents);
      displayNameByWallet.set(walletKey, rawWallet);
      selectedCountByWallet.set(walletKey, 0);
      walletOrder.push(walletKey);
    }

    const currentBalance = runningByWallet.get(walletKey)!;
    const isApplied = selectedSet.has(tx.id);
    const deltaCents = isApplied ? getTransactionDeltaCents(tx) : 0;
    const balanceAfterCents = currentBalance + deltaCents;

    runningByWallet.set(walletKey, balanceAfterCents);
    if (isApplied) {
      selectedCountByWallet.set(walletKey, (selectedCountByWallet.get(walletKey) ?? 0) + 1);
    }

    rowBalances[tx.id] = {
      balanceAfterCents,
      deltaCents,
      applied: isApplied,
    };
  }

  const walletSummaries: WalletSimulationSummary[] = walletOrder.map((walletKey) => {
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
