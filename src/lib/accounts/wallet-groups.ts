import type { Account } from "@/db/schema";

export type WalletGroupId = "baim" | "piya" | "shared";

export interface WalletGroupMeta {
  id: WalletGroupId;
  title: string;
  subtitle: string;
}

export interface WalletGroupSection extends WalletGroupMeta {
  accounts: Account[];
  accountCount: number;
  netBalanceCents: number;
}

export const BAIM_WALLET_NAMES: ReadonlySet<string> = new Set<string>([
  "BCA (Baim)",
  "Blu BCA (Baim)",
  "Blu BCA (Safety Baim)",
  "Dana (Baim)",
  "Mandiri (Baim)",
]);

export const PIYA_WALLET_NAMES: ReadonlySet<string> = new Set<string>([
  "Blu BCA (Piya)",
  "Dana (Piya)",
]);

const WALLET_GROUP_ORDER: readonly WalletGroupMeta[] = [
  {
    id: "baim",
    title: "Wallet Baim",
    subtitle: "Rekening dan e-wallet pribadi Baim",
  },
  {
    id: "piya",
    title: "Wallet Piya",
    subtitle: "Rekening dan e-wallet pribadi Piya",
  },
  {
    id: "shared",
    title: "Bersama / Lainnya",
    subtitle: "Kantong bersama, dana darurat, investasi, dan akun lainnya",
  },
];

export function getWalletGroupId(accountName: string): WalletGroupId {
  if (BAIM_WALLET_NAMES.has(accountName)) return "baim";
  if (PIYA_WALLET_NAMES.has(accountName)) return "piya";
  return "shared";
}

export function groupWalletsByOwner(accounts: Account[]): WalletGroupSection[] {
  const buckets = new Map<WalletGroupId, Account[]>([
    ["baim", []],
    ["piya", []],
    ["shared", []],
  ]);

  for (const acc of accounts) {
    const groupId = getWalletGroupId(acc.name);
    buckets.get(groupId)!.push(acc);
  }

  return WALLET_GROUP_ORDER.map((meta) => {
    const groupAccounts = buckets.get(meta.id) ?? [];
    const netBalanceCents = groupAccounts.reduce(
      (sum, acc) => sum + acc.currentBalance,
      0
    );

    return {
      ...meta,
      accounts: groupAccounts,
      accountCount: groupAccounts.length,
      netBalanceCents,
    };
  }).filter((section) => section.accountCount > 0);
}
