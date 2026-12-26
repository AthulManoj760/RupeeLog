import { FiCreditCard, FiDollarSign, FiSmartphone } from "react-icons/fi";
import type { AccountWithBalance } from "../lib/analytics";
import { formatINR } from "../lib/money";

interface AccountsStripProps {
  accounts: AccountWithBalance[];
  onManage: () => void;
}

function accountIcon(kind: AccountWithBalance["kind"]) {
  if (kind === "cash") return <FiDollarSign className="w-3.5 h-3.5" />;
  if (kind === "wallet") return <FiSmartphone className="w-3.5 h-3.5" />;
  return <FiCreditCard className="w-3.5 h-3.5" />;
}

export function AccountsStrip({ accounts, onManage }: AccountsStripProps) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400">
          Accounts
        </h2>
        <button
          type="button"
          onClick={onManage}
          className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white underline underline-offset-4 cursor-pointer"
        >
          Manage balances
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {accounts.map((acc) => (
          <div
            key={acc.id}
            className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-4 flex flex-col justify-between transition hover:border-neutral-400 dark:hover:border-neutral-600"
          >
            <div className="flex items-center justify-between gap-2 text-neutral-500 dark:text-neutral-400">
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-medium">
                {accountIcon(acc.kind)}
                {acc.kind}
              </span>
              {acc.last4 && (
                <span className="text-[10px] font-mono opacity-70">••{acc.last4}</span>
              )}
            </div>

            <div className="mt-3">
              <p className="text-xs text-neutral-600 dark:text-neutral-300 truncate font-medium">
                {acc.name}
              </p>
              <p className="text-lg font-bold tracking-tight text-neutral-950 dark:text-neutral-50 tabular-nums mt-0.5">
                {formatINR(acc.current_balance_paise)}
              </p>
              <p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-1 tabular-nums">
                Opened {formatINR(acc.opening_balance_paise)}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
