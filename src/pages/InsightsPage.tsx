import { useState } from "react";
import { FiRepeat, FiSend, FiTrash2, FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { askLedgerLocal, computeMonthlySummary } from "../lib/analytics";
import { apiAskInsights } from "../lib/api";
import { formatDate, formatMonth } from "../lib/dates";
import { formatINR } from "../lib/money";
import type { Category, RecurringRule, Transaction } from "../types";

interface InsightsPageProps {
  token: string | null;
  mode: "local" | "api";
  transactions: Transaction[];
  categories: Category[];
  recurring: RecurringRule[];
  onRunRecurringDue: () => void;
  onToggleRecurring: (id: string, active: boolean) => void;
  onDeleteRecurring: (id: string) => void;
}

export function InsightsPage({
  token,
  mode,
  transactions,
  categories,
  recurring,
  onRunRecurringDue,
  onToggleRecurring,
  onDeleteRecurring,
}: InsightsPageProps) {
  const [question, setQuestion] = useState("");
  const [qaResult, setQaResult] = useState<ReturnType<typeof askLedgerLocal> | null>(null);

  const summary = computeMonthlySummary(transactions, categories);

  const runQuery = async (q: string) => {
    if (!q.trim()) return;
    if (mode === "api" && token) {
      try {
        const res = await apiAskInsights(token, q.trim());
        setQaResult(res);
        return;
      } catch {
        // Fallback to local deterministic math
      }
    }
    setQaResult(askLedgerLocal(q.trim(), transactions, categories));
  };

  const handleAsk = (e: React.FormEvent) => {
    e.preventDefault();
    void runQuery(question);
  };

  return (
    <div className="space-y-6">
      {/* Ask Your Ledger */}
      <section className="rounded-3xl bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950 p-6 space-y-4">
        <div>
          <span className="text-[10px] uppercase tracking-[0.22em] text-neutral-400 dark:text-neutral-600">
            Ask Your Ledger · Code Maths Only
          </span>
          <h2 className="font-serif text-xl font-semibold mt-1">
            Query your history in plain English
          </h2>
        </div>

        <form onSubmit={handleAsk} className="flex gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="How much did I spend on travel last month?"
            className="flex-1 px-4 py-3 rounded-2xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 border border-neutral-800 dark:border-neutral-300 text-xs focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Ask"
            className="px-4 rounded-2xl bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white cursor-pointer"
          >
            <FiSend className="w-4 h-4" />
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {[
            "How much did I spend on food this month?",
            "How much did I spend on travel last month?",
            "How much did I earn this month?",
          ].map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuestion(q);
                void runQuery(q);
              }}
              className="text-[10px] font-mono px-2.5 py-1 rounded-lg border border-neutral-800 dark:border-neutral-300 text-neutral-300 dark:text-neutral-600 hover:border-neutral-500 cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>

        {qaResult && (
          <div className="rounded-2xl bg-neutral-900 dark:bg-white/90 border border-neutral-800 dark:border-neutral-300 p-4 space-y-2">
            <p className="text-sm font-medium">{qaResult.answer}</p>
            <p className="text-[10px] font-mono text-neutral-400 dark:text-neutral-600">
              Filter executed: {JSON.stringify(qaResult.filter)}
            </p>
          </div>
        )}
      </section>

      {/* Monthly Summary Highlights */}
      <section className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-serif text-lg font-semibold">Monthly Summary</h2>
            <p className="text-[11px] text-neutral-500">
              {formatMonth(summary.curMonth)} vs {formatMonth(summary.prevMonth)}
            </p>
          </div>
          <span className="font-serif text-base font-semibold tabular-nums">
            {formatINR(summary.current_total_paise)}
          </span>
        </div>

        <ul className="space-y-2">
          {summary.highlights.map((h, i) => (
            <li
              key={i}
              className="text-xs px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800"
            >
              {h}
            </li>
          ))}
        </ul>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {summary.rows.map((r) => (
            <div key={r.category} className="py-2.5 flex items-center justify-between text-xs">
              <span className="font-medium">{r.category}</span>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-neutral-400">{formatINR(r.previous_paise)}</span>
                <span className="font-semibold">{formatINR(r.current_paise)}</span>
                <span className="inline-flex items-center gap-0.5 text-[10px] font-mono w-12 justify-end text-neutral-500">
                  {r.delta_pct > 0 ? <FiTrendingUp className="w-3 h-3" /> : <FiTrendingDown className="w-3 h-3" />}
                  {r.delta_pct > 0 ? `+${r.delta_pct}%` : `${r.delta_pct}%`}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recurring Rules / Upcoming Bills */}
      <section className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-base font-semibold inline-flex items-center gap-2">
            <FiRepeat className="w-4 h-4" /> Recurring Bills
          </h2>
          <button
            type="button"
            onClick={onRunRecurringDue}
            className="text-[10px] font-mono uppercase tracking-wider px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-neutral-950 dark:hover:border-white cursor-pointer"
          >
            Run due now
          </button>
        </div>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {recurring.map((r) => (
            <div key={r.id} className={`py-3 flex items-center justify-between gap-2 text-xs ${r.active ? "" : "opacity-50"}`}>
              <div className="min-w-0">
                <p className="font-medium truncate">{r.merchant}</p>
                <p className="text-[10px] text-neutral-400">
                  {r.frequency} · Next {formatDate(r.next_run_on)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-serif font-semibold tabular-nums">{formatINR(r.amount_paise)}</span>
                <button
                  type="button"
                  onClick={() => onToggleRecurring(r.id, !r.active)}
                  className="text-[10px] font-mono px-2 py-0.5 rounded border border-neutral-200 dark:border-neutral-700 cursor-pointer"
                >
                  {r.active ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${r.merchant}`}
                  onClick={() => onDeleteRecurring(r.id)}
                  className="text-neutral-400 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                >
                  <FiTrash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
