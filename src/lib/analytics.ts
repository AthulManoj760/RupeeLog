import type { Account, Budget, Category, RecurringRule, Transaction } from "../types";
import { currentMonthKey, daysLeftInMonth, formatMonth, formatShortMonth, prevMonthKey, todayISO } from "./dates";
import { formatINR } from "./money";

export interface AccountWithBalance extends Account {
  current_balance_paise: number;
}

export function computeAccountBalances(accounts: Account[], transactions: Transaction[]): AccountWithBalance[] {
  return accounts.map((acc) => {
    let bal = acc.opening_balance_paise;
    for (const t of transactions) {
      if (t.account_id === acc.id) {
        if (t.kind === "income") bal += t.amount_paise;
        else bal -= t.amount_paise;
      }
      if (t.kind === "transfer" && t.to_account_id === acc.id) {
        bal += t.amount_paise;
      }
    }
    return { ...acc, current_balance_paise: bal };
  });
}

export interface MonthlyBarPoint {
  month: string;
  label: string;
  income_paise: number;
  expense_paise: number;
}

export function computeMonthlyBars(transactions: Transaction[], monthsCount = 6): MonthlyBarPoint[] {
  const keys: string[] = [];
  let cursor = currentMonthKey();
  for (let i = 0; i < monthsCount; i++) {
    keys.unshift(cursor);
    cursor = prevMonthKey(cursor);
  }
  const map = new Map<string, MonthlyBarPoint>();
  for (const k of keys) {
    map.set(k, { month: k, label: formatShortMonth(k), income_paise: 0, expense_paise: 0 });
  }
  for (const t of transactions) {
    const mk = t.occurred_on.slice(0, 7);
    const point = map.get(mk);
    if (!point) continue;
    if (t.kind === "income") point.income_paise += t.amount_paise;
    else if (t.kind === "expense") point.expense_paise += t.amount_paise;
  }
  // Return months that have activity OR the last 3 months so charts stay compact and honest
  const active = Array.from(map.values()).filter((p) => p.income_paise > 0 || p.expense_paise > 0);
  if (active.length >= 2) return active;
  return Array.from(map.values()).slice(-3);
}

export interface RankedCategory {
  category_id: string;
  name: string;
  amount_paise: number;
  share_pct: number;
  count: number;
}

export function computeRankedCategories(
  transactions: Transaction[],
  categories: Category[],
  monthKey?: string
): RankedCategory[] {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const bucket = new Map<string, { amount_paise: number; count: number }>();
  let total = 0;

  for (const t of transactions) {
    if (t.kind !== "expense") continue;
    if (monthKey && !t.occurred_on.startsWith(monthKey)) continue;
    const prev = bucket.get(t.category_id) ?? { amount_paise: 0, count: 0 };
    bucket.set(t.category_id, { amount_paise: prev.amount_paise + t.amount_paise, count: prev.count + 1 });
    total += t.amount_paise;
  }

  return Array.from(bucket.entries())
    .map(([category_id, data]) => ({
      category_id,
      name: catMap.get(category_id) ?? "Others",
      amount_paise: data.amount_paise,
      count: data.count,
      share_pct: total > 0 ? Math.round((data.amount_paise * 100) / total) : 0,
    }))
    .sort((a, b) => b.amount_paise - a.amount_paise);
}

export interface BudgetStatus {
  id: string;
  label: string;
  category_id: string | null;
  limit_paise: number;
  spent_paise: number;
  percent: number;
  level: "ok" | "warning" | "critical";
}

export interface PlanningSnapshot {
  month: string;
  days_left: number;
  month_income_paise: number;
  month_expense_paise: number;
  overall_limit_paise: number;
  money_left_paise: number;
  upcoming_bills_paise: number;
  safe_to_spend_today_paise: number;
  budgets: BudgetStatus[];
  alerts: Array<{ level: "80" | "100"; message: string; label: string }>;
}

export function computePlanning(
  transactions: Transaction[],
  categories: Category[],
  budgets: Budget[],
  recurring: RecurringRule[]
): PlanningSnapshot {
  const month = currentMonthKey();
  const today = todayISO();
  const days_left = daysLeftInMonth(today);
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const monthTxns = transactions.filter((t) => t.occurred_on.startsWith(month));
  const month_income_paise = monthTxns.filter((t) => t.kind === "income").reduce((a, t) => a + t.amount_paise, 0);
  const month_expense_paise = monthTxns.filter((t) => t.kind === "expense").reduce((a, t) => a + t.amount_paise, 0);

  const curBudgets = budgets.filter((b) => b.month === month);
  const overall = curBudgets.find((b) => b.category_id === null);
  const overall_limit_paise = overall ? overall.limit_paise : month_income_paise;

  const statuses: BudgetStatus[] = [];
  const alerts: PlanningSnapshot["alerts"] = [];

  for (const b of curBudgets) {
    const spent =
      b.category_id === null
        ? month_expense_paise
        : monthTxns
            .filter((t) => t.kind === "expense" && t.category_id === b.category_id)
            .reduce((a, t) => a + t.amount_paise, 0);
    const label = b.category_id === null ? "Monthly Budget" : catMap.get(b.category_id) ?? "Category";
    const percent = b.limit_paise > 0 ? Math.floor((spent * 100) / b.limit_paise) : 0;
    const level: BudgetStatus["level"] = percent >= 100 ? "critical" : percent >= 80 ? "warning" : "ok";
    statuses.push({ id: b.id, label, category_id: b.category_id, limit_paise: b.limit_paise, spent_paise: spent, percent, level });
    if (percent >= 100) {
      alerts.push({ level: "100", label, message: `${label} hit ${percent}% (${formatINR(spent)} / ${formatINR(b.limit_paise)})` });
    } else if (percent >= 80) {
      alerts.push({ level: "80", label, message: `${label} is at ${percent}% (${formatINR(spent)} / ${formatINR(b.limit_paise)})` });
    }
  }

  // Upcoming bills remaining this month
  const upcoming_bills_paise = recurring
    .filter((r) => r.active && r.kind === "expense" && r.next_run_on >= today && r.next_run_on.startsWith(month))
    .reduce((a, r) => a + r.amount_paise, 0);

  const money_left_paise = overall_limit_paise - month_expense_paise;
  const safe_pool = money_left_paise - upcoming_bills_paise;
  const safe_to_spend_today_paise = Math.trunc(safe_pool / days_left);

  return {
    month,
    days_left,
    month_income_paise,
    month_expense_paise,
    overall_limit_paise,
    money_left_paise,
    upcoming_bills_paise,
    safe_to_spend_today_paise,
    budgets: statuses,
    alerts,
  };
}

