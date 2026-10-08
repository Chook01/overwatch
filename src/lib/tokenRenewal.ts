import { IgError, refreshIgToken, shouldRefresh } from "./instagram";
import { putAccount, readAccounts } from "./instagramAccounts";

/**
 * Renew Instagram tokens before they lapse.
 *
 * A token lives 60 days and can only be renewed while it is alive; one that
 * lapses has to be generated again by hand in Meta's dashboard, and until
 * then Poruke, replies, publishing and the assistant's Instagram tools all
 * stop together. So this runs on its own — daily inside the server, and
 * again whenever the inbox loads — instead of waiting for someone to press
 * "Produži".
 */

export interface RenewalResult {
  renewed: string[];
  failed: { username: string; error: string }[];
}

const g = globalThis as typeof globalThis & { __gemaRenewal?: Promise<RenewalResult> };

/** Renew every token that is due. Concurrent calls share one run. */
export function renewDueTokens(now = Date.now()): Promise<RenewalResult> {
  g.__gemaRenewal ??= run(now).finally(() => {
    g.__gemaRenewal = undefined;
  });
  return g.__gemaRenewal;
}

async function run(now: number): Promise<RenewalResult> {
  const result: RenewalResult = { renewed: [], failed: [] };
  for (const account of await readAccounts()) {
    if (!shouldRefresh(account, now)) continue;
    try {
      const life = await refreshIgToken(account.token);
      await putAccount({
        ...account,
        token: life.token,
        expiresAt: life.expiresAt ?? account.expiresAt,
        refreshedAt: new Date().toISOString(),
        refreshError: null,
      });
      result.renewed.push(account.username);
    } catch (error) {
      const message = error instanceof IgError ? error.message : "nepoznata greška";
      // Recorded with refreshedAt so a failing token is retried tomorrow,
      // not on every page load in between.
      await putAccount({ ...account, refreshedAt: new Date().toISOString(), refreshError: message });
      result.failed.push({ username: account.username, error: message });
    }
  }
  if (result.renewed.length || result.failed.length) {
    console.log(
      `[instagram] tokeni: obnovljeno ${result.renewed.join(", ") || "—"}; neuspjelo ${
        result.failed.map((f) => `${f.username} (${f.error})`).join(", ") || "—"
      }`,
    );
  }
  return result;
}
