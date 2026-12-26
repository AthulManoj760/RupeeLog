import { useState } from "react";
import { FiDownload, FiLock, FiLogOut, FiMoon, FiPlus, FiSun, FiTrash2, FiX } from "react-icons/fi";
import { currentMonthKey } from "../lib/dates";
import { formatINR, inrToPaise, paiseToExportStr } from "../lib/money";
import { sha256Hex } from "../lib/storage";
import type { Account, AccountKind, Budget, LedgerState } from "../types";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  state: LedgerState;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onAddAccount: (acc: Omit<Account, "id">) => void;
  onUpdateAccountOpening: (id: string, openingPaise: number) => void;
  onDeleteAccount: (id: string) => void;
  onSaveBudget: (budget: Omit<Budget, "id">) => void;
  onDeleteBudget: (id: string) => void;
  onExport: (fmt: "csv" | "json") => void;
  onSetPinHash: (hash: string) => void;
  onDeleteAllData: () => void;
  onSignOut: () => void;
  onUpdateProfile: (displayName: string, upiId: string) => void;
}

export function SettingsDrawer({
  open,
  onClose,
  state,
  theme,
  onToggleTheme,
  onAddAccount,
  onUpdateAccountOpening,
  onDeleteAccount,
  onSaveBudget,
  onDeleteBudget,
  onExport,
  onSetPinHash,
  onDeleteAllData,
  onSignOut,
  onUpdateProfile,
}: SettingsDrawerProps) {
  const [name, setName] = useState(state.user?.display_name ?? "");
  const [upi, setUpi] = useState(state.user?.upi_id ?? "");
  const [accName, setAccName] = useState("");
  const [accKind, setAccKind] = useState<AccountKind>("bank");
  const [accOpening, setAccOpening] = useState("");
  const [budgetCat, setBudgetCat] = useState<string>("__overall__");
  const [budgetAmt, setBudgetAmt] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!open) return null;

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    const accMap = new Map(state.accounts.map((a) => [a.id, a.name]));
    const catMap = new Map(state.categories.map((c) => [c.id, c.name]));
    const lines = ["Date,Kind,Merchant,Note,Category,Account,AmountINR,Source"];
    for (const t of state.transactions) {
      lines.push(
        [
          t.occurred_on,
          t.kind,
          `"${t.merchant.replace(/"/g, '""')}"`,
          `"${t.note.replace(/"/g, '""')}"`,
          `"${catMap.get(t.category_id) ?? ""}"`,
          `"${accMap.get(t.account_id) ?? ""}"`,
          paiseToExportStr(t.amount_paise),
          t.source,
        ].join(",")
      );
    }
    downloadBlob(lines.join("\n"), "rupeelog-export.csv", "text/csv");
  };

  const exportJson = () => {
    downloadBlob(JSON.stringify(state, null, 2), "rupeelog-backup.json", "application/json");
  };

  const handleSetPin = async () => {
    if (!pinInput) {
      onSetPinHash("");
      return;
    }
    if (pinInput.length < 4) return;
    const h = await sha256Hex(pinInput);
    onSetPinHash(h);
    setPinInput("");
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white dark:bg-[#0e0e11] border-l border-neutral-200 dark:border-neutral-800 h-full overflow-y-auto p-6 space-y-7">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
            Settings & Trust
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-center cursor-pointer"
          >
            <FiX className="w-4 h-4" />
          </button>
        </div>

        {/* Profile & Theme */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">Profile</h3>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs cursor-pointer"
            >
              {theme === "dark" ? <FiSun className="w-3.5 h-3.5" /> : <FiMoon className="w-3.5 h-3.5" />}
              {theme === "dark" ? "Light" : "Dark"}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Display name"
              className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
            />
            <input
              value={upi}
              onChange={(e) => setUpi(e.target.value)}
              placeholder="you@upi"
              className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-mono"
            />
          </div>
          <button
            type="button"
            onClick={() => onUpdateProfile(name.trim() || "You", upi.trim())}
            className="px-4 py-2 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-[11px] font-medium uppercase tracking-wider cursor-pointer"
          >
            Save profile
          </button>
        </section>

        {/* Accounts */}
        <section className="space-y-3 pt-4 border-t border-neutral-100 dark:border-neutral-800">
          <h3 className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">Accounts & Opening Balances</h3>
          <div className="space-y-2">
            {state.accounts.map((acc) => (
              <div key={acc.id} className="flex items-center justify-between gap-2 p-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
                <div>
                  <p className="text-xs font-medium">{acc.name}</p>
                  <p className="text-[10px] text-neutral-400 uppercase">{acc.kind} · Opening {formatINR(acc.opening_balance_paise)}</p>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  defaultValue={Math.round(acc.opening_balance_paise / 100)}
                  onBlur={(e) => onUpdateAccountOpening(acc.id, inrToPaise(e.target.value))}
                  className="w-24 text-right px-2 py-1 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs tabular-nums"
                  title="Edit opening balance (₹)"
                />
                {state.accounts.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Delete ${acc.name}`}
                    onClick={() => onDeleteAccount(acc.id)}
                    className="text-neutral-400 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                  >
                    <FiTrash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder="Account name"
              className="px-2.5 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
            />
            <select
              value={accKind}
              onChange={(e) => setAccKind(e.target.value as AccountKind)}
              className="px-2 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
            >
              <option value="bank">Bank</option>
              <option value="cash">Cash</option>
              <option value="wallet">Wallet</option>
              <option value="credit">Credit</option>
            </select>
            <input
              value={accOpening}
              onChange={(e) => setAccOpening(e.target.value)}
              placeholder="Opening ₹"
              className="px-2.5 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs tabular-nums"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!accName.trim()) return;
              onAddAccount({
                name: accName.trim(),
                kind: accKind,
                opening_balance_paise: inrToPaise(accOpening || "0"),
                aliases: `${accKind},${accName.trim().toLowerCase()}`,
              });
              setAccName("");
              setAccOpening("");
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-[11px] font-medium uppercase tracking-wider cursor-pointer"
          >
            <FiPlus className="w-3.5 h-3.5" /> Add account
          </button>
        </section>

        {/* Budgets */}
        <section className="space-y-3 pt-4 border-t border-neutral-100 dark:border-neutral-800">
          <h3 className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">
            Budgets ({currentMonthKey()})
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={budgetCat}
              onChange={(e) => setBudgetCat(e.target.value)}
              className="px-2.5 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
            >
              <option value="__overall__">Monthly Total</option>
              {state.categories.filter((c) => c.kind === "expense").map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              value={budgetAmt}
              onChange={(e) => setBudgetAmt(e.target.value)}
              placeholder="Limit ₹"
              className="px-2.5 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs tabular-nums"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const limit = inrToPaise(budgetAmt);
              if (limit <= 0) return;
              onSaveBudget({
                month: currentMonthKey(),
                category_id: budgetCat === "__overall__" ? null : budgetCat,
                limit_paise: limit,
              });
              setBudgetAmt("");
            }}
            className="px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-[11px] font-medium uppercase tracking-wider cursor-pointer"
          >
            Set budget
          </button>

          {state.budgets.filter((b) => b.month === currentMonthKey()).length > 0 && (
            <div className="space-y-1.5 pt-2">
              {state.budgets
                .filter((b) => b.month === currentMonthKey())
                .map((b) => {
                  const label = b.category_id
                    ? state.categories.find((c) => c.id === b.category_id)?.name ?? "Category"
                    : "Monthly Total";
                  return (
                    <div key={b.id} className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                      <span>{label} · {formatINR(b.limit_paise)}</span>
                      <button
                        type="button"
                        onClick={() => onDeleteBudget(b.id)}
                        className="text-neutral-400 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                      >
                        <FiTrash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </section>

        {/* App Lock */}
        <section className="space-y-3 pt-4 border-t border-neutral-100 dark:border-neutral-800">
          <h3 className="text-[10px] uppercase tracking-[0.2em] text-neutral-500 inline-flex items-center gap-1.5">
            <FiLock className="w-3 h-3" /> App Lock
          </h3>
          <div className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
              placeholder={state.pin_hash ? "New PIN (empty removes)" : "Set 4-digit PIN"}
              className="flex-1 px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
            />
            <button
              type="button"
              onClick={handleSetPin}
              className="px-3.5 py-2 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-[11px] font-medium uppercase cursor-pointer"
            >
              {state.pin_hash && !pinInput ? "Disable" : "Save"}
            </button>
          </div>
        </section>

        {/* Export & Delete */}
        <section className="space-y-3 pt-4 border-t border-neutral-100 dark:border-neutral-800">
          <h3 className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">Data & Privacy</h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => (state.mode === "api" && state.token ? onExport("csv") : exportCsv())}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs cursor-pointer"
            >
              <FiDownload className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => (state.mode === "api" && state.token ? onExport("json") : exportJson())}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs cursor-pointer"
            >
              <FiDownload className="w-3.5 h-3.5" /> Export JSON
            </button>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-medium cursor-pointer"
          >
            <FiLogOut className="w-3.5 h-3.5" /> Sign out
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
            >
              <FiTrash2 className="w-3.5 h-3.5" /> Delete account & local data
            </button>
          ) : (
            <div className="p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-400 dark:border-neutral-600 space-y-2">
              <p className="text-xs font-medium">Permanently erase all ledger records?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onDeleteAllData}
                  className="flex-1 py-2 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold cursor-pointer"
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="flex-1 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