export function computeMonthlySummary(transactions: Transaction[], categories: Category[]) {
  const curMonth = currentMonthKey();
  const prevMonth = prevMonthKey(curMonth);
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const group = (mk: string) => {
    const out = new Map<string, number>();
    for (const t of transactions) {
      if (t.kind !== "expense" || !t.occurred_on.startsWith(mk)) continue;
      const name = catMap.get(t.category_id) ?? "Others";
      out.set(name, (out.get(name) ?? 0) + t.amount_paise);
    }
    return out;
  };

  const cur = group(curMonth);
  const prev = group(prevMonth);
  const names = Array.from(new Set([...cur.keys(), ...prev.keys()])).sort((a, b) => (cur.get(b) ?? 0) - (cur.get(a) ?? 0));

  const highlights: string[] = [];
  const rows = names.map((name) => {
    const current_paise = cur.get(name) ?? 0;
    const previous_paise = prev.get(name) ?? 0;
    const delta_pct = previous_paise > 0 ? Math.round(((current_paise - previous_paise) * 100) / previous_paise) : current_paise > 0 ? 100 : 0;
    if (current_paise > 0 && previous_paise > 0 && Math.abs(delta_pct) >= 5) {
      highlights.push(`${name} is ${delta_pct > 0 ? "up" : "down"} ${Math.abs(delta_pct)}% on ${formatMonth(prevMonth)} (${formatINR(current_paise)} vs ${formatINR(previous_paise)}).`);
    }
    return { category: name, current_paise, previous_paise, delta_pct };
  });

  const current_total_paise = Array.from(cur.values()).reduce((a, b) => a + b, 0);
  const previous_total_paise = Array.from(prev.values()).reduce((a, b) => a + b, 0);

  if (highlights.length === 0 && current_total_paise > 0) {
    highlights.push(`Total spending in ${formatMonth(curMonth)} is ${formatINR(current_total_paise)}.`);
  }

  return { curMonth, prevMonth, current_total_paise, previous_total_paise, rows, highlights };
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

/**
 * Ask-your-ledger: builds a structured JSON filter from natural language,
 * then runs exact integer-paise arithmetic in code (never LLM math).
 */
export function askLedgerLocal(question: string, transactions: Transaction[], categories: Category[]) {
  const lower = question.toLowerCase();
  const kind: "expense" | "income" = /\b(earn|income|received|salary|stipend)\b/.test(lower) ? "income" : "expense";
  const curMonth = currentMonthKey();
  const curYear = Number(curMonth.slice(0, 4));
  const yearMatch = lower.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : curYear;

  let monthKey: string | null = null;
  for (const [label, num] of Object.entries(MONTH_MAP)) {
    if (new RegExp(`\\b${label}\\b`).test(lower)) {
      monthKey = `${year}-${String(num).padStart(2, "0")}`;
      break;
    }
  }
  if (!monthKey && lower.includes("last month")) monthKey = prevMonthKey(curMonth);
  if (!monthKey && lower.includes("this month")) monthKey = curMonth;

  const matchedCat = categories.find(
    (c) => c.kind === kind && new RegExp(`\\b${c.name.toLowerCase()}\\b`).test(lower)
  );

  const filter: Record<string, string> = { kind };
  if (monthKey) filter.month = monthKey;
  else if (yearMatch) filter.year = String(year);
  if (matchedCat) filter.category = matchedCat.name;

  const matched = transactions.filter((t) => {
    if (t.kind !== kind) return false;
    if (monthKey && !t.occurred_on.startsWith(monthKey)) return false;
    if (!monthKey && yearMatch && !t.occurred_on.startsWith(String(year))) return false;
    if (matchedCat && t.category_id !== matchedCat.id) return false;
    return true;
  });

  const total_paise = matched.reduce((a, t) => a + t.amount_paise, 0);
  const periodText = monthKey ? `in ${formatMonth(monthKey)}` : yearMatch ? `in ${year}` : "across all records";
  const catText = matchedCat ? ` on ${matchedCat.name}` : "";
  const verb = kind === "income" ? "earned" : "spent";

  return {
    filter,
    total_paise,
    count: matched.length,
    answer: `You ${verb} ${formatINR(total_paise)}${catText} ${periodText} (${matched.length} ${matched.length === 1 ? "entry" : "entries"}).`,
  };
}
