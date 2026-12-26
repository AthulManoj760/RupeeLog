import type { RankedCategory } from "../lib/analytics";
import { formatINR } from "../lib/money";

interface CategoryChartProps {
  items: RankedCategory[];
  subtitle?: string;
}

export function CategoryChart({ items, subtitle = "Ranked spending by category" }: CategoryChartProps) {
  const maxVal = items[0]?.amount_paise ?? 1;

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-serif font-semibold text-neutral-950 dark:text-neutral-50">
            Top Categories
          </h3>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{subtitle}</p>
        </div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-400">
          RANKED
        </span>
      </div>

      {items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-10 text-center">
          <p className="text-xs text-neutral-400 italic font-serif">
            No expenses recorded for this period.
          </p>
        </div>
      ) : (
        <ul className="space-y-3.5">
          {items.slice(0, 6).map((item, idx) => {
            const widthPct = Math.max(4, Math.round((item.amount_paise * 100) / maxVal));
            return (
              <li key={item.category_id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] font-mono text-neutral-400 w-4 shrink-0">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {item.name}
                    </span>
                    <span className="text-[10px] font-mono text-neutral-400">
                      {item.share_pct}%
                    </span>
                  </div>
                  <span className="text-xs font-serif font-semibold text-neutral-950 dark:text-neutral-50 tabular-nums shrink-0">
                    {formatINR(item.amount_paise)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-neutral-100 dark:bg-neutral-900 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      idx === 0
                        ? "bg-neutral-950 dark:bg-white"
                        : idx === 1
                          ? "bg-neutral-700 dark:bg-neutral-300"
                          : "bg-neutral-400 dark:bg-neutral-600"
                    }`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
