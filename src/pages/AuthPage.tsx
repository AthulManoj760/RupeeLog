import { useEffect, useRef, useState } from "react";
import { FiMoon, FiSun } from "react-icons/fi";
import { apiGoogleLogin, apiLogin, apiRegister } from "../lib/api";
import type { UserProfile } from "../types";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: { client_id: string; callback: (resp: { credential: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

interface AuthPageProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onAuthenticated: (user: UserProfile, token: string | null, mode: "local" | "api") => void;
}

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

export function AuthPage({ theme, onToggleTheme, onAuthenticated }: AuthPageProps) {
  const [isSignup, setIsSignup] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !googleBtnRef.current) return;
    const init = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async ({ credential }) => {
          setError("");
          setLoading(true);
          try {
            const res = await apiGoogleLogin(credential);
            onAuthenticated(res.user, res.token, "api");
          } catch (err) {
            setError(err instanceof Error ? err.message : "Google sign-in failed.");
          } finally {
            setLoading(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: theme === "dark" ? "filled_black" : "outline",
        size: "large",
        width: 332,
        text: "continue_with",
        shape: "pill",
      });
    };

    if (window.google?.accounts?.id) {
      init();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = init;
    document.head.appendChild(script);
  }, [theme, onAuthenticated]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || password.length < 6) {
      setError("Enter a valid email and password (min 6 characters).");
      return;
    }
    setLoading(true);
    try {
      const res = isSignup
        ? await apiRegister(email.trim(), password, name.trim())
        : await apiLogin(email.trim(), password);
      onAuthenticated(res.user, res.token, "api");
    } catch {
      // Graceful offline / local mode when Django backend is not running yet
      onAuthenticated(
        {
          id: "local-user",
          email: email.trim().toLowerCase(),
          display_name: name.trim() || email.split("@")[0],
          upi_id: "",
        },
        null,
        "local"
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-5 bg-[#f7f7f8] dark:bg-[#070708]">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label="Toggle theme"
        className="fixed top-5 right-5 w-10 h-10 rounded-xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800 flex items-center justify-center cursor-pointer"
      >
        {theme === "dark" ? <FiSun className="w-4 h-4" /> : <FiMoon className="w-4 h-4" />}
      </button>

      <div className="w-full max-w-[400px] bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-8 shadow-xl shadow-neutral-950/5 dark:shadow-black/80">
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 flex items-center justify-center mx-auto mb-4">
            <span className="font-serif text-3xl font-semibold">₹</span>
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            RupeeLog
          </h1>
          <p className="text-[10px] uppercase tracking-[0.25em] text-neutral-400 mt-1">
            Personal Wealth Ledger
          </p>
        </div>

        {error && (
          <p className="mb-4 text-xs font-mono px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-center">
            {error}
          </p>
        )}

        <form onSubmit={submit} className="space-y-3.5">
          {isSignup && (
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Display name"
              className="w-full px-4 py-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-neutral-950 dark:focus:border-white"
            />
          )}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="w-full px-4 py-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-neutral-950 dark:focus:border-white"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min 6 chars)"
            className="w-full px-4 py-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-neutral-950 dark:focus:border-white"
          />

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold uppercase tracking-widest cursor-pointer hover:opacity-90 transition"
          >
            {loading ? "Authenticating..." : isSignup ? "Open Ledger" : "Access Ledger"}
          </button>
        </form>

        {GOOGLE_CLIENT_ID && (
          <div className="mt-4 flex justify-center">
            <div ref={googleBtnRef} />
          </div>
        )}

        <button
          type="button"
          onClick={() =>
            onAuthenticated(
              {
                id: "local-user",
                email: "demo@rupeelog.app",
                display_name: "Athul",
                upi_id: "athul@upi",
              },
              null,
              "local"
            )
          }
          className="mt-3 w-full py-3 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-600 cursor-pointer transition"
        >
          Continue offline (demo ledger)
        </button>

        <p className="text-center text-xs text-neutral-500 mt-6">
          {isSignup ? "Already have an account?" : "New to RupeeLog?"}{" "}
          <button
            type="button"
            onClick={() => {
              setIsSignup(!isSignup);
              setError("");
            }}
            className="text-neutral-950 dark:text-white font-semibold hover:underline cursor-pointer"
          >
            {isSignup ? "Sign in" : "Create account"}
          </button>
        </p>
      </div>
    </div>
  );
}
