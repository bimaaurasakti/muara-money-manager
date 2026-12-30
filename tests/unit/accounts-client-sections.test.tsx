import { describe, it, expect, beforeEach } from "vitest";
import React from "react";
import { render, screen, within } from "@testing-library/react";
import { AccountsClient } from "@/components/accounts/accounts-client";
import { Account } from "@/db/schema";
import { usePrivacyStore } from "@/store/use-privacy-store";

function makeAccount(
  id: string,
  name: string,
  currentBalance: number,
  type: Account["type"] = "BANK"
): Account {
  return {
    id,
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

const sampleAccounts: Account[] = [
  makeAccount("1", "BCA (Baim)", 10000000),
  makeAccount("2", "Blu BCA (Baim)", 5000000),
  makeAccount("3", "Blu BCA (Safety Baim)", 20000000),
  makeAccount("4", "Dana (Baim)", 3000000, "E_WALLET"),
  makeAccount("5", "Mandiri (Baim)", 2000000),
  makeAccount("6", "Blu BCA (Piya)", -1730547500),
  makeAccount("7", "Dana (Piya)", 1913988200, "E_WALLET"),
  makeAccount("8", "Crypto", 640460900, "INVESTMENT"),
  makeAccount("9", "Blu BCA (Emergency Funds)", 1713315395),
];

describe("AccountsClient wallet sections", () => {
  beforeEach(() => {
    usePrivacyStore.getState().setBalanceHidden(false);
  });

  it("renders three distinct sections in order with the right wallet cards inside each section", () => {
    render(<AccountsClient initialAccounts={sampleAccounts} />);

    const baimHeading = screen.getByRole("heading", { name: /Wallet Baim/i });
    const piyaHeading = screen.getByRole("heading", { name: /Wallet Piya/i });
    const sharedHeading = screen.getByRole("heading", { name: /Bersama \/ Lainnya/i });

    expect(
      baimHeading.compareDocumentPosition(piyaHeading) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      piyaHeading.compareDocumentPosition(sharedHeading) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    const baimSection = baimHeading.closest("section")!;
    const piyaSection = piyaHeading.closest("section")!;
    const sharedSection = sharedHeading.closest("section")!;

    // Wallet Baim contains its 5 accounts
    expect(within(baimSection).getAllByRole("link")).toHaveLength(5);
    expect(
      within(baimSection).getByRole("link", { name: /Buka riwayat transaksi untuk BCA \(Baim\)/i })
    ).toBeDefined();
    expect(
      within(baimSection).getByRole("link", { name: /Buka riwayat transaksi untuk Blu BCA \(Safety Baim\)/i })
    ).toBeDefined();

    // Wallet Piya contains its 2 accounts and preserves Minus badge on negative balance
    expect(within(piyaSection).getAllByRole("link")).toHaveLength(2);
    expect(
      within(piyaSection).getByRole("link", { name: /Buka riwayat transaksi untuk Blu BCA \(Piya\)/i })
    ).toBeDefined();
    expect(within(piyaSection).getByText("Minus")).toBeDefined();

    // Bersama / Lainnya contains the fallback accounts
    expect(within(sharedSection).getAllByRole("link")).toHaveLength(2);
    expect(
      within(sharedSection).getByRole("link", { name: /Buka riwayat transaksi untuk Crypto/i })
    ).toBeDefined();
  });

  it("displays section subtotals and respects privacy toggle masking", () => {
    const { rerender } = render(<AccountsClient initialAccounts={sampleAccounts} />);

    const baimSection = screen.getByRole("heading", { name: /Wallet Baim/i }).closest("section")!;
    const piyaSection = screen.getByRole("heading", { name: /Wallet Piya/i }).closest("section")!;

    expect(baimSection.textContent).toContain("5 akun");
    expect(baimSection.textContent).toContain("400.000");

    expect(piyaSection.textContent).toContain("2 akun");
    expect(piyaSection.textContent).toContain("1.834.407");

    // Enable privacy mode -> subtotals should be masked
    usePrivacyStore.getState().setBalanceHidden(true);
    rerender(<AccountsClient initialAccounts={sampleAccounts} />);

    const baimSectionHidden = screen.getByRole("heading", { name: /Wallet Baim/i }).closest("section")!;
    const piyaSectionHidden = screen.getByRole("heading", { name: /Wallet Piya/i }).closest("section")!;

    expect(baimSectionHidden.textContent).not.toContain("400.000");
    expect(piyaSectionHidden.textContent).not.toContain("1.834.407");
    expect(baimSectionHidden.textContent).toContain("•••");
    expect(piyaSectionHidden.textContent).toContain("•••");
  });
});
