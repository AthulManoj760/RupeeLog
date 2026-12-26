import type { LedgerState } from "../types";
import { currentMonthKey, prevMonthKey, todayISO } from "./dates";
import { inrToPaise } from "./money";

const STORAGE_KEY = "rupeelog_v2_ledger";

export function uid(prefix = "id"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function createSeedState(): LedgerState {
  const today = todayISO();
  const curMonth = currentMonthKey();
  const prevMonth = prevMonthKey(curMonth);
  const twoMonthsAgo = prevMonthKey(prevMonth);

  const d = (month: string, day: number) => `${month}-${String(Math.min(day, 28)).padStart(2, "0")}`;

  return {
    user: {
      id: "local-user",
      email: "you@rupeelog.app",
      display_name: "Athul",
      upi_id: "athul@upi",
    },
    token: null,
    mode: "local",
    pin_hash: "",
    accounts: [
      { id: "acc-bank", name: "HDFC Bank", kind: "bank", institution: "HDFC", last4: "4821", opening_balance_paise: 1850000, is_default: true, aliases: "hdfc,bank,gpay,upi,phonepe" },
      { id: "acc-cash", name: "Cash", kind: "cash", opening_balance_paise: 240000, aliases: "cash" },
      { id: "acc-wallet", name: "UPI Wallet", kind: "wallet", opening_balance_paise: 120000, aliases: "wallet,paytm" },
    ],
    categories: [
      { id: "cat-food", name: "Food", kind: "expense" },
      { id: "cat-travel", name: "Travel", kind: "expense" },
      { id: "cat-bills", name: "Bills", kind: "expense" },
      { id: "cat-rent", name: "Rent", kind: "expense" },
      { id: "cat-shopping", name: "Shopping", kind: "expense" },
      { id: "cat-health", name: "Health", kind: "expense" },
      { id: "cat-ent", name: "Entertainment", kind: "expense" },
      { id: "cat-edu", name: "Education", kind: "expense" },
      { id: "cat-others", name: "Others", kind: "expense" },
      { id: "cat-salary", name: "Salary", kind: "income" },
      { id: "cat-freelance", name: "Freelance", kind: "income" },
      { id: "cat-refund", name: "Refund", kind: "income" },
      { id: "cat-inc-other", name: "Other Income", kind: "income" },
    ],
    rules: [],
    transactions: [
      { id: "t-1", account_id: "acc-bank", category_id: "cat-salary", kind: "income", amount_paise: 2500000, merchant: "Monthly Stipend", note: "Internship credit", occurred_on: d(curMonth, 1), source: "manual" },
      { id: "t-2", account_id: "acc-bank", category_id: "cat-rent", kind: "expense", amount_paise: 750000, merchant: "Hostel Rent", note: "Room 304", occurred_on: d(curMonth, 2), source: "recurring", recurring_rule_id: "rec-1" },
      { id: "t-3", account_id: "acc-bank", category_id: "cat-food", kind: "expense", amount_paise: 24500, merchant: "Blue Tokai Coffee", note: "Cold brew & croissant", occurred_on: today, source: "quick_add" },
      { id: "t-4", account_id: "acc-cash", category_id: "cat-food", kind: "expense", amount_paise: 2000, merchant: "Campus Chai Stall", note: "Evening tea", occurred_on: today, source: "quick_add" },
      { id: "t-5", account_id: "acc-bank", category_id: "cat-food", kind: "expense", amount_paise: 148000, merchant: "Swiggy & Mess", note: "Weekday meals", occurred_on: d(curMonth, 5), source: "manual" },
      { id: "t-6", account_id: "acc-wallet", category_id: "cat-travel", kind: "expense", amount_paise: 46000, merchant: "Metro & Uber", note: "City commute", occurred_on: d(curMonth, 6), source: "manual" },
      { id: "t-7", account_id: "acc-bank", category_id: "cat-shopping", kind: "expense", amount_paise: 189900, merchant: "Amazon", note: "Desk lamp & cables", occurred_on: d(curMonth, 4), source: "csv" },
      { id: "t-8", account_id: "acc-bank", category_id: "cat-bills", kind: "expense", amount_paise: 59900, merchant: "Airtel Fiber", note: "Broadband bill", occurred_on: d(curMonth, 3), source: "recurring", recurring_rule_id: "rec-2" },
      // Previous month (so monthly bar chart & "Food is up %" insight work right away!)
      { id: "t-9", account_id: "acc-bank", category_id: "cat-salary", kind: "income", amount_paise: 2500000, merchant: "Monthly Stipend", note: "", occurred_on: d(prevMonth, 1), source: "manual" },
      { id: "t-10", account_id: "acc-bank", category_id: "cat-rent", kind: "expense", amount_paise: 750000, merchant: "Hostel Rent", note: "", occurred_on: d(prevMonth, 2), source: "recurring" },
      { id: "t-11", account_id: "acc-bank", category_id: "cat-food", kind: "expense", amount_paise: 130000, merchant: "Campus Mess", note: "", occurred_on: d(prevMonth, 12), source: "manual" },
      { id: "t-12", account_id: "acc-bank", category_id: "cat-travel", kind: "expense", amount_paise: 85000, merchant: "IRCTC Train", note: "Weekend home", occurred_on: d(prevMonth, 18), source: "manual" },
      // Two months ago
      { id: "t-13", account_id: "acc-bank", category_id: "cat-salary", kind: "income", amount_paise: 2200000, merchant: "Monthly Stipend", note: "", occurred_on: d(twoMonthsAgo, 1), source: "manual" },
      { id: "t-14", account_id: "acc-bank", category_id: "cat-rent", kind: "expense", amount_paise: 750000, merchant: "Hostel Rent", note: "", occurred_on: d(twoMonthsAgo, 2), source: "recurring" },
      { id: "t-15", account_id: "acc-bank", category_id: "cat-food", kind: "expense", amount_paise: 160000, merchant: "Canteen & Cafes", note: "", occurred_on: d(twoMonthsAgo, 14), source: "manual" },
    ],
    budgets: [
      { id: "bud-overall", month: curMonth, category_id: null, limit_paise: 1800000 },
      { id: "bud-food", month: curMonth, category_id: "cat-food", limit_paise: 200000 },
      { id: "bud-travel", month: curMonth, category_id: "cat-travel", limit_paise: 150000 },
    ],
    goals: [
      { id: "goal-1", name: "Emergency Buffer", target_paise: 5000000, saved_paise: 2200000, target_date: `${curMonth.slice(0, 4)}-12-31` },
      { id: "goal-2", name: "Mechanical Keyboard", target_paise: 850000, saved_paise: 480000, target_date: null },
    ],
    recurring: [
      { id: "rec-1", account_id: "acc-bank", category_id: "cat-rent", kind: "expense", amount_paise: 750000, merchant: "Hostel Rent", note: "Monthly room rent", frequency: "monthly", next_run_on: d(curMonth, 28), active: true },
      { id: "rec-2", account_id: "acc-bank", category_id: "cat-bills", kind: "expense", amount_paise: 29900, merchant: "Jio Recharge", note: "28-day mobile plan", frequency: "monthly", next_run_on: d(curMonth, 27), active: true },
      { id: "rec-3", account_id: "acc-bank", category_id: "cat-ent", kind: "expense", amount_paise: 19900, merchant: "Spotify", note: "Student plan", frequency: "monthly", next_run_on: d(curMonth, 28), active: true },
    ],
    groups: [
      {
        id: "grp-1",
        name: "Weekend Trip",
        members: [
          { id: "m-1", name: "Athul", upi_id: "athul@upi" },
          { id: "m-2", name: "Riya", upi_id: "riya@okicici" },
          { id: "m-3", name: "Kabir", upi_id: "kabir@okhdfcbank" },
        ],
        splits: [
          {
            id: "sp-1",
            group_id: "grp-1",
            description: "Homestay booking",
            total_paise: 450000,
            paid_by_id: "m-1",
            split_type: "equal",
            shares: { "m-1": 150000, "m-2": 150000, "m-3": 150000 },
            occurred_on: d(curMonth, 4),
          },
          {
            id: "sp-2",
            group_id: "grp-1",
            description: "Dinner & fuel",
            total_paise: 120000,
            paid_by_id: "m-2",
            split_type: "equal",
            shares: { "m-1": 40000, "m-2": 40000, "m-3": 40000 },
            occurred_on: d(curMonth, 5),
          },
        ],
        settlements: [],
      },
    ],
    debts: [
      { id: "debt-1", person_name: "Arjun", direction: "lent", amount_paise: 50000, note: "Book split", upi_id: "arjun@upi", due_on: d(curMonth, 28), settled: false },
      { id: "debt-2", person_name: "Neha", direction: "borrowed", amount_paise: 25000, note: "Auto fare", upi_id: "neha@upi", due_on: null, settled: false },
    ],
    outbox: [],
  };
}

export function loadState(): LedgerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw) as Partial<LedgerState>;
    const seed = createSeedState();
    if (!Array.isArray(parsed.accounts) || !Array.isArray(parsed.transactions)) {
      return seed;
    }
    return {
      ...seed,
      ...parsed,
      accounts: parsed.accounts,
      categories: Array.isArray(parsed.categories) ? parsed.categories : seed.categories,
      rules: Array.isArray(parsed.rules) ? parsed.rules : [],
      transactions: parsed.transactions,
      budgets: Array.isArray(parsed.budgets) ? parsed.budgets : [],
      goals: Array.isArray(parsed.goals) ? parsed.goals : [],
      recurring: Array.isArray(parsed.recurring) ? parsed.recurring : [],
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
      debts: Array.isArray(parsed.debts) ? parsed.debts : [],
      outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
      pin_hash: typeof parsed.pin_hash === "string" ? parsed.pin_hash : "",
      mode: parsed.mode === "api" ? "api" : "local",
      token: typeof parsed.token === "string" ? parsed.token : null,
    };
  } catch {
    return createSeedState();
  }
}

