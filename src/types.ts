export type TabKey = "home" | "transactions" | "splits" | "insights";

export type AccountKind = "bank" | "cash" | "wallet" | "credit";
export type TxnKind = "expense" | "income" | "transfer";
export type TxnSource = "manual" | "quick_add" | "csv" | "pdf" | "ocr" | "recurring";
export type Frequency = "daily" | "weekly" | "monthly" | "yearly";

export interface UserProfile {
  id: number | string;
  email: string;
  display_name: string;
  upi_id: string;
}

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  institution?: string;
  last4?: string;
  opening_balance_paise: number;
  is_default?: boolean;
  aliases: string;
}

export interface Category {
  id: string;
  name: string;
  kind: "expense" | "income";
  icon?: string;
}

export interface CategoryRule {
  keyword: string;
  category_id: string;
  source: "rule" | "correction";
  hits: number;
}

export interface Transaction {
  id: string;
  client_id?: string;
  account_id: string;
  to_account_id?: string | null;
  category_id: string;
  kind: TxnKind;
  amount_paise: number;
  merchant: string;
  note: string;
  occurred_on: string; // YYYY-MM-DD
  source: TxnSource;
  recurring_rule_id?: string | null;
  pending_sync?: boolean;
}

export interface Budget {
  id: string;
  month: string; // YYYY-MM
  category_id: string | null; // null = overall monthly budget
  limit_paise: number;
}

export interface SavingsGoal {
  id: string;
  name: string;
  target_paise: number;
  saved_paise: number;
  target_date: string | null;
}

export interface RecurringRule {
  id: string;
  account_id: string;
  category_id: string;
  kind: "expense" | "income";
  amount_paise: number;
  merchant: string;
  note: string;
  frequency: Frequency;
  next_run_on: string;
  active: boolean;
}

export interface GroupMember {
  id: string;
  name: string;
  upi_id: string;
}

export interface SplitExpense {
  id: string;
  group_id: string;
  description: string;
  total_paise: number;
  paid_by_id: string;
  split_type: "equal" | "custom";
  shares: Record<string, number>; // member_id -> integer paise
  occurred_on: string;
}

export interface Settlement {
  id: string;
  group_id: string;
  from_member_id: string;
  to_member_id: string;
  amount_paise: number;
  upi_ref: string;
  settled_at: string;
}

export interface SplitGroup {
  id: string;
  name: string;
  members: GroupMember[];
  splits: SplitExpense[];
  settlements: Settlement[];
}

export interface LedgerDebt {
  id: string;
  person_name: string;
  direction: "lent" | "borrowed";
  amount_paise: number;
  note: string;
  upi_id: string;
  due_on: string | null;
  settled: boolean;
}

export interface LedgerState {
  user: UserProfile | null;
  token: string | null;
  mode: "local" | "api";
  pin_hash: string;
  accounts: Account[];
  categories: Category[];
  rules: CategoryRule[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: SavingsGoal[];
  recurring: RecurringRule[];
  groups: SplitGroup[];
  debts: LedgerDebt[];
  outbox: Transaction[];
}
