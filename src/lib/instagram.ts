import type { Settings } from "./settings";

/**
 * The Instagram API, on the Instagram Login path.
 *
 * `graph.instagram.com`, not `graph.facebook.com`: this app talks to accounts
 * it owns, using tokens generated straight from the App Dashboard, so there is
 * no login flow, no Facebook Page, no App Review. What that path does not
 * carry is insights — hashtags and page metrics need the Facebook Login setup
 * and a linked Page.
 *
 * Tokens are the operational risk here. A long-lived Instagram token lasts 60
 * days and can be refreshed, but only while it is still valid: let one lapse
 * and the only way back is generating a new one by hand in the dashboard. The
 * failure is silent, which is why expiry is stored and shown rather than
 * discovered.
 */

export class IgError extends Error {
  readonly status?: number;
  /** Meta's own numeric code, which says far more than the HTTP status. */
  readonly code?: number;

  constructor(message: string, status?: number, code?: number) {
    super(message);
    this.name = "IgError";
    this.status = status;
    this.code = code;
  }
}

const BASE = "https://graph.instagram.com";

function versionOf(settings: Pick<Settings, "igApiVersion">): string {
  const v = settings.igApiVersion.trim();
  return /^v\d+\.\d+$/.test(v) ? v : "v23.0";
}

async function ig<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store" });
  } catch (error) {
    throw new IgError(
      `Instagram nije dostupan: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new IgError("Odgovor Instagrama nije JSON.", res.status);
  }

  const err = (body as { error?: { message?: string; code?: number } }).error;
  if (err) {
    // Meta's messages are specific and worth showing as they are — a wrong
    // version, an expired token and a missing permission read differently.
    throw new IgError(err.message ?? `Instagram ${res.status}`, res.status, err.code);
  }
  if (!res.ok) throw new IgError(`Instagram ${res.status}`, res.status);

  return body as T;
}

export interface IgIdentity {
  /** The Instagram-scoped user id, which is what conversations hang off. */
  userId: string;
  username: string;
  accountType: string;
}

/** Who a token belongs to. Doubles as the check that a token works at all. */
export async function igIdentity(
  token: string,
  settings: Pick<Settings, "igApiVersion">,
): Promise<IgIdentity> {
  const params = new URLSearchParams({
    fields: "user_id,username,account_type",
    access_token: token,
  });
  const body = await ig<{ user_id?: string; id?: string; username?: string; account_type?: string }>(
    `${BASE}/${versionOf(settings)}/me?${params}`,
  );
  return {
    // `user_id` is the Instagram-scoped id; `id` is the app-scoped one, and
    // only the first works against the messaging endpoints.
    userId: String(body.user_id ?? body.id ?? ""),
    username: String(body.username ?? ""),
    accountType: String(body.account_type ?? ""),
  };
}

export interface TokenLife {
  token: string;
  /** ISO timestamp, or null when Meta did not say. */
  expiresAt: string | null;
}

function expiryFrom(expiresIn: unknown): string | null {
  const seconds = Number(expiresIn);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(Date.now() + seconds * 1000).toISOString();
}

/**
 * Extend a long-lived token by another 60 days.
 *
 * Unversioned by design: Meta documents this endpoint without a version
 * prefix, and adding one has it answer for a different route.
 */
export async function refreshIgToken(token: string): Promise<TokenLife> {
  const params = new URLSearchParams({
    grant_type: "ig_refresh_token",
    access_token: token,
  });
  const body = await ig<{ access_token?: string; expires_in?: number }>(
    `${BASE}/refresh_access_token?${params}`,
  );
  return {
    token: String(body.access_token ?? token),
    expiresAt: expiryFrom(body.expires_in),
  };
}

/**
 * Turn a short-lived token into a long-lived one.
 *
 * Needed only when the dashboard handed over a short-lived token; a long-lived
 * one refuses this exchange, which is how the caller tells them apart.
 */
export async function exchangeIgToken(
  token: string,
  appSecret: string,
): Promise<TokenLife> {
  const params = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: appSecret,
    access_token: token,
  });
  const body = await ig<{ access_token?: string; expires_in?: number }>(
    `${BASE}/access_token?${params}`,
  );
  return {
    token: String(body.access_token ?? token),
    expiresAt: expiryFrom(body.expires_in),
  };
}

/** Days until a token dies; null when its expiry was never learned. */
export function daysLeft(expiresAt: string | null, now = Date.now()): number | null {
  if (!expiresAt) return null;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return null;
  return Math.floor((at - now) / 86_400_000);
}

/**
 * Whether a token should be refreshed now.
 *
 * Meta refuses to refresh a token younger than 24 hours, so a freshly
 * connected account is left alone. Ten days of headroom means a week of nobody
 * opening the app does not cost the connection.
 */
export function shouldRefresh(
  account: { expiresAt: string | null; connectedAt: string },
  now = Date.now(),
): boolean {
  const age = now - Date.parse(account.connectedAt);
  if (!Number.isFinite(age) || age < 25 * 3_600_000) return false;

  const left = daysLeft(account.expiresAt, now);
  // An unknown expiry is worth a periodic attempt: it is the state a token
  // lands in when Meta would not say, and refreshing teaches us the date.
  if (left === null) return true;
  return left <= 10 && left > 0;
}
