import { FiBarChart2, FiHome, FiList, FiPlus, FiUsers } from "react-icons/fi";
import type { TabKey } from "../types";

interface BottomNavProps {
  activeTab: TabKey;
  onSelect: (tab: TabKey) => void;
  onAdd: () => void;
}

export function BottomNav({ activeTab, onSelect, onAdd }: BottomNavProps) {
  const itemClass = (key: TabKey) =>
    `flex flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium tracking-wider uppercase transition cursor-pointer ${
      activeTab === key
        ? "text-neutral-950 dark:text-white"
        : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
    }`;

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#0b0b0d]/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 safe-pb"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-5 items-center px-2">
        <button type="button" onClick={() => onSelect("home")} className={itemClass("home")}>
          <FiHome className="w-5 h-5" />
          <span>Home</span>
        </button>

        <button type="button" onClick={() => onSelect("transactions")} className={itemClass("transactions")}>
          <FiList className="w-5 h-5" />
          <span>Ledger</span>
        </button>

        <div className="flex justify-center -mt-6">
          <button
            type="button"
            onClick={onAdd}
            aria-label="Quick Add Transaction"
            className="w-14 h-14 rounded-2xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 shadow-xl shadow-neutral-950/25 dark:shadow-black/70 border-4 border-[#f7f7f8] dark:border-[#070708] flex items-center justify-center hover:scale-105 active:scale-95 transition cursor-pointer"
          >
            <FiPlus className="w-6 h-6" />
          </button>
        </div>

        <button type="button" onClick={() => onSelect("splits")} className={itemClass("splits")}>
          <FiUsers className="w-5 h-5" />
          <span>Splits</span>
        </button>

        <button type="button" onClick={() => onSelect("insights")} className={itemClass("insights")}>
          <FiBarChart2 className="w-5 h-5" />
          <span>Insights</span>
        </button>
      </div>
    </nav>
  );
}