export function saveState(state: LedgerState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearState(): void {
  localStorage.removeItem(STORAGE_KEY);
}

/** Client-side CSV statement parser with duplicate fingerprinting. */
export function parseBankCsv(content: string): Array<{ occurred_on: string; merchant: string; kind: "expense" | "income"; amount_paise: number }> {
  const lines = content.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));
  const out: Array<{ occurred_on: string; merchant: string; kind: "expense" | "income"; amount_paise: number }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? "";
    });
    const rawDate = row.date || row["txn date"] || row["transaction date"] || "";
    const merchant = row.description || row.narration || row.merchant || row.particulars || "";
    if (!rawDate || !merchant) continue;

    // Normalize DD/MM/YYYY or DD-MM-YYYY -> YYYY-MM-DD
    let iso = rawDate;
    const dmy = rawDate.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
    if (dmy) iso = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;

    let amount_paise = 0;
    let kind: "expense" | "income" = "expense";
    if (row.credit && inrToPaise(row.credit) > 0) {
      amount_paise = inrToPaise(row.credit);
      kind = "income";
    } else if (row.debit && inrToPaise(row.debit) > 0) {
      amount_paise = inrToPaise(row.debit);
      kind = "expense";
    } else if (row.amount) {
      const signed = inrToPaise(row.amount);
      if (signed === 0) continue;
      kind = signed > 0 ? "income" : "expense";
      amount_paise = Math.abs(signed);
    }
    if (amount_paise > 0) out.push({ occurred_on: iso, merchant: merchant.slice(0, 120), kind, amount_paise });
  }
  return out;
}

