import { useEffect, useMemo, useState } from "react";
import { FiCamera, FiFileText, FiRepeat, FiX, FiZap } from "react-icons/fi";
import { apiImportStatement, apiScanReceiptImage } from "../lib/api";
import { formatDate, todayISO } from "../lib/dates";
import { formatINR, inrToPaise, paiseToInput } from "../lib/money";
import { parseQuickAddText } from "../lib/quickAdd";
import { parseBankCsv, parseReceiptTextLocal } from "../lib/storage";
import type { Account, Category, CategoryRule, Frequency, Transaction, TxnKind } from "../types";

type SheetMode = "quick" | "manual" | "import" | "scan";

interface QuickAddSheetProps {
  open: boolean;
  onClose: () => void;
  token: string | null;
  modeType: "local" | "api";
  accounts: Account[];
  categories: Category[];
  rules: CategoryRule[];
  editingTxn: Transaction | null;
  onSaveTxn: (txn: Omit<Transaction, "id">, editId?: string, makeRecurring?: Frequency | null) => void;
  onImportRows: (
    accountId: string,
    rows: Array<{ occurred_on: string; merchant: string; kind: "expense" | "income"; amount_paise: number }>,
    source: "csv" | "pdf"
  ) => { imported: number; duplicates: number };
  onAfterApiImport: () => void;
}

