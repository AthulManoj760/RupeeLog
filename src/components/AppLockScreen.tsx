import { useState } from "react";
import { FiLock } from "react-icons/fi";
import { sha256Hex } from "../lib/storage";

interface AppLockScreenProps {
  pinHash: string;
  onUnlock: () => void;
}

export function AppLockScreen({ pinHash, onUnlock }: AppLockScreenProps) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hashed = await sha256Hex(pin);
    if (hashed === pinHash) {
      setError("");
      onUnlock();
    } else {
      setError("Incorrect PIN. Please try again.");
      setPin("");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[#f7f7f8] dark:bg-[#070708]">
      <form
        onSubmit={submit}
        className="w-full max-w-xs bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-8 text-center shadow-xl"
      >
        <div className="w-12 h-12 rounded-2xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 flex items-center justify-center mx-auto mb-4">
          <FiLock className="w-5 h-5" />
        </div>
        <h1 className="font-serif text-xl font-semibold text-neutral-950 dark:text-neutral-50">
          RupeeLog Locked
        </h1>
        <p className="text-xs text-neutral-500 mt-1 mb-5">Enter your 4-digit passcode</p>

        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          placeholder="••••"
          autoFocus
          className="w-full text-center tracking-[0.6em] text-lg py-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-neutral-950 dark:text-neutral-50 focus:outline-none focus:border-neutral-950 dark:focus:border-white"
        />

        {error && <p className="text-xs text-neutral-700 dark:text-neutral-300 mt-3 font-mono">{error}</p>}

        <button
          type="submit"
          className="mt-5 w-full py-3 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold uppercase tracking-wider cursor-pointer"
        >
          Unlock
        </button>
      </form>
    </div>
  );
}
