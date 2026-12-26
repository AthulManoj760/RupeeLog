import { useMemo, useState } from "react";
import { FiEdit2, FiMoreHorizontal, FiSearch, FiTrash2 } from "react-icons/fi";
import { groupTransactionsByDate } from "../lib/dates";
import { formatINR } from "../lib/money";
import type { Account, Category, Transaction } from "../types";

interface TransactionsPageProps {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  onEdit: (txn: Transaction) => void;
  onDelete: (id: string) => void;
}

export function TransactionsPage({
  transactions,
  accounts,
  categories,
  onEdit,
  onDelete,
}: TransactionsPageProps) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "expense" | "income" | "transfer">("all");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((t) => {
      if (kindFilter !== "all" && t.kind !== kindFilter) return false;
      if (!q) return true;
      const catName = (catMap.get(t.category_id) ?? "").toLowerCase();
      const accName = (accMap.get(t.account_id) ?? "").toLowerCase();
      return (
        t.merchant.toLowerCase().includes(q) ||
        t.note.toLowerCase().includes(q) ||
        catName.includes(q) ||
        accName.includes(q)
      );
    });
  }, [transactions, kindFilter, query, catMap, accMap]);

  const groups = useMemo(() => groupTransactionsByDate(filtered), [filtered]);

  return (
    <div className="space-y-5" onClick={() => openMenuId && setOpenMenuId(null)}>
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <FiSearch className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search merchant, note, category, or account..."
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:border-neutral-950 dark:focus:border-white"
          />
        </div>

        <div className="flex gap-1.5 bg-white dark:bg-[#0e0e11] p-1 rounded-2xl border border-neutral-200 dark:border-neutral-800">
          {(["all", "expense", "income", "transfer"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium capitalize transition cursor-pointer ${
                kindFilter === k
                  ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
                  : "text-neutral-500 hover:text-neutral-950 dark:hover:text-white"
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-800 py-14 text-center">
          <p className="text-sm font-medium text-neutral-400">No matching entries found</p>
          <p className="text-[11px] text-neutral-400 mt-1">Tap + below to record a transaction</p>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => {
            const dayNet = group.items.reduce(
              (sum, t) => sum + (t.kind === "income" ? t.amount_paise : t.kind === "expense" ? -t.amount_paise : 0),
              0
            );
            return (
              <section key={group.date} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-[11px] font-mono uppercase tracking-[0.18em] text-neutral-500">
                    {group.label}
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                    {formatINR(dayNet, { showSign: true })}
                  </span>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 divide-y divide-neutral-100 dark:divide-neutral-800/70">
                  {group.items.map((txn) => {
                    const isIncome = txn.kind === "income";
                    const isTransfer = txn.kind === "transfer";
                    const categoryLabel = isTransfer ? "Transfer" : catMap.get(txn.category_id) ?? "Others";
                    const accountLabel = isTransfer
                      ? `${accMap.get(txn.account_id) ?? "Account"} → ${accMap.get(txn.to_account_id ?? "") ?? "Account"}`
                      : accMap.get(txn.account_id) ?? "Account";
                    // Show merchant or note as primary title — NEVER repeat category twice!
                    const primaryTitle = txn.merchant.trim() || txn.note.trim() || categoryLabel;
                    const showCategoryChip = primaryTitle.toLowerCase() !== categoryLabel.toLowerCase();

                    return (
                      <div key={txn.id} className="relative p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50 truncate">
                              {primaryTitle}
                            </p>
                            {txn.pending_sync && (
                              <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-500 shrink-0">
                                Pending sync
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 mt-0.5 truncate">
                            {showCategoryChip && <span>{categoryLabel}</span>}
                            {showCategoryChip && <span className="opacity-40">·</span>}
                            <span>{accountLabel}</span>
                            {txn.note && txn.merchant && (
                              <>
                                <span className="opacity-40">·</span>
                                <span className="truncate italic">{txn.note}</span>
                              </>
                            )}
                            {txn.source === "recurring" && (
                              <span className="text-[9px] font-mono uppercase px-1.5 py-0.2 rounded border border-neutral-200 dark:border-neutral-700 ml-1">
                                recurring
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-base font-bold tracking-tight tabular-nums ${
                              isIncome
                                ? "text-neutral-950 dark:text-white"
                                : "text-neutral-600 dark:text-neutral-300"
                            }`}
                          >
                            {isTransfer ? "⇄ " : isIncome ? "+" : "−"}
                            {formatINR(txn.amount_paise)}
                          </span>

                          <div className="relative">
                            <button
                              type="button"
                              aria-label="Entry actions"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuId(openMenuId === txn.id ? null : txn.id);
                              }}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer"
                            >
                              <FiMoreHorizontal className="w-4 h-4" />
                            </button>

                            {openMenuId === txn.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-9 z-20 w-36 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-700 shadow-xl py-1"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onEdit(txn);
                                  }}
                                  className="w-full px-3 py-2 text-left text-xs flex items-center gap-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                                >
                                  <FiEdit2 className="w-3.5 h-3.5" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onDelete(txn.id);
                                  }}
                                  className="w-full px-3 py-2 text-left text-xs flex items-center gap-2 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                                >
                                  <FiTrash2 className="w-3.5 h-3.5" /> Delete
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
