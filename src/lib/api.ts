import type {
  Account,
  Budget,
  Category,
  CategoryRule,
  LedgerDebt,
  LedgerState,
  RecurringRule,
  SavingsGoal,
  SplitGroup,
  Transaction,
  UserProfile,
} from "../types";

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || "/api/v1";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, token: string | null, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = body.detail || JSON.stringify(body) || `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const optS = (v: unknown) => (v === null || v === undefined ? null : String(v));

function mapTransaction(raw: Record<string, unknown>): Transaction {
  return {
    id: s(raw.id),
    client_id: raw.client_id ? s(raw.client_id) : undefined,
    account_id: s(raw.account),
    to_account_id: optS(raw.to_account),
    category_id: s(raw.category),
    kind: raw.kind as Transaction["kind"],
    amount_paise: Number(raw.amount_paise),
    merchant: s(raw.merchant),
    note: s(raw.note),
    occurred_on: s(raw.occurred_on),
    source: (raw.source as Transaction["source"]) || "manual",
    recurring_rule_id: optS(raw.recurring_rule),
    pending_sync: false,
  };
}

function mapAccount(raw: Record<string, unknown>): Account {
  return {
    id: s(raw.id),
    name: s(raw.name),
    kind: raw.kind as Account["kind"],
    institution: s(raw.institution),
    last4: s(raw.last4),
    opening_balance_paise: Number(raw.opening_balance_paise || 0),
    is_default: Boolean(raw.is_default),
    aliases: s(raw.aliases),
  };
}

function mapBudget(raw: Record<string, unknown>): Budget {
  return {
    id: s(raw.id),
    month: s(raw.month),
    category_id: optS(raw.category),
    limit_paise: Number(raw.limit_paise),
  };
}

function mapGoal(raw: Record<string, unknown>): SavingsGoal {
  return {
    id: s(raw.id),
    name: s(raw.name),
    target_paise: Number(raw.target_paise),
    saved_paise: Number(raw.saved_paise),
    target_date: optS(raw.target_date),
  };
}

function mapRecurring(raw: Record<string, unknown>): RecurringRule {
  return {
    id: s(raw.id),
    account_id: s(raw.account),
    category_id: s(raw.category),
    kind: raw.kind as RecurringRule["kind"],
    amount_paise: Number(raw.amount_paise),
    merchant: s(raw.merchant),
    note: s(raw.note),
    frequency: raw.frequency as RecurringRule["frequency"],
    next_run_on: s(raw.next_run_on),
    active: Boolean(raw.active),
  };
}

function mapDebt(raw: Record<string, unknown>): LedgerDebt {
  return {
    id: s(raw.id),
    person_name: s(raw.person_name),
    direction: raw.direction as LedgerDebt["direction"],
    amount_paise: Number(raw.amount_paise),
    note: s(raw.note),
    upi_id: s(raw.upi_id),
    due_on: optS(raw.due_on),
    settled: Boolean(raw.settled),
  };
}

function mapGroup(raw: Record<string, unknown>): SplitGroup {
  const members = (raw.members as Array<Record<string, unknown>> | undefined) ?? [];
  const splits = (raw.splits as Array<Record<string, unknown>> | undefined) ?? [];
  const settlements = (raw.settlements as Array<Record<string, unknown>> | undefined) ?? [];
  return {
    id: s(raw.id),
    name: s(raw.name),
    members: members.map((m) => ({ id: s(m.id), name: s(m.name), upi_id: s(m.upi_id) })),
    splits: splits.map((sp) => ({
      id: s(sp.id),
      group_id: s(sp.group),
      description: s(sp.description),
      total_paise: Number(sp.total_paise),
      paid_by_id: s(sp.paid_by),
      split_type: sp.split_type as "equal" | "custom",
      shares: Object.fromEntries(
        Object.entries((sp.shares_json as Record<string, number>) || {}).map(([k, v]) => [String(k), Number(v)])
      ),
      occurred_on: s(sp.occurred_on),
    })),
    settlements: settlements.map((st) => ({
      id: s(st.id),
      group_id: s(st.group),
      from_member_id: s(st.from_member),
      to_member_id: s(st.to_member),
      amount_paise: Number(st.amount_paise),
      upi_ref: s(st.upi_ref),
      settled_at: s(st.settled_at),
    })),
  };
}

/* ---- Auth ---- */
export async function apiLogin(email: string, password: string): Promise<{ token: string; user: UserProfile }> {
  return request("/auth/login/", null, { method: "POST", body: JSON.stringify({ email, password }) });
}

export async function apiRegister(email: string, password: string, display_name: string): Promise<{ token: string; user: UserProfile }> {
  return request("/auth/register/", null, { method: "POST", body: JSON.stringify({ email, password, display_name }) });
}

export async function apiGoogleLogin(id_token: string): Promise<{ token: string; user: UserProfile }> {
  return request("/auth/google/", null, { method: "POST", body: JSON.stringify({ id_token }) });
}

export async function apiUpdateProfile(token: string, display_name: string, upi_id: string): Promise<UserProfile> {
  return request("/me/", token, { method: "PATCH", body: JSON.stringify({ display_name, upi_id }) });
}

export async function apiDeleteUserAccount(token: string): Promise<void> {
  await request("/me/", token, { method: "DELETE" });
}

export async function apiCheckHealth(): Promise<boolean> {
  try {
    const res = await fetch("/api/health/");
    return res.ok;
  } catch {
    return false;
  }
}

/* ---- Hydration ---- */
export async function apiBootstrap(token: string): Promise<Partial<LedgerState>> {
  const data = await request<Record<string, unknown>>("/bootstrap/", token);
  return {
    user: data.user as UserProfile,
    accounts: ((data.accounts as Array<Record<string, unknown>>) || []).map(mapAccount),
    categories: ((data.categories as Array<Record<string, unknown>>) || []).map(
      (c): Category => ({ id: s(c.id), name: s(c.name), kind: c.kind as Category["kind"], icon: s(c.icon) })
    ),
    rules: ((data.category_rules as Array<Record<string, unknown>>) || []).map(
      (r): CategoryRule => ({
        keyword: s(r.keyword),
        category_id: s(r.category),
        source: r.source as CategoryRule["source"],
        hits: Number(r.hits || 1),
      })
    ),
    transactions: ((data.transactions as Array<Record<string, unknown>>) || []).map(mapTransaction),
    budgets: ((data.budgets as Array<Record<string, unknown>>) || []).map(mapBudget),
    goals: ((data.savings_goals as Array<Record<string, unknown>>) || []).map(mapGoal),
    recurring: ((data.recurring_rules as Array<Record<string, unknown>>) || []).map(mapRecurring),
    groups: ((data.groups as Array<Record<string, unknown>>) || []).map(mapGroup),
    debts: ((data.debts as Array<Record<string, unknown>>) || []).map(mapDebt),
  };
}

/* ---- Transactions ---- */
export async function apiCreateTransaction(token: string, draft: Omit<Transaction, "id">): Promise<Transaction> {
  const raw = await request<Record<string, unknown>>("/transactions/", token, {
    method: "POST",
    body: JSON.stringify({
      account: Number(draft.account_id),
      to_account: draft.to_account_id ? Number(draft.to_account_id) : null,
      category: draft.category_id ? Number(draft.category_id) : null,
      kind: draft.kind,
      amount_paise: draft.amount_paise,
      merchant: draft.merchant,
      note: draft.note,
      occurred_on: draft.occurred_on,
      source: draft.source,
      client_id: draft.client_id || "",
    }),
  });
  return mapTransaction(raw);
}

export async function apiUpdateTransaction(token: string, id: string, draft: Omit<Transaction, "id">): Promise<Transaction> {
  const raw = await request<Record<string, unknown>>(`/transactions/${id}/`, token, {
    method: "PATCH",
    body: JSON.stringify({
      account: Number(draft.account_id),
      to_account: draft.to_account_id ? Number(draft.to_account_id) : null,
      category: draft.category_id ? Number(draft.category_id) : null,
      kind: draft.kind,
      amount_paise: draft.amount_paise,
      merchant: draft.merchant,
      note: draft.note,
      occurred_on: draft.occurred_on,
    }),
  });
  return mapTransaction(raw);
}

export async function apiDeleteTransaction(token: string, id: string): Promise<void> {
  await request(`/transactions/${id}/`, token, { method: "DELETE" });
}

/* ---- Accounts, Budgets, Goals, Recurring ---- */
export async function apiCreateAccount(token: string, acc: Omit<Account, "id">): Promise<Account> {
  const raw = await request<Record<string, unknown>>("/accounts/", token, { method: "POST", body: JSON.stringify(acc) });
  return mapAccount(raw);
}

export async function apiUpdateAccount(token: string, id: string, patch: Partial<Account>): Promise<Account> {
  const raw = await request<Record<string, unknown>>(`/accounts/${id}/`, token, { method: "PATCH", body: JSON.stringify(patch) });
  return mapAccount(raw);
}

export async function apiDeleteAccount(token: string, id: string): Promise<void> {
  await request(`/accounts/${id}/`, token, { method: "DELETE" });
}

export async function apiUpsertBudget(token: string, existingId: string | null, budget: Omit<Budget, "id">): Promise<Budget> {
  const payload = {
    month: budget.month,
    category: budget.category_id ? Number(budget.category_id) : null,
    limit_paise: budget.limit_paise,
  };
  const raw = existingId
    ? await request<Record<string, unknown>>(`/budgets/${existingId}/`, token, { method: "PATCH", body: JSON.stringify(payload) })
    : await request<Record<string, unknown>>("/budgets/", token, { method: "POST", body: JSON.stringify(payload) });
  return mapBudget(raw);
}

export async function apiDeleteBudget(token: string, id: string): Promise<void> {
  await request(`/budgets/${id}/`, token, { method: "DELETE" });
}

export async function apiCreateGoal(token: string, name: string, target_paise: number): Promise<SavingsGoal> {
  const raw = await request<Record<string, unknown>>("/savings-goals/", token, {
    method: "POST",
    body: JSON.stringify({ name, target_paise, saved_paise: 0 }),
  });
  return mapGoal(raw);
}

export async function apiUpdateGoal(token: string, id: string, saved_paise: number): Promise<SavingsGoal> {
  const raw = await request<Record<string, unknown>>(`/savings-goals/${id}/`, token, {
    method: "PATCH",
    body: JSON.stringify({ saved_paise }),
  });
  return mapGoal(raw);
}

export async function apiDeleteGoal(token: string, id: string): Promise<void> {
  await request(`/savings-goals/${id}/`, token, { method: "DELETE" });
}

export async function apiCreateRecurring(token: string, rule: Omit<RecurringRule, "id">): Promise<RecurringRule> {
  const raw = await request<Record<string, unknown>>("/recurring-rules/", token, {
    method: "POST",
    body: JSON.stringify({
      account: Number(rule.account_id),
      category: rule.category_id ? Number(rule.category_id) : null,
      kind: rule.kind,
      amount_paise: rule.amount_paise,
      merchant: rule.merchant,
      note: rule.note,
      frequency: rule.frequency,
      next_run_on: rule.next_run_on,
      active: rule.active,
    }),
  });
  return mapRecurring(raw);
}

export async function apiToggleRecurring(token: string, id: string, active: boolean): Promise<RecurringRule> {
  const raw = await request<Record<string, unknown>>(`/recurring-rules/${id}/`, token, {
    method: "PATCH",
    body: JSON.stringify({ active }),
  });
  return mapRecurring(raw);
}

export async function apiDeleteRecurring(token: string, id: string): Promise<void> {
  await request(`/recurring-rules/${id}/`, token, { method: "DELETE" });
}

export async function apiRunRecurringDue(token: string): Promise<{ created: number }> {
  return request("/recurring-rules/run_due/", token, { method: "POST" });
}

/* ---- Splits & Debts ---- */
export async function apiCreateGroup(token: string, name: string): Promise<SplitGroup> {
  const raw = await request<Record<string, unknown>>("/groups/", token, { method: "POST", body: JSON.stringify({ name }) });
  return mapGroup({ ...raw, splits: [], settlements: [] });
}

export async function apiAddMember(token: string, groupId: string, name: string, upi_id: string) {
  const raw = await request<Record<string, unknown>>(`/groups/${groupId}/members/`, token, {
    method: "POST",
    body: JSON.stringify({ name, upi_id }),
  });
  return { id: s(raw.id), name: s(raw.name), upi_id: s(raw.upi_id) };
}

export async function apiCreateSplit(
  token: string,
  groupId: string,
  description: string,
  total_paise: number,
  paid_by_id: string,
  split_type: "equal" | "custom",
  shares: Record<string, number>,
  occurred_on: string
) {
  return request<Record<string, unknown>>("/splits/", token, {
    method: "POST",
    body: JSON.stringify({
      group: Number(groupId),
      description,
      total_paise,
      paid_by: Number(paid_by_id),
      split_type,
      shares_json: shares,
      occurred_on,
    }),
  });
}

export async function apiCreateSettlement(
  token: string,
  groupId: string,
  from_member_id: string,
  to_member_id: string,
  amount_paise: number
) {
  return request<Record<string, unknown>>("/settlements/", token, {
    method: "POST",
    body: JSON.stringify({
      group: Number(groupId),
      from_member: Number(from_member_id),
      to_member: Number(to_member_id),
      amount_paise,
    }),
  });
}

export async function apiCreateDebt(token: string, debt: Omit<LedgerDebt, "id" | "settled">): Promise<LedgerDebt> {
  const raw = await request<Record<string, unknown>>("/debts/", token, {
    method: "POST",
    body: JSON.stringify(debt),
  });
  return mapDebt(raw);
}

export async function apiToggleDebt(token: string, id: string, settled: boolean): Promise<LedgerDebt> {
  const raw = await request<Record<string, unknown>>(`/debts/${id}/`, token, {
    method: "PATCH",
    body: JSON.stringify({ settled }),
  });
  return mapDebt(raw);
}

/* ---- Statement Import, Receipt OCR, Insights QA, Export ---- */
export async function apiImportStatement(token: string, accountId: string, file: File): Promise<{
  total_parsed: number;
  imported: number;
  duplicates_skipped: number;
}> {
  const fd = new FormData();
  fd.append("account_id", accountId);
  fd.append("file", file);
  return request("/import/", token, { method: "POST", body: fd });
}

export async function apiScanReceiptImage(token: string, file: File): Promise<{
  amount_paise: number | null;
  merchant: string;
  occurred_on: string;
  upi_ref: string;
  category_id: number | null;
}> {
  const fd = new FormData();
  fd.append("file", file);
  return request("/scan-receipt/", token, { method: "POST", body: fd });
}

export async function apiAskInsights(token: string, question: string): Promise<{
  filter: Record<string, string>;
  total_paise: number;
  count: number;
  answer: string;
}> {
  return request("/insights/ask/", token, { method: "POST", body: JSON.stringify({ question }) });
}

export async function apiDownloadExport(token: string, fmt: "csv" | "json"): Promise<void> {
  const res = await fetch(`${API_BASE}/export/?fmt=${fmt}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new ApiError(`Export failed (${res.status})`, res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fmt === "csv" ? "rupeelog-export.csv" : "rupeelog-backup.json";
  a.click();
  URL.revokeObjectURL(url);
}

