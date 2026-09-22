"use client";

import { useEffect, useState } from "react";

/**
 * A short confirmation that something happened.
 *
 * Keyed on a token rather than on the message: saving twice with the same
 * result must show twice, and comparing strings would swallow the second.
 * `role="status"` so it is announced without stealing focus, which a
 * confirmation should never do — the person is still working.
 */
export function Toast({
  token,
  message,
  tone = "ok",
  duration = 4000,
}: {
  /** Changes every time there is something new to say; 0 means nothing yet. */
  token: number;
  message: string;
  tone?: "ok" | "bad";
  duration?: number;
}) {
  // Which tokens have been dealt with, rather than a shown/hidden flag. The
  // flag would have to be switched on from inside the effect that watches the
  // token, which renders once hidden and again shown; visibility is derived
  // here and the effect only ever sets state from a timer.
  const [dismissed, setDismissed] = useState(0);
  const [expired, setExpired] = useState(0);

  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => setExpired(token), duration);
    return () => clearTimeout(timer);
  }, [token, duration]);

  const visible = token !== 0 && dismissed !== token && expired !== token;
  if (!visible || !message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-5 z-50 flex justify-center px-4 print:hidden"
    >
      <div
        className={`pointer-events-auto flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${
          tone === "ok"
            ? "border-stone-300 bg-white text-stone-800 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100"
            : "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        }`}
      >
        {tone === "ok" ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-emerald-600 dark:text-emerald-400">
            <path d="M5 12.5 10 17.5 19 6.5" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
            <path d="M12 4.5 21 19.5H3z" /><path d="M12 10v4M12 16.8v.2" />
          </svg>
        )}
        <span>{message}</span>
        <button
          type="button"
          onClick={() => setDismissed(token)}
          aria-label="Zatvori obavijest"
          className="-mr-1 rounded p-1 text-stone-400 hover:text-stone-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:hover:text-stone-200"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
