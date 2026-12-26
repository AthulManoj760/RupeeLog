import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("RupeeLog runtime error:", error, info);
  }

  private handleReset = async () => {
    try {
      localStorage.removeItem("rupeelog_v2_ledger");
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } finally {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#f7f7f8] dark:bg-[#070708] text-neutral-950 dark:text-neutral-100">
        <div className="w-full max-w-md rounded-2xl border border-neutral-300 dark:border-neutral-800 bg-white dark:bg-[#0e0e11] p-6 space-y-4">
          <h1 className="text-lg font-bold tracking-tight">Something went wrong</h1>
          <p className="text-xs font-mono break-words px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
            {this.state.error.message || "Unexpected runtime error"}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex-1 py-2.5 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold cursor-pointer"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={() => void this.handleReset()}
              className="flex-1 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium cursor-pointer"
            >
              Reset cache &amp; reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