/* ---- Offline Outbox Sync ---- */
export async function apiSyncOutbox(state: LedgerState): Promise<{
  syncedCount: number;
  failedCount: number;
  remaining: Transaction[];
}> {
  if (!state.token || state.outbox.length === 0 || !navigator.onLine) {
    return { syncedCount: 0, failedCount: 0, remaining: state.outbox };
  }
  try {
    const res = await request<{
      synced: unknown[];
      skipped: unknown[];
      failed?: Array<{ client_id: string; errors: unknown }>;
    }>("/sync/", state.token, {
      method: "POST",
      body: JSON.stringify({
        transactions: state.outbox.map((t) => ({
          account: Number(t.account_id),
          to_account: t.to_account_id ? Number(t.to_account_id) : null,
          category: t.category_id ? Number(t.category_id) : null,
          kind: t.kind,
          amount_paise: t.amount_paise,
          merchant: t.merchant,
          note: t.note,
          occurred_on: t.occurred_on,
          source: t.source,
          client_id: t.client_id || t.id,
        })),
      }),
    });
    const failedIds = new Set((res.failed ?? []).map((f) => f.client_id));
    return {
      syncedCount: res.synced.length,
      failedCount: failedIds.size,
      remaining: state.outbox.filter((t) => failedIds.has(t.client_id || t.id)),
    };
  } catch {
    return { syncedCount: 0, failedCount: 0, remaining: state.outbox };
  }
}
