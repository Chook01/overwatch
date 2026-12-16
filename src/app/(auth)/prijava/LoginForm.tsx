"use client";

import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

function Form() {
  const router = useRouter();
  const params = useSearchParams();
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const result = await signIn("credentials", {
      identity,
      password,
      redirect: false,
    });

    if (result?.error) {
      // The cause is never shown: "no such account" and "wrong password" told
      // apart is a way to enumerate who works here.
      setError(
        result.code === "pocketbase_unavailable"
          ? "Baza naloga trenutno nije dostupna. Pokušaj ponovno za minutu."
          : "Neispravan e-mail ili lozinka.",
      );
      setBusy(false);
      return;
    }

    router.push(params.get("callbackUrl") ?? "/nalozi");
    router.refresh();
  }

  const field =
    "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="identity" className="text-sm text-stone-700 dark:text-stone-300">
          E-mail
        </label>
        <input
          id="identity"
          type="text"
          autoComplete="username"
          required
          value={identity}
          onChange={(e) => setIdentity(e.target.value)}
          className={field}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm text-stone-700 dark:text-stone-300">
          Lozinka
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={field}
        />
      </div>

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-brass-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-900"
      >
        {busy ? "Prijava…" : "Prijavi se"}
      </button>

      <p className="text-center text-xs text-stone-400 dark:text-stone-500">
        Pristup samo za zaposlenike Graver Elite.
      </p>
    </form>
  );
}

export function LoginForm() {
  // useSearchParams needs a Suspense boundary or the whole route opts out of
  // static rendering and the build warns.
  return (
    <Suspense fallback={null}>
      <Form />
    </Suspense>
  );
}
