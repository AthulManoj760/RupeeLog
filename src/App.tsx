import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiCloudOff, FiDownload, FiMoon, FiRefreshCw, FiSettings, FiSun } from "react-icons/fi";
import { AppLockScreen } from "./components/AppLockScreen";
import { BottomNav } from "./components/BottomNav";
import { QuickAddSheet } from "./components/QuickAddSheet";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { computeAccountBalances, computeMonthlyBars, computePlanning, computeRankedCategories } from "./lib/analytics";
import {
  ApiError,
  apiAddMember,
  apiBootstrap,
  apiCreateAccount,
  apiCreateDebt,
  apiCreateGoal,
  apiCreateGroup,
  apiCreateRecurring,
  apiCreateSettlement,
  apiCreateSplit,
  apiCreateTransaction,
  apiDeleteAccount,
  apiDeleteBudget,
  apiDeleteGoal,
  apiDeleteRecurring,
  apiDeleteTransaction,
  apiDeleteUserAccount,
  apiDownloadExport,
  apiRunRecurringDue,
  apiSyncOutbox,
  apiToggleDebt,
  apiToggleRecurring,
  apiUpdateAccount,
  apiUpdateGoal,
  apiUpdateProfile,
  apiUpdateTransaction,
  apiUpsertBudget,
} from "./lib/api";
import { currentMonthKey, todayISO } from "./lib/dates";
import { extractKeyword, suggestCategory } from "./lib/quickAdd";
import { clearState, createSeedState, loadState, saveState, uid } from "./lib/storage";
import { AuthPage } from "./pages/AuthPage";
import { HomePage } from "./pages/HomePage";
import { InsightsPage } from "./pages/InsightsPage";
import { SplitsPage } from "./pages/SplitsPage";
import { TransactionsPage } from "./pages/TransactionsPage";
import type {
  Account,
  Budget,
  Frequency,
  LedgerDebt,
  LedgerState,
  TabKey,
  Transaction,
  UserProfile,
} from "./types";

