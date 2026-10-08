import { renewDueTokens } from "./tokenRenewal";

/**
 * The daily renewal check, started once per server process from
 * instrumentation.ts. A minute after start, then every six hours —
 * shouldRefresh keeps it to one real call per token per day.
 */

const g = globalThis as typeof globalThis & { __gemaRenewalTimer?: boolean };

if (!g.__gemaRenewalTimer) {
  g.__gemaRenewalTimer = true;
  const check = () => {
    renewDueTokens().catch((error) => console.error("[instagram] obnova tokena nije uspjela:", error));
  };
  setTimeout(check, 60_000).unref();
  setInterval(check, 6 * 3_600_000).unref();
}
