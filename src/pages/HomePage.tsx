import { useState } from "react";
import { FiAlertTriangle, FiPlus, FiTarget, FiTrash2 } from "react-icons/fi";
import { AccountsStrip } from "../components/AccountsStrip";
import { CashFlowChart } from "../components/CashFlowChart";
import { CategoryChart } from "../components/CategoryChart";
import type { AccountWithBalance, MonthlyBarPoint, PlanningSnapshot, RankedCategory } from "../lib/analytics";
import { formatDate, formatMonth } from "../lib/dates";
import { formatINR, inrToPaise } from "../lib/money";
import type { SavingsGoal } from "../types";

interface HomePageProps {
  theme: "light" | "dark";
  accounts: AccountWithBalance[];
  netWorthPaise: number;
  planning: PlanningSnapshot;
  monthlyBars: MonthlyBarPoint[];
  rankedCategories: RankedCategory[];
  goals: SavingsGoal[];
  onOpenSettings: () => void;
  onAddGoal: (name: string, targetPaise: number) => void;
  onContributeGoal: (goalId: string, addPaise: number) => void;
  onDeleteGoal: (goalId: string) => void;
}

export function HomePage({
  theme,
  accounts,
  netWorthPaise,
  planning,
  monthlyBars,
  rankedCategories,
  goals,
  onOpenSettings,
  onAddGoal,
  onContributeGoal,
  onDeleteGoal,
}: HomePageProps) {
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [showGoalForm, setShowGoalForm] = useState(false);

  return (
    <div className="space-y-6">
      {/* Hero Net Worth + Safe to Spend Today */}
      <section className="grid grid-cols-1 sm:grid-cols-5 gap-4">
        <div className="sm:col-span-3 rounded-3xl bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950 p-6 shadow-xl shadow-neutral-950/15 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.22em] text-neutral-400 dark:text-neutral-600 font-medium">
              Net Worth · {accounts.length} Accounts
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-neutral-800 dark:border-neutral-300 text-neutral-400 dark:text-neutral-600">
              {formatMonth(planning.month)}
            </span>
          </div>

          <p className="font-serif text-4xl font-semibold tracking-tight tabular-nums my-4">
            {formatINR(netWorthPaise)}
          </p>

          <div className="pt-3 border-t border-neutral-800 dark:border-neutral-300 flex items-center justify-between text-[11px] text-neutral-400 dark:text-neutral-600 tabular-nums">
            <span>Inflow {formatINR(planning.month_income_paise)}</span>
            <span>Outflow {formatINR(planning.month_expense_paise)}</span>
          </div>
        </div>

        <div className="sm:col-span-2 rounded-3xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-6 flex flex-col justify-between">
          <span className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 font-medium">
            Safe to spend today
          </span>
          <p className="font-serif text-3xl font-semibold tracking-tight tabular-nums text-neutral-950 dark:text-neutral-50 my-3">
            {formatINR(planning.safe_to_spend_today_paise)}
          </p>
          <p className="text-[11px] text-neutral-500 leading-relaxed tabular-nums">
            {formatINR(planning.money_left_paise)} left − {formatINR(planning.upcoming_bills_paise)} upcoming bills ÷ {planning.days_left} days
          </p>
        </div>
      </section>

      {/* Budget Alerts (80% / 100%) */}
      {planning.alerts.length > 0 && (
        <section className="space-y-2">
          {planning.alerts.map((alert, idx) => (
            <div
              key={idx}
              className={`rounded-2xl p-3.5 border flex items-center justify-between gap-3 ${
                alert.level === "100"
                  ? "bg-neutral-950 text-white border-neutral-950 dark:bg-white dark:text-neutral-950 dark:border-white"
                  : "bg-neutral-100 text-neutral-900 border-neutral-300 dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700"
              }`}
            >
              <div className="flex items-center gap-2.5 text-xs">
                <FiAlertTriangle className="w-4 h-4 shrink-0" />
                <span>{alert.message}</span>
              </div>
              <span className="text-[10px] font-mono uppercase tracking-widest shrink-0">
                {alert.level}%
              </span>
            </div>
          ))}
        </section>
      )}

      {/* Accounts Strip (Bank, Cash, Wallet with Opening Balances) */}
      <AccountsStrip accounts={accounts} onManage={onOpenSettings} />

      {/* Charts: Monthly Bars + Ranked Category Bars */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <CashFlowChart data={monthlyBars} theme={theme} />
        <CategoryChart
          items={rankedCategories}
          subtitle={`${formatMonth(planning.month)} · Ranked by INR spent`}
        />
      </section>

      {/* Budget Progress */}
      {planning.budgets.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-serif font-semibold text-neutral-950 dark:text-neutral-50">
              Monthly Budgets
            </h2>
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[11px] text-neutral-500 underline underline-offset-4 cursor-pointer"
            >
              Edit limits
            </button>
          </div>
          <div className="space-y-3">
            {planning.budgets.map((b) => (
              <div key={b.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium">{b.label}</span>
                  <span className="tabular-nums text-neutral-500">
                    <strong className="text-neutral-950 dark:text-neutral-50">{formatINR(b.spent_paise)}</strong> / {formatINR(b.limit_paise)} ({b.percent}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-900 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-neutral-950 dark:bg-white transition-all"
                    style={{ width: `${Math.min(100, b.percent)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Savings Goals */}
      <section className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-serif font-semibold text-neutral-950 dark:text-neutral-50 inline-flex items-center gap-2">
            <FiTarget className="w-4 h-4" /> Savings Goals
          </h2>
          <button
            type="button"
            onClick={() => setShowGoalForm(!showGoalForm)}
            className="inline-flex items-center gap-1 text-[11px] text-neutral-500 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
          >
            <FiPlus className="w-3.5 h-3.5" /> New goal
          </button>
        </div>

        {showGoalForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const target = inrToPaise(goalTarget);
              if (!goalName.trim() || target <= 0) return;
              onAddGoal(goalName.trim(), target);
              setGoalName("");
              setGoalTarget("");
              setShowGoalForm(false);
            }}
            className="grid grid-cols-3 gap-2"
          >
            <input
              value={goalName}
              onChange={(e) => setGoalName(e.target.value)}
              placeholder="Goal name"
              className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
            />
            <input
              value={goalTarget}
              onChange={(e) => setGoalTarget(e.target.value)}
              placeholder="Target ₹"
              className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs tabular-nums"
            />
            <button
              type="submit"
              className="rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-medium cursor-pointer"
            >
              Add
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {goals.map((g) => {
            const pct = g.target_paise > 0 ? Math.min(100, Math.round((g.saved_paise * 100) / g.target_paise)) : 0;
            return (
              <div key={g.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">{g.name}</p>
                    {g.target_date && (
                      <p className="text-[10px] text-neutral-400 mt-0.5">Target {formatDate(g.target_date)}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono text-neutral-500">{pct}%</span>
                    <button
                      type="button"
                      aria-label={`Delete ${g.name}`}
                      onClick={() => onDeleteGoal(g.id)}
                      className="text-neutral-400 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                    >
                      <FiTrash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-900 overflow-hidden">
                  <div className="h-full rounded-full bg-neutral-950 dark:bg-white" style={{ width: `${pct}%` }} />
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-neutral-500">
                    {formatINR(g.saved_paise)} / {formatINR(g.target_paise)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onContributeGoal(g.id, 50000)}
                    className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:border-neutral-950 dark:hover:border-white cursor-pointer"
                  >
                    +₹500
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