export function QuickAddSheet({
  open,
  onClose,
  token,
  modeType,
  accounts,
  categories,
  rules,
  editingTxn,
  onSaveTxn,
  onImportRows,
  onAfterApiImport,
}: QuickAddSheetProps) {
  const [mode, setMode] = useState<SheetMode>("quick");
  const [quickText, setQuickText] = useState("");
  const [merchant, setMerchant] = useState("");
  const [note, setNote] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [kind, setKind] = useState<TxnKind>("expense");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id ?? "");
  const [categoryId, setCategoryId] = useState(categories.find((c) => c.kind === "expense")?.id ?? "");
  const [occurredOn, setOccurredOn] = useState(todayISO());
  const [recurringFreq, setRecurringFreq] = useState<Frequency | "">("");

  const [importStatus, setImportStatus] = useState("");
  const [receiptText, setReceiptText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setImportStatus("");
    setBusy(false);
    if (editingTxn) {
      setMode("manual");
      setMerchant(editingTxn.merchant);
      setNote(editingTxn.note);
      setAmountInput(paiseToInput(editingTxn.amount_paise));
      setKind(editingTxn.kind);
      setAccountId(editingTxn.account_id);
      setToAccountId(editingTxn.to_account_id ?? accounts.find((a) => a.id !== editingTxn.account_id)?.id ?? "");
      setCategoryId(editingTxn.category_id);
      setOccurredOn(editingTxn.occurred_on);
      setRecurringFreq("");
    } else {
      const def = accounts.find((a) => a.is_default)?.id ?? accounts[0]?.id ?? "";
      setMode("quick");
      setQuickText("");
      setMerchant("");
      setNote("");
      setAmountInput("");
      setKind("expense");
      setAccountId(def);
      setToAccountId(accounts.find((a) => a.id !== def)?.id ?? "");
      setCategoryId(categories.find((c) => c.kind === "expense")?.id ?? "");
      setOccurredOn(todayISO());
      setRecurringFreq("");
      setReceiptText("");
    }
  }, [open, editingTxn, accounts, categories]);

  const preview = useMemo(
    () => parseQuickAddText(quickText, accounts, categories, rules),
    [quickText, accounts, categories, rules]
  );

  if (!open) return null;

  const filteredCategories = categories.filter((c) => c.kind === (kind === "income" ? "income" : "expense"));

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview || !preview.account) {
      setError('Type something like "chai 20 gpay" or "+25000 stipend hdfc".');
      return;
    }
    onSaveTxn({
      account_id: preview.account.id,
      category_id: preview.category?.id ?? filteredCategories[0]?.id ?? "",
      kind: preview.kind,
      amount_paise: preview.amount_paise,
      merchant: preview.merchant,
      note: "",
      occurred_on: preview.occurred_on,
      source: "quick_add",
    });
    onClose();
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const paise = inrToPaise(amountInput);
    if (paise <= 0) {
      setError("Enter a valid positive amount.");
      return;
    }
    if (kind === "transfer") {
      if (!accountId || !toAccountId || accountId === toAccountId) {
        setError("Choose two different accounts for a transfer.");
        return;
      }
      const fromName = accounts.find((a) => a.id === accountId)?.name ?? "Account";
      const toName = accounts.find((a) => a.id === toAccountId)?.name ?? "Account";
      onSaveTxn(
        {
          account_id: accountId,
          to_account_id: toAccountId,
          category_id: "",
          kind: "transfer",
          amount_paise: paise,
          merchant: merchant.trim() || `${fromName} → ${toName}`,
          note: note.trim(),
          occurred_on: occurredOn,
          source: editingTxn?.source ?? "manual",
        },
        editingTxn?.id,
        null
      );
      onClose();
      return;
    }
    if (!merchant.trim()) {
      setError("Add a merchant or short description.");
      return;
    }
    onSaveTxn(
      {
        account_id: accountId || accounts[0]?.id || "",
        category_id: categoryId || filteredCategories[0]?.id || "",
        kind,
        amount_paise: paise,
        merchant: merchant.trim(),
        note: note.trim(),
        occurred_on: occurredOn,
        source: editingTxn?.source ?? "manual",
      },
      editingTxn?.id,
      recurringFreq || null
    );
    onClose();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setImportStatus("");

    // Use Django backend for PDF & CSV when connected
    if (modeType === "api" && token) {
      setBusy(true);
      try {
        const res = await apiImportStatement(token, accountId || accounts[0]?.id || "", file);
        setImportStatus(
          `Imported ${res.imported} of ${res.total_parsed} entries. Skipped ${res.duplicates_skipped} duplicate${res.duplicates_skipped === 1 ? "" : "s"}.`
        );
        onAfterApiImport();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Statement import failed.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (file.name.toLowerCase().endsWith(".pdf")) {
      setImportStatus("Connect to the Django backend for PDF parsing via PyMuPDF (/api/v1/import/), or upload a CSV statement offline.");
      return;
    }
    const text = await file.text();
    const rows = parseBankCsv(text);
    if (rows.length === 0) {
      setError("No valid rows found. Expect columns: date, description, amount (or debit/credit).");
      return;
    }
    const res = onImportRows(accountId || accounts[0]?.id || "", rows, "csv");
    setImportStatus(`Imported ${res.imported} entries. Skipped ${res.duplicates} duplicate${res.duplicates === 1 ? "" : "s"}.`);
  };

  const handleReceiptImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    if (modeType !== "api" || !token) {
      setError("Connect to the Django backend for image OCR (Tesseract), or paste the receipt text below.");
      return;
    }
    setBusy(true);
    try {
      const parsed = await apiScanReceiptImage(token, file);
      setMerchant(parsed.merchant || "Receipt");
      if (parsed.amount_paise) setAmountInput(paiseToInput(parsed.amount_paise));
      if (parsed.occurred_on) setOccurredOn(parsed.occurred_on);
      if (parsed.category_id) setCategoryId(String(parsed.category_id));
      setNote(parsed.upi_ref ? `UPI Ref: ${parsed.upi_ref}` : "Scanned receipt");
      setKind("expense");
      setMode("manual");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan image.");
    } finally {
      setBusy(false);
    }
  };

  const handleParseReceipt = () => {
    if (!receiptText.trim()) {
      setError("Paste text from a receipt or UPI screenshot first.");
      return;
    }
    const parsed = parseReceiptTextLocal(receiptText);
    if (parsed.amount_paise <= 0) {
      setError("Could not detect an amount in that text.");
      return;
    }
    setMerchant(parsed.merchant);
    setAmountInput(paiseToInput(parsed.amount_paise));
    setOccurredOn(parsed.occurred_on);
    setNote(parsed.upi_ref ? `UPI Ref: ${parsed.upi_ref}` : "Scanned receipt");
    setKind("expense");
    setMode("manual");
  };

  const tabBtn = (m: SheetMode, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => {
        setMode(m);
        setError("");
      }}
      className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-[11px] font-medium transition cursor-pointer ${
        mode === m
          ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
          : "bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
              {editingTxn ? "Edit Entry" : "Add to Ledger"}
            </h2>
            <p className="text-[11px] text-neutral-500">All values stored in exact integer paise</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-center text-neutral-500 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
          >
            <FiX className="w-4 h-4" />
          </button>
        </div>

        {!editingTxn && (
          <div className="grid grid-cols-4 gap-2 mb-5">
            {tabBtn("quick", "Quick", <FiZap className="w-3.5 h-3.5" />)}
            {tabBtn("manual", "Full", <FiRepeat className="w-3.5 h-3.5" />)}
            {tabBtn("import", "Import", <FiFileText className="w-3.5 h-3.5" />)}
            {tabBtn("scan", "Scan", <FiCamera className="w-3.5 h-3.5" />)}
          </div>
        )}

        {error && (
          <p className="mb-4 text-xs font-mono px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200">
            {error}
          </p>
        )}

        {mode === "quick" && (
          <form onSubmit={handleQuickSubmit} className="space-y-4">
            <div>
              <label className="block text-[10px] uppercase tracking-[0.2em] text-neutral-500 mb-1.5">
                Natural entry
              </label>
              <input
                type="text"
                autoFocus
                value={quickText}
                onChange={(e) => {
                  setQuickText(e.target.value);
                  setError("");
                }}
                placeholder="chai 20 gpay"
                className="w-full px-4 py-3.5 rounded-2xl text-base bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-neutral-950 dark:text-neutral-50 focus:outline-none focus:border-neutral-950 dark:focus:border-white"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {["chai 20 gpay", "uber 180 cash", "swiggy 320 hdfc", "+5000 freelance"].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setQuickText(ex)}
                    className="text-[10px] font-mono px-2 py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>

            {preview && (
              <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 p-4 space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium text-sm text-neutral-950 dark:text-neutral-50">
                    {preview.merchant}
                  </span>
                  <span className="text-lg font-bold tracking-tight tabular-nums text-neutral-950 dark:text-neutral-50">
                    {preview.kind === "income" ? "+" : "−"}
                    {formatINR(preview.amount_paise)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] font-mono uppercase tracking-wider">
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    {preview.category?.name ?? "Others"}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    {preview.account?.name ?? "Account"}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    {formatDate(preview.occurred_on)}
                  </span>
                </div>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold uppercase tracking-widest cursor-pointer hover:opacity-90 transition"
            >
              Save Entry
            </button>
          </form>
        )}

        {mode === "manual" && (
          <form onSubmit={handleManualSubmit} className="space-y-3.5">
            <div className="grid grid-cols-3 gap-2">
              {(["expense", "income", "transfer"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setKind(k);
                    if (k !== "transfer") {
                      const first = categories.find((c) => c.kind === k);
                      if (first) setCategoryId(first.id);
                    }
                  }}
                  className={`py-2.5 rounded-xl text-[11px] font-medium uppercase tracking-wider border cursor-pointer ${
                    kind === k
                      ? "bg-neutral-950 text-white border-neutral-950 dark:bg-white dark:text-neutral-950 dark:border-white"
                      : "bg-transparent text-neutral-500 border-neutral-200 dark:border-neutral-800"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">
                  {kind === "transfer" ? "Label (optional)" : "Merchant"}
                </label>
                <input
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder={kind === "transfer" ? "ATM withdrawal" : "Blue Tokai"}
                  className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">Amount (₹)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="245.00"
                  className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">
                  {kind === "transfer" ? "From Account" : "Account"}
                </label>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              {kind === "transfer" ? (
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">To Account</label>
                  <select
                    value={toAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
                  >
                    {filteredCategories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">Date</label>
                <input
                  type="date"
                  value={occurredOn}
                  onChange={(e) => setOccurredOn(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">Note (optional)</label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional memo"
                  className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
                />
              </div>
            </div>

            {!editingTxn && kind !== "transfer" && (
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">
                  Make recurring (optional)
                </label>
                <select
                  value={recurringFreq}
                  onChange={(e) => setRecurringFreq(e.target.value as Frequency | "")}
                  className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
                >
                  <option value="">One-time entry</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold uppercase tracking-widest cursor-pointer"
            >
              {editingTxn
                ? "Update Entry (learns category)"
                : kind === "transfer"
                  ? "Record Transfer"
                  : "Save Entry"}
            </button>
          </form>
        )}

        {mode === "import" && (
          <div className="space-y-4">
            <p className="text-xs text-neutral-500 leading-relaxed">
              Import bank statements (CSV locally, or CSV/PDF via Django REST + PyMuPDF). Duplicates are skipped using SHA-256 fingerprinting.
            </p>
            <div>
              <label className="block text-[10px] uppercase tracking-widest text-neutral-500 mb-1">Target Account</label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <label className="block border border-dashed border-neutral-300 dark:border-neutral-700 rounded-2xl p-6 text-center cursor-pointer hover:border-neutral-950 dark:hover:border-white transition">
              <FiFileText className="w-6 h-6 mx-auto mb-2 text-neutral-400" />
              <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {busy ? "Importing..." : "Choose CSV or PDF statement"}
              </span>
              <input type="file" accept=".csv,.pdf" disabled={busy} onChange={handleFileUpload} className="hidden" />
            </label>
            {importStatus && (
              <p className="text-xs font-mono px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                {importStatus}
              </p>
            )}
          </div>
        )}

        {mode === "scan" && (
          <div className="space-y-3.5">
            <label className="block border border-dashed border-neutral-300 dark:border-neutral-700 rounded-2xl p-4 text-center cursor-pointer hover:border-neutral-950 dark:hover:border-white transition">
              <FiCamera className="w-5 h-5 mx-auto mb-1 text-neutral-400" />
              <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {busy ? "Scanning receipt..." : "Upload receipt or UPI screenshot (API OCR)"}
              </span>
              <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={handleReceiptImage} className="hidden" />
            </label>
            <p className="text-[10px] uppercase tracking-widest text-neutral-400 text-center">or paste extracted text</p>
            <textarea
              rows={4}
              value={receiptText}
              onChange={(e) => setReceiptText(e.target.value)}
              placeholder={"Paid to Blue Tokai Coffee\nAmount: ₹345.00\nUPI Ref: 416512345678\n26/12/2026"}
              className="w-full px-3.5 py-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-mono"
            />
            <button
              type="button"
              onClick={handleParseReceipt}
              className="w-full py-3.5 rounded-2xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold uppercase tracking-widest cursor-pointer"
            >
              Extract & Review
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
