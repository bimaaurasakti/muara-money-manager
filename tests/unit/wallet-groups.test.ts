import { describe, it, expect } from "vitest";
import { Account } from "@/db/schema";
import {
  BAIM_WALLET_NAMES,
  PIYA_WALLET_NAMES,
  getWalletGroupId,
  groupWalletsByOwner,
} from "@/lib/accounts/wallet-groups";

function makeAccount(name: string, currentBalance = 0, type: Account["type"] = "BANK"): Account {
  return {
    id: `acc-${name}`,
    name,
    type,
    accountNumber: null,
    accountHolder: null,
    currency: "IDR",
    initialBalance: 0,
    currentBalance,
    createdAt: "2026-01-01 00:00:00",
    updatedAt: "2026-01-01 00:00:00",
  };
}

describe("wallet-groups", () => {
  it("exposes explicit allowlists for Baim and Piya", () => {
    expect([...BAIM_WALLET_NAMES]).toEqual([
      "BCA (Baim)",
      "Blu BCA (Baim)",
      "Blu BCA (Safety Baim)",
      "Dana (Baim)",
      "Mandiri (Baim)",
    ]);
    expect([...PIYA_WALLET_NAMES]).toEqual([
      "Blu BCA (Piya)",
      "Dana (Piya)",
    ]);
  });

  it("classifies allowlisted accounts and defaults unknown/new accounts to shared", () => {
    expect(getWalletGroupId("BCA (Baim)")).toBe("baim");
    expect(getWalletGroupId("Blu BCA (Baim)")).toBe("baim");
    expect(getWalletGroupId("Blu BCA (Safety Baim)")).toBe("baim");
    expect(getWalletGroupId("Dana (Baim)")).toBe("baim");
    expect(getWalletGroupId("Mandiri (Baim)")).toBe("baim");

    expect(getWalletGroupId("Blu BCA (Piya)")).toBe("piya");
    expect(getWalletGroupId("Dana (Piya)")).toBe("piya");

    // Existing non-personal / investment wallets
    expect(getWalletGroupId("Blu BCA (Emergency Funds)")).toBe("shared");
    expect(getWalletGroupId("Blu BCA (Uang Belanja)")).toBe("shared");
    expect(getWalletGroupId("Crypto")).toBe("shared");

    // Strict allowlist: new names containing "Baim" or "Piya" must NOT auto-classify
    expect(getWalletGroupId("BCA (Baim Baru)")).toBe("shared");
    expect(getWalletGroupId("GoPay (Piya)")).toBe("shared");
    expect(getWalletGroupId("bca (baim)")).toBe("shared");
  });

  it("groups wallets in baim -> piya -> shared order with accurate net balance subtotals", () => {
    const accounts: Account[] = [
      makeAccount("Crypto", 640460900, "INVESTMENT"),
      makeAccount("Blu BCA (Piya)", -1730547500),
      makeAccount("Mandiri (Baim)", 15000018),
      makeAccount("Dana (Piya)", 1913988200, "E_WALLET"),
      makeAccount("BCA (Baim)", 1153650057),
      makeAccount("Blu BCA (Baim)", 17807081),
      makeAccount("Blu BCA (Safety Baim)", 1017894133),
      makeAccount("Dana (Baim)", 36500000, "E_WALLET"),
      makeAccount("Silver", 3350000000, "INVESTMENT"),
    ];

    const sections = groupWalletsByOwner(accounts);

    expect(sections.map((s) => s.id)).toEqual(["baim", "piya", "shared"]);

    expect(sections[0].title).toBe("Wallet Baim");
    expect(sections[0].accountCount).toBe(5);
    expect(sections[0].netBalanceCents).toBe(
      1153650057 + 17807081 + 1017894133 + 36500000 + 15000018
    );

    expect(sections[1].title).toBe("Wallet Piya");
    expect(sections[1].accountCount).toBe(2);
    expect(sections[1].netBalanceCents).toBe(-1730547500 + 1913988200);

    expect(sections[2].title).toBe("Bersama / Lainnya");
    expect(sections[2].accountCount).toBe(2);
    expect(sections[2].netBalanceCents).toBe(640460900 + 3350000000);
  });

  it("omits empty sections", () => {
    const accounts: Account[] = [
      makeAccount("BCA (Baim)", 100000),
      makeAccount("Mandiri (Baim)", 200000),
    ];

    const sections = groupWalletsByOwner(accounts);
    expect(sections).toHaveLength(1);
    expect(sections[0].id).toBe("baim");
    expect(sections[0].netBalanceCents).toBe(300000);
  });
});