const PAGE_TITLES: Record<TabKey, string> = {
  home: "Overview",
  transactions: "Ledger",
  splits: "Splits",
  insights: "Insights",
};

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(
    () => (localStorage.getItem("rupeelog_theme") === "light" ? "light" : "dark")
  );
  const [state, setState] = useState<LedgerState>(() => loadState());
  const [unlocked, setUnlocked] = useState(() => !loadState().pin_hash);
  const [activeTab, setActiveTab] = useState<TabKey>("home");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("rupeelog_theme", theme);
  }, [theme]);

  useEffect(() => {
    saveState(state);
  }, [state]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> });
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2800);
  }, []);

  const handleApiError = useCallback(
    (err: unknown, fallbackMsg: string) => {
      if (err instanceof ApiError && err.status === 401) {
        setState((prev) => ({ ...prev, user: null, token: null }));
        flash("Session expired — please sign in again.");
        return;
      }
      flash(err instanceof Error ? err.message : fallbackMsg);
    },
    [flash]
  );

  const hydrateFromApi = useCallback(
    async (token: string) => {
      try {
        const snapshot = await apiBootstrap(token);
        setState((prev) => ({
          ...prev,
          ...snapshot,
          token,
          mode: "api",
        }));
      } catch (err) {
        handleApiError(err, "Offline — using cached ledger");
      }
    },
    [handleApiError]
  );

  // Hydrate automatically on reload when signed into API mode
  useEffect(() => {
    if (state.mode === "api" && state.token && isOnline) {
      void hydrateFromApi(state.token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accountsWithBalances = useMemo(
    () => computeAccountBalances(state.accounts, state.transactions),
    [state.accounts, state.transactions]
  );
  const netWorthPaise = useMemo(
    () => accountsWithBalances.reduce((s, a) => s + a.current_balance_paise, 0),
    [accountsWithBalances]
  );
  const planning = useMemo(
    () => computePlanning(state.transactions, state.categories, state.budgets, state.recurring),
    [state.transactions, state.categories, state.budgets, state.recurring]
  );
  const monthlyBars = useMemo(
    () => computeMonthlyBars(state.transactions),
    [state.transactions]
  );
  const rankedCategories = useMemo(
    () => computeRankedCategories(state.transactions, state.categories, currentMonthKey()),
    [state.transactions, state.categories]
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  // Sync outbox whenever back online in API mode
  useEffect(() => {
    if (!isOnline || state.mode !== "api" || !state.token || state.outbox.length === 0) return;
    apiSyncOutbox(stateRef.current).then(({ syncedCount, failedCount, remaining }) => {
      if (syncedCount > 0 || failedCount > 0) {
        setState((prev) => ({
          ...prev,
          outbox: remaining,
          transactions: prev.transactions.map((t) =>
            remaining.some((r) => r.id === t.id) ? t : { ...t, pending_sync: false }
          ),
        }));
        if (syncedCount > 0) {
          flash(`Synced ${syncedCount} offline ${syncedCount === 1 ? "entry" : "entries"}`);
          if (stateRef.current.token) void hydrateFromApi(stateRef.current.token);
        } else if (failedCount > 0) {
          flash(`${failedCount} queued ${failedCount === 1 ? "entry" : "entries"} failed validation`);
        }
      }
    });
  }, [isOnline, state.mode, state.token, state.outbox.length, flash, hydrateFromApi]);

  const handleAuthenticated = (user: UserProfile, token: string | null, mode: "local" | "api") => {
    setState((prev) => ({ ...prev, user, token, mode }));
    setUnlocked(!state.pin_hash);
    if (mode === "api" && token) {
      void hydrateFromApi(token);
      flash("Connected to Django API");
    } else {
      flash("Running in offline local mode");
    }
  };

  const handleSaveTxn = async (
    draft: Omit<Transaction, "id">,
    editId?: string,
    makeRecurring?: Frequency | null
  ) => {
    const tempId = editId ?? uid("txn");
    const client_id = uid("cid");

    // Optimistic local state update
    setState((prev) => {
      const nextRules = [...prev.rules];
      let nextTxns = [...prev.transactions];
      let nextRecurring = [...prev.recurring];
      let nextOutbox = [...prev.outbox];

      if (editId) {
        const old = prev.transactions.find((t) => t.id === editId);
        if (old && old.category_id !== draft.category_id && draft.kind !== "transfer") {
          const kw = extractKeyword(draft.merchant || draft.note);
          if (kw) {
            const idx = nextRules.findIndex((r) => r.keyword === kw);
            if (idx >= 0) {
              nextRules[idx] = { keyword: kw, category_id: draft.category_id, source: "correction", hits: nextRules[idx].hits + 1 };
            } else {
              nextRules.push({ keyword: kw, category_id: draft.category_id, source: "correction", hits: 1 });
            }
          }
        }
        nextTxns = nextTxns.map((t) => (t.id === editId ? { ...draft, id: editId } : t));
      } else {
        const pending = prev.mode === "api" && !isOnline;
        const newTxn: Transaction = { ...draft, id: tempId, client_id, pending_sync: pending };
        nextTxns = [newTxn, ...nextTxns];
        if (pending) nextOutbox = [...nextOutbox, newTxn];

        if (makeRecurring && (draft.kind === "expense" || draft.kind === "income") && prev.mode === "local") {
          nextRecurring = [
            ...nextRecurring,
            {
              id: uid("rec"),
              account_id: draft.account_id,
              category_id: draft.category_id,
              kind: draft.kind,
              amount_paise: draft.amount_paise,
              merchant: draft.merchant,
              note: draft.note,
              frequency: makeRecurring,
              next_run_on: draft.occurred_on,
              active: true,
            },
          ];
        }
      }
      return { ...prev, transactions: nextTxns, rules: nextRules, recurring: nextRecurring, outbox: nextOutbox };
    });
    setEditingTxn(null);

    // Sync to Django backend if connected
    if (state.mode === "api" && state.token && isOnline) {
      try {
        if (editId) {
          const updated = await apiUpdateTransaction(state.token, editId, draft);
          setState((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) => (t.id === editId ? updated : t)),
          }));
        } else {
          const created = await apiCreateTransaction(state.token, { ...draft, client_id });
          setState((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) => (t.id === tempId ? created : t)),
          }));
          if (makeRecurring && (draft.kind === "expense" || draft.kind === "income")) {
            const rule = await apiCreateRecurring(state.token, {
              account_id: draft.account_id,
              category_id: draft.category_id,
              kind: draft.kind,
              amount_paise: draft.amount_paise,
              merchant: draft.merchant,
              note: draft.note,
              frequency: makeRecurring,
              next_run_on: draft.occurred_on,
              active: true,
            });
            setState((prev) => ({ ...prev, recurring: [...prev.recurring, rule] }));
          }
        }
      } catch (err) {
        if (!editId) {
          setState((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) => (t.id === tempId ? { ...t, pending_sync: true } : t)),
            outbox: [...prev.outbox, { ...draft, id: tempId, client_id, pending_sync: true }],
          }));
        }
        handleApiError(err, "Saved offline — queued for sync");
      }
    }
  };

  const handleDeleteTxn = async (id: string) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
      outbox: prev.outbox.filter((t) => t.id !== id),
    }));
    if (state.mode === "api" && state.token && isOnline && /^\d+$/.test(id)) {
      try {
        await apiDeleteTransaction(state.token, id);
      } catch (err) {
        handleApiError(err, "Could not delete on server");
        void hydrateFromApi(state.token);
      }
    }
  };

  const handleImportRows = (
    accountId: string,
    rows: Array<{ occurred_on: string; merchant: string; kind: "expense" | "income"; amount_paise: number }>,
    source: "csv" | "pdf"
  ) => {
    let imported = 0;
    let duplicates = 0;
    setState((prev) => {
      const existingKeys = new Set(
        prev.transactions.map((t) => `${t.occurred_on}|${t.kind}|${t.amount_paise}|${t.merchant.toLowerCase()}|${t.account_id}`)
      );
      const added: Transaction[] = [];
      for (const row of rows) {
        const key = `${row.occurred_on}|${row.kind}|${row.amount_paise}|${row.merchant.toLowerCase()}|${accountId}`;
        if (existingKeys.has(key)) {
          duplicates += 1;
          continue;
        }
        existingKeys.add(key);
        const cat = suggestCategory(row.merchant, row.kind, prev.categories, prev.rules);
        added.push({
          id: uid("imp"),
          account_id: accountId,
          category_id: cat?.id ?? prev.categories.find((c) => c.kind === row.kind)?.id ?? "",
          kind: row.kind,
          amount_paise: row.amount_paise,
          merchant: row.merchant,
          note: `Imported from ${source.toUpperCase()}`,
          occurred_on: row.occurred_on,
          source,
        });
        imported += 1;
      }
      return { ...prev, transactions: [...added, ...prev.transactions] };
    });
    return { imported, duplicates };
  };

  const handleRunRecurringDue = async () => {
    if (state.mode === "api" && state.token && isOnline) {
      try {
        const res = await apiRunRecurringDue(state.token);
        await hydrateFromApi(state.token);
        flash(res.created > 0 ? `Posted ${res.created} due recurring bills` : "No recurring bills due today");
      } catch (err) {
        handleApiError(err, "Could not run recurring bills");
      }
      return;
    }

    const today = todayISO();
    let count = 0;
    setState((prev) => {
      const added: Transaction[] = [];
      const updated = prev.recurring.map((rule) => {
        if (!rule.active || rule.next_run_on > today) return rule;
        count += 1;
        added.push({
          id: uid("rtxn"),
          account_id: rule.account_id,
          category_id: rule.category_id,
          kind: rule.kind,
          amount_paise: rule.amount_paise,
          merchant: rule.merchant,
          note: rule.note || `Recurring (${rule.frequency})`,
          occurred_on: rule.next_run_on,
          source: "recurring",
          recurring_rule_id: rule.id,
        });
        const dt = new Date(rule.next_run_on);
        if (rule.frequency === "daily") dt.setDate(dt.getDate() + 1);
        else if (rule.frequency === "weekly") dt.setDate(dt.getDate() + 7);
        else if (rule.frequency === "yearly") dt.setFullYear(dt.getFullYear() + 1);
        else dt.setMonth(dt.getMonth() + 1);
        return { ...rule, next_run_on: dt.toISOString().slice(0, 10) };
      });
      return { ...prev, recurring: updated, transactions: [...added, ...prev.transactions] };
    });
    flash(count > 0 ? `Posted ${count} due recurring ${count === 1 ? "bill" : "bills"}` : "No recurring bills due today");
  };

  if (!state.user) {
    return (
      <AuthPage
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (state.pin_hash && !unlocked) {
    return <AppLockScreen pinHash={state.pin_hash} onUnlock={() => setUnlocked(true)} />;
  }

  return (
    <div className="min-h-screen bg-[#f7f7f8] dark:bg-[#070708] text-neutral-950 dark:text-neutral-100 pb-28">
      <header className="sticky top-0 z-30 bg-[#f7f7f8]/90 dark:bg-[#070708]/90 backdrop-blur-md border-b border-neutral-200/70 dark:border-neutral-800/70">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 flex items-center justify-center shrink-0">
              <span className="text-lg font-extrabold">₹</span>
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight leading-tight truncate">
                {PAGE_TITLES[activeTab]}
              </h1>
              <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
                RupeeLog · {state.user.display_name} · {state.mode === "api" ? "SYNCED" : "LOCAL"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-1 rounded-lg bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                <FiCloudOff className="w-3 h-3" /> Offline
              </span>
            )}
            {state.outbox.length > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700">
                <FiRefreshCw className="w-3 h-3" /> {state.outbox.length}
              </span>
            )}
            {installPrompt && (
              <button
                type="button"
                onClick={async () => {
                  await installPrompt.prompt();
                  await installPrompt.userChoice;
                  setInstallPrompt(null);
                }}
                aria-label="Install RupeeLog PWA"
                title="Install app"
                className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-2.5 h-9 rounded-xl border border-neutral-950 dark:border-white bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 cursor-pointer"
              >
                <FiDownload className="w-3 h-3" /> Install
              </button>
            )}
            <button
              type="button"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0e0e11] flex items-center justify-center cursor-pointer"
            >
              {theme === "dark" ? <FiSun className="w-4 h-4" /> : <FiMoon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings"
              className="w-9 h-9 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0e0e11] flex items-center justify-center cursor-pointer"
            >
              <FiSettings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-5">
        {activeTab === "home" && (
          <HomePage
            theme={theme}
            accounts={accountsWithBalances}
            netWorthPaise={netWorthPaise}
            planning={planning}
            monthlyBars={monthlyBars}
            rankedCategories={rankedCategories}
            goals={state.goals}
            onOpenSettings={() => setSettingsOpen(true)}
            onAddGoal={async (name, target_paise) => {
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  const created = await apiCreateGoal(state.token, name, target_paise);
                  setState((prev) => ({ ...prev, goals: [...prev.goals, created] }));
                } catch (err) {
                  handleApiError(err, "Could not add goal");
                }
                return;
              }
              setState((prev) => ({
                ...prev,
                goals: [...prev.goals, { id: uid("goal"), name, target_paise, saved_paise: 0, target_date: null }],
              }));
            }}
            onContributeGoal={async (goalId, addPaise) => {
              const target = state.goals.find((g) => g.id === goalId);
              if (!target) return;
              const nextSaved = target.saved_paise + addPaise;
              setState((prev) => ({
                ...prev,
                goals: prev.goals.map((g) => (g.id === goalId ? { ...g, saved_paise: nextSaved } : g)),
              }));
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  await apiUpdateGoal(state.token, goalId, nextSaved);
                } catch (err) {
                  handleApiError(err, "Could not update goal");
                }
              }
            }}
            onDeleteGoal={async (goalId) => {
              setState((prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== goalId) }));
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  await apiDeleteGoal(state.token, goalId);
                } catch (err) {
                  handleApiError(err, "Could not delete goal");
                }
              }
            }}
          />
        )}

        {activeTab === "transactions" && (
          <TransactionsPage
            transactions={state.transactions}
            accounts={state.accounts}
            categories={state.categories}
            onEdit={(txn) => {
              setEditingTxn(txn);
              setSheetOpen(true);
            }}
            onDelete={(id) => void handleDeleteTxn(id)}
          />
        )}

        {activeTab === "splits" && (
          <SplitsPage
            groups={state.groups}
            debts={state.debts}
            onCreateGroup={async (name) => {
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  const created = await apiCreateGroup(state.token, name);
                  setState((prev) => ({ ...prev, groups: [...prev.groups, created] }));
                } catch (err) {
                  handleApiError(err, "Could not create group");
                }
                return;
              }
              setState((prev) => ({
                ...prev,
                groups: [
                  ...prev.groups,
                  {
                    id: uid("grp"),
                    name,
                    members: [{ id: uid("m"), name: prev.user?.display_name || "You", upi_id: prev.user?.upi_id || "" }],
                    splits: [],
                    settlements: [],
                  },
                ],
              }));
            }}
            onAddMember={async (groupId, name, upi_id) => {
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  const mem = await apiAddMember(state.token, groupId, name, upi_id);
                  setState((prev) => ({
                    ...prev,
                    groups: prev.groups.map((g) => (g.id === groupId ? { ...g, members: [...g.members, mem] } : g)),
                  }));
                } catch (err) {
                  handleApiError(err, "Could not add member");
                }
                return;
              }
              setState((prev) => ({
                ...prev,
                groups: prev.groups.map((g) =>
                  g.id === groupId ? { ...g, members: [...g.members, { id: uid("m"), name, upi_id }] } : g
                ),
              }));
            }}
            onAddSplit={async (groupId, description, total_paise, paid_by_id, split_type, shares) => {
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  await apiCreateSplit(state.token, groupId, description, total_paise, paid_by_id, split_type, shares, todayISO());
                  await hydrateFromApi(state.token);
                } catch (err) {
                  handleApiError(err, "Could not add split");
                }
                return;
              }
              setState((prev) => ({
                ...prev,
                groups: prev.groups.map((g) =>
                  g.id === groupId
                    ? {
                        ...g,
                        splits: [
                          { id: uid("sp"), group_id: groupId, description, total_paise, paid_by_id, split_type, shares, occurred_on: todayISO() },
                          ...g.splits,
                        ],
                      }
                    : g
                ),
              }));
            }}
            onSettleTransfer={async (groupId, from_member_id, to_member_id, amount_paise) => {
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  await apiCreateSettlement(state.token, groupId, from_member_id, to_member_id, amount_paise);
                  await hydrateFromApi(state.token);
                } catch (err) {
                  handleApiError(err, "Could not settle transfer");
                }
                return;
              }
              setState((prev) => ({
                ...prev,
                groups: prev.groups.map((g) =>
                  g.id === groupId
                    ? {
                        ...g,
                        settlements: [
                          ...g.settlements,
                          { id: uid("set"), group_id: groupId, from_member_id, to_member_id, amount_paise, upi_ref: "", settled_at: todayISO() },
                        ],
                      }
                    : g
                ),
              }));
            }}
            onAddDebt={async (debt: Omit<LedgerDebt, "id" | "settled">) => {
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  const created = await apiCreateDebt(state.token, debt);
                  setState((prev) => ({ ...prev, debts: [created, ...prev.debts] }));
                } catch (err) {
                  handleApiError(err, "Could not save entry");
                }
                return;
              }
              setState((prev) => ({
                ...prev,
                debts: [{ ...debt, id: uid("debt"), settled: false }, ...prev.debts],
              }));
            }}
            onToggleDebtSettled={async (debtId) => {
              const target = state.debts.find((d) => d.id === debtId);
              if (!target) return;
              const nextSettled = !target.settled;
              setState((prev) => ({
                ...prev,
                debts: prev.debts.map((d) => (d.id === debtId ? { ...d, settled: nextSettled } : d)),
              }));
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  await apiToggleDebt(state.token, debtId, nextSettled);
                } catch (err) {
                  handleApiError(err, "Could not update entry");
                }
              }
            }}
          />
        )}

        {activeTab === "insights" && (
          <InsightsPage
            token={state.token}
            mode={state.mode}
            transactions={state.transactions}
            categories={state.categories}
            recurring={state.recurring}
            onRunRecurringDue={() => void handleRunRecurringDue()}
            onToggleRecurring={async (id, active) => {
              setState((prev) => ({
                ...prev,
                recurring: prev.recurring.map((r) => (r.id === id ? { ...r, active } : r)),
              }));
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  await apiToggleRecurring(state.token, id, active);
                } catch (err) {
                  handleApiError(err, "Could not update rule");
                }
              }
            }}
            onDeleteRecurring={async (id) => {
              setState((prev) => ({ ...prev, recurring: prev.recurring.filter((r) => r.id !== id) }));
              if (state.mode === "api" && state.token && isOnline) {
                try {
                  await apiDeleteRecurring(state.token, id);
                } catch (err) {
                  handleApiError(err, "Could not delete rule");
                }
              }
            }}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelect={setActiveTab}
        onAdd={() => {
          setEditingTxn(null);
          setSheetOpen(true);
        }}
      />

      <QuickAddSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          setEditingTxn(null);
        }}
        token={state.token}
        modeType={state.mode}
        accounts={state.accounts}
        categories={state.categories}
        rules={state.rules}
        editingTxn={editingTxn}
        onSaveTxn={(draft, editId, rec) => void handleSaveTxn(draft, editId, rec)}
        onImportRows={handleImportRows}
        onAfterApiImport={() => {
          if (state.token) void hydrateFromApi(state.token);
        }}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        state={state}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        onAddAccount={async (acc: Omit<Account, "id">) => {
          if (state.mode === "api" && state.token && isOnline) {
            try {
              const created = await apiCreateAccount(state.token, acc);
              setState((prev) => ({ ...prev, accounts: [...prev.accounts, created] }));
            } catch (err) {
              handleApiError(err, "Could not add account");
            }
            return;
          }
          setState((prev) => ({ ...prev, accounts: [...prev.accounts, { ...acc, id: uid("acc") }] }));
        }}
        onUpdateAccountOpening={async (id, opening_balance_paise) => {
          setState((prev) => ({
            ...prev,
            accounts: prev.accounts.map((a) => (a.id === id ? { ...a, opening_balance_paise } : a)),
          }));
          if (state.mode === "api" && state.token && isOnline) {
            try {
              await apiUpdateAccount(state.token, id, { opening_balance_paise });
            } catch (err) {
              handleApiError(err, "Could not update opening balance");
            }
          }
        }}
        onDeleteAccount={async (id) => {
          setState((prev) => ({ ...prev, accounts: prev.accounts.filter((a) => a.id !== id) }));
          if (state.mode === "api" && state.token && isOnline) {
            try {
              await apiDeleteAccount(state.token, id);
            } catch (err) {
              handleApiError(err, "Could not delete account");
            }
          }
        }}
        onSaveBudget={async (budget: Omit<Budget, "id">) => {
          const existing = state.budgets.find(
            (b) => b.month === budget.month && b.category_id === budget.category_id
          );
          if (state.mode === "api" && state.token && isOnline) {
            try {
              const saved = await apiUpsertBudget(state.token, existing?.id ?? null, budget);
              setState((prev) => {
                const idx = prev.budgets.findIndex((b) => b.id === saved.id);
                const next = [...prev.budgets];
                if (idx >= 0) next[idx] = saved;
                else next.push(saved);
                return { ...prev, budgets: next };
              });
            } catch (err) {
              handleApiError(err, "Could not save budget");
            }
            return;
          }
          setState((prev) => {
            const idx = prev.budgets.findIndex(
              (b) => b.month === budget.month && b.category_id === budget.category_id
            );
            const next = [...prev.budgets];
            if (idx >= 0) next[idx] = { ...next[idx], limit_paise: budget.limit_paise };
            else next.push({ ...budget, id: uid("bud") });
            return { ...prev, budgets: next };
          });
        }}
        onDeleteBudget={async (id) => {
          setState((prev) => ({ ...prev, budgets: prev.budgets.filter((b) => b.id !== id) }));
          if (state.mode === "api" && state.token && isOnline) {
            try {
              await apiDeleteBudget(state.token, id);
            } catch (err) {
              handleApiError(err, "Could not delete budget");
            }
          }
        }}
        onExport={async (fmt) => {
          if (state.token) {
            try {
              await apiDownloadExport(state.token, fmt);
            } catch (err) {
              handleApiError(err, "Export failed");
            }
          }
        }}
        onSetPinHash={(pin_hash) => {
          setState((prev) => ({ ...prev, pin_hash }));
          flash(pin_hash ? "App lock enabled" : "App lock disabled");
        }}
        onUpdateProfile={async (display_name, upi_id) => {
          setState((prev) =>
            prev.user ? { ...prev, user: { ...prev.user, display_name, upi_id } } : prev
          );
          if (state.mode === "api" && state.token && isOnline) {
            try {
              await apiUpdateProfile(state.token, display_name, upi_id);
            } catch (err) {
              handleApiError(err, "Could not update profile");
              return;
            }
          }
          flash("Profile saved");
        }}
        onSignOut={() => {
          setSettingsOpen(false);
          setState((prev) => ({ ...prev, user: null, token: null }));
        }}
        onDeleteAllData={async () => {
          if (state.mode === "api" && state.token && isOnline) {
            try {
              await apiDeleteUserAccount(state.token);
            } catch (err) {
              handleApiError(err, "Server delete failed");
              return;
            }
          }
          clearState();
          setSettingsOpen(false);
          setState({ ...createSeedState(), user: null, token: null, mode: "local", transactions: [], budgets: [], goals: [], recurring: [], groups: [], debts: [] });
        }}
      />

      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 text-xs font-medium shadow-xl whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
