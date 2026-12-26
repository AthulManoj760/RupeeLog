import type { Account, Category, CategoryRule, TxnKind } from "../types";
import { shiftDateDays, todayISO } from "./dates";
import { inrToPaise } from "./money";

const INCOME_KEYWORDS = ["salary", "stipend", "refund", "cashback", "freelance", "received", "credited"];

const BUILTIN_RULES: Array<[string, string, "expense" | "income"]> = [
  ["chai", "Food", "expense"],
  ["tea", "Food", "expense"],
  ["coffee", "Food", "expense"],
  ["starbucks", "Food", "expense"],
  ["swiggy", "Food", "expense"],
  ["zomato", "Food", "expense"],
  ["blinkit", "Food", "expense"],
  ["zepto", "Food", "expense"],
  ["diner", "Food", "expense"],
  ["lunch", "Food", "expense"],
  ["dinner", "Food", "expense"],
  ["breakfast", "Food", "expense"],
  ["pizza", "Food", "expense"],
  ["burger", "Food", "expense"],
  ["idli", "Food", "expense"],
  ["dosa", "Food", "expense"],
  ["mess", "Food", "expense"],
  ["canteen", "Food", "expense"],
  ["grocer", "Food", "expense"],
  ["uber", "Travel", "expense"],
  ["ola", "Travel", "expense"],
  ["rapido", "Travel", "expense"],
  ["metro", "Travel", "expense"],
  ["auto", "Travel", "expense"],
  ["bus", "Travel", "expense"],
  ["train", "Travel", "expense"],
  ["irctc", "Travel", "expense"],
  ["flight", "Travel", "expense"],
  ["petrol", "Travel", "expense"],
  ["fuel", "Travel", "expense"],
  ["cab", "Travel", "expense"],
  ["rent", "Rent", "expense"],
  ["hostel", "Rent", "expense"],
  ["pg", "Rent", "expense"],
  ["wifi", "Bills", "expense"],
  ["jio", "Bills", "expense"],
  ["airtel", "Bills", "expense"],
  ["recharge", "Bills", "expense"],
  ["electricity", "Bills", "expense"],
  ["netflix", "Entertainment", "expense"],
  ["spotify", "Entertainment", "expense"],
  ["movie", "Entertainment", "expense"],
  ["amazon", "Shopping", "expense"],
  ["flipkart", "Shopping", "expense"],
  ["myntra", "Shopping", "expense"],
  ["shoes", "Shopping", "expense"],
  ["clothes", "Shopping", "expense"],
  ["pharmacy", "Health", "expense"],
  ["apollo", "Health", "expense"],
  ["doctor", "Health", "expense"],
  ["book", "Education", "expense"],
  ["course", "Education", "expense"],
  ["salary", "Salary", "income"],
  ["stipend", "Salary", "income"],
  ["freelance", "Freelance", "income"],
  ["refund", "Refund", "income"],
  ["cashback", "Refund", "income"],
];

const ACCOUNT_KIND_HINTS: Record<string, Account["kind"][]> = {
  gpay: ["bank", "wallet"],
  phonepe: ["bank", "wallet"],
  paytm: ["wallet", "bank"],
  upi: ["bank", "wallet"],
  cash: ["cash"],
  wallet: ["wallet"],
  bank: ["bank"],
  hdfc: ["bank"],
  sbi: ["bank"],
  icici: ["bank"],
  axis: ["bank"],
  card: ["credit", "bank"],
};

export interface QuickAddPreview {
  kind: TxnKind;
  amount_paise: number;
  merchant: string;
  occurred_on: string;
  account: Account | null;
  category: Category | null;
}

export function extractKeyword(text: string): string {
  const stop = new Set(["the", "and", "for", "with", "via", "upi", "pay", "paid", "from", "to", "at", "on"]);
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 2 && !stop.has(w));
  return words[0] ?? "";
}

export function suggestCategory(
  text: string,
  kind: "expense" | "income",
  categories: Category[],
  rules: CategoryRule[]
): Category | null {
  const lower = text.toLowerCase();

  // 1. User learned corrections first
  const userRules = [...rules].sort((a, b) => b.hits - a.hits);
  for (const r of userRules) {
    const cat = categories.find((c) => c.id === r.category_id && c.kind === kind);
    if (cat && r.keyword && new RegExp(`\\b${r.keyword}\\b`, "i").test(lower)) {
      return cat;
    }
  }

  // 2. Built-in rules
  for (const [kw, catName, ruleKind] of BUILTIN_RULES) {
    if (ruleKind === kind && new RegExp(`\\b${kw}\\b`, "i").test(lower)) {
      const cat = categories.find((c) => c.name.toLowerCase() === catName.toLowerCase() && c.kind === kind);
      if (cat) return cat;
    }
  }

  return categories.find((c) => c.kind === kind && /other/i.test(c.name)) ?? categories.find((c) => c.kind === kind) ?? null;
}

export function parseQuickAddText(
  raw: string,
  accounts: Account[],
  categories: Category[],
  rules: CategoryRule[]
): QuickAddPreview | null {
  const text = raw.trim();
  if (!text) return null;

  const amtMatch = text.match(/[+-]?\s*₹?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/);
  if (!amtMatch) return null;

  const amount_paise = inrToPaise(amtMatch[1]);
  if (amount_paise <= 0) return null;

  const lower = text.toLowerCase();
  const isIncome = text.startsWith("+") || INCOME_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, "i").test(lower));
  const kind: "expense" | "income" = isIncome ? "income" : "expense";

  let remainder = `${text.slice(0, amtMatch.index ?? 0)} ${text.slice((amtMatch.index ?? 0) + amtMatch[0].length)}`.trim();
  let occurred_on = todayISO();
  if (/\byesterday\b/i.test(remainder)) {
    occurred_on = shiftDateDays(occurred_on, -1);
    remainder = remainder.replace(/\byesterday\b/gi, "").trim();
  } else if (/\btoday\b/i.test(remainder)) {
    remainder = remainder.replace(/\btoday\b/gi, "").trim();
  }

  let matchedAccount: Account | null = null;
  const kept: string[] = [];
  for (const tok of remainder.split(/\s+/).filter(Boolean)) {
    const tLow = tok.toLowerCase().replace(/[,.]/g, "");
    if (!matchedAccount) {
      const byAlias = accounts.find((a) => {
        const aliases = a.aliases.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
        return a.name.toLowerCase() === tLow || aliases.includes(tLow);
      });
      if (byAlias) {
        matchedAccount = byAlias;
        continue;
      }
      const hints = ACCOUNT_KIND_HINTS[tLow];
      if (hints) {
        for (const h of hints) {
          const byKind = accounts.find((a) => a.kind === h);
          if (byKind) {
            matchedAccount = byKind;
            break;
          }
        }
        if (matchedAccount) continue;
      }
    }
    kept.push(tok);
  }

  if (!matchedAccount) {
    matchedAccount = accounts.find((a) => a.is_default) ?? accounts[0] ?? null;
  }

  const rawMerchant = kept.join(" ").replace(/^[-+,]+|[-+,]+$/g, "").trim();
  const merchant = rawMerchant
    ? rawMerchant.charAt(0).toUpperCase() + rawMerchant.slice(1)
    : kind === "income"
      ? "Income"
      : "Expense";

  const category = suggestCategory(merchant, kind, categories, rules);

  return {
    kind,
    amount_paise,
    merchant,
    occurred_on,
    account: matchedAccount,
    category,
  };
}
