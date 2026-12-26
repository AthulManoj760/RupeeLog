import { describe, expect, it } from "vitest";
import {
  askLedgerLocal,
  computeAccountBalances,
  computeMonthlyBars,
  computeMonthlySummary,
  computePlanning,
  computeRankedCategories,
} from "../analytics";
import { formatDate, formatMonth, groupTransactionsByDate } from "../dates";
import { formatINR, inrToPaise, paiseToExportStr, paiseToInput } from "../money";
import { parseQuickAddText } from "../quickAdd";
import { buildUpiLink, computeEqualShares, simplifyGroup } from "../splits";
import { createSeedState, parseBankCsv, parseReceiptTextLocal } from "../storage";

describe("Integer paise money math", () => {
  it("avoids floating point drift", () => {
    expect(inrToPaise("0.10") + inrToPaise("0.20")).toBe(30);
    expect(inrToPaise("₹1,23,456.78")).toBe(12345678);
  });

  it("formats Indian rupee amounts cleanly", () => {
    expect(formatINR(12345600)).toBe("₹1,23,456");
    expect(formatINR(12345678)).toBe("₹1,23,456.78");
    expect(formatINR(-13000)).toBe("−₹130");
    expect(paiseToInput(24550)).toBe("245.50");
    expect(paiseToExportStr(1200)).toBe("12.00");
  });
});

describe("Canonical date formatting & grouping", () => {
  it("uses one canonical format everywhere", () => {
    expect(formatDate("2026-12-26")).toBe("26 Dec 2026");
    expect(formatMonth("2026-12")).toBe("Dec 2026");
  });

  it("groups transactions by date descending", () => {
    const groups = groupTransactionsByDate([
      { id: "1", occurred_on: "2026-12-01" },
      { id: "2", occurred_on: "2026-12-26" },
      { id: "3", occurred_on: "2026-12-26" },
    ]);
    expect(groups.map((g) => g.label)).toEqual(["26 Dec 2026", "1 Dec 2026"]);
    expect(groups[0].items).toHaveLength(2);
  });
});

describe("Quick add, CSV import & receipt parsing", () => {
  it("parses 'chai 20 gpay' accurately", () => {
    const s = createSeedState();
    const res = parseQuickAddText("chai 20 gpay", s.accounts, s.categories, s.rules);
    expect(res).not.toBeNull();
    expect(res!.amount_paise).toBe(2000);
    expect(res!.merchant).toBe("Chai");
    expect(res!.category?.name).toBe("Food");
    expect(res!.account?.id).toBe("acc-bank");
  });

  it("parses flexible CSV statements", () => {
    const csv = "date,description,amount\n26/12/2026,Swiggy Order,-240.00\n2026-12-25,Stipend,5000.00";
    const rows = parseBankCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ occurred_on: "2026-12-26", kind: "expense", amount_paise: 24000 });
    expect(rows[1]).toMatchObject({ occurred_on: "2026-12-25", kind: "income", amount_paise: 500000 });
  });

  it("parses UPI receipt text", () => {
    const res = parseReceiptTextLocal("Paid to Blue Tokai Coffee\nAmount: ₹345.00\nUPI Ref: 416512345678\n26/12/2026");
    expect(res.amount_paise).toBe(34500);
    expect(res.upi_ref).toBe("416512345678");
    expect(res.occurred_on).toBe("2026-12-26");
  });
});

describe("Splits & UPI deep links", () => {
  it("distributes remainder paise so shares sum exactly", () => {
    const shares = computeEqualShares(10000, ["a", "b", "c"]);
    expect(shares.a + shares.b + shares.c).toBe(10000);
  });

  it("simplifies group transfers and builds valid UPI links", () => {
    const s = createSeedState();
    const res = simplifyGroup(s.groups[0]);
    expect(res.transfers.length).toBeGreaterThan(0);
    expect(res.transfers[0].upi_link.startsWith("upi://pay?")).toBe(true);
    expect(buildUpiLink("riya@okicici", "Riya", 150000)).toContain("am=1500.00");
  });
});

describe("Accounts, charts, planning & insights", () => {
  it("computes account balances with opening balances as integers", () => {
    const s = createSeedState();
    const bals = computeAccountBalances(s.accounts, s.transactions);
    expect(bals.every((b) => Number.isInteger(b.current_balance_paise))).toBe(true);
    expect(computeMonthlyBars(s.transactions).length).toBeGreaterThanOrEqual(2);
    expect(computeRankedCategories(s.transactions, s.categories)[0].share_pct).toBeGreaterThan(0);
  });

  it("computes safe-to-spend, monthly summary, and deterministic NL answers", () => {
    const s = createSeedState();
    const plan = computePlanning(s.transactions, s.categories, s.budgets, s.recurring);
    expect(Number.isInteger(plan.safe_to_spend_today_paise)).toBe(true);
    const summary = computeMonthlySummary(s.transactions, s.categories);
    expect(summary.highlights.length).toBeGreaterThan(0);
    const ask = askLedgerLocal("How much did I spend on travel last month?", s.transactions, s.categories);
    expect(ask.total_paise).toBe(85000);
  });
});