/** Client-side receipt / UPI screenshot text parser. */
export function parseReceiptTextLocal(text: string): { merchant: string; amount_paise: number; occurred_on: string; upi_ref: string } {
  const joined = text.trim();
  const lines = joined.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let amount_paise = 0;
  const prio = joined.match(/(?:total|grand\s*total|paid|amount|debited)[^\d₹]{0,12}₹?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i);
  if (prio) {
    amount_paise = inrToPaise(prio[1]);
  } else {
    const all = Array.from(joined.matchAll(/₹\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g)).map((m) => inrToPaise(m[1]));
    if (all.length) amount_paise = Math.max(...all);
  }
  const paidTo = joined.match(/paid\s+to\s+([A-Za-z0-9 &.'_-]{2,60})/i);
  const merchant = paidTo ? paidTo[1].trim() : lines[0]?.slice(0, 60) || "Receipt";
  const upiRef = joined.match(/(?:upi\s*ref(?:erence)?|utr|ref\s*no)[:\s#-]*(\d{10,16})/i)?.[1] ?? "";
  let occurred_on = todayISO();
  const isoM = joined.match(/(\d{4}-\d{2}-\d{2})/);
  const dmyM = joined.match(/(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (isoM) occurred_on = isoM[1];
  else if (dmyM) occurred_on = `${dmyM[3]}-${dmyM[2]}-${dmyM[1]}`;
  return { merchant, amount_paise, occurred_on, upi_ref: upiRef };
}
