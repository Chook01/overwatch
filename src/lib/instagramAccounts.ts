import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * The connected Instagram accounts, beside the app rather than in PocketBase.
 *
 * These are access tokens: credentials for a live business account, readable
 * by every signed-in user of the shared PocketBase. They belong in the same
 * 0600 file as the other secrets, for the same reason.
 *
 * A list rather than a pair of fields, because the workshop runs two accounts
 * and may run more. Adding one is another row, not another setting.
 */
export interface IgAccount {
  /** Instagram-scoped user id — what the messaging endpoints key off. */
  userId: string;
  username: string;
  token: string;
  /** ISO, or null when Meta never said how long the token has. */
  expiresAt: string | null;
  connectedAt: string;
  refreshedAt: string | null;
  /**
   * Why the last automatic renewal failed, cleared by the next success.
   * Shown in Postavke: a token that keeps failing to renew is a connection
   * that will drop on a known date.
   */
  refreshError?: string | null;
}

/** An account as a client component may see it: everything but the token. */
export type IgAccountView = Omit<IgAccount, "token">;

const FILE = path.join(process.cwd(), "data", "instagram.json");

export async function readAccounts(): Promise<IgAccount[]> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8"));
    return Array.isArray(raw) ? (raw as IgAccount[]) : [];
  } catch {
    return [];
  }
}

async function write(accounts: IgAccount[]): Promise<void> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  // 0600 and a rename: the file holds live credentials, and a half-written
  // one would drop every connected account at once.
  await fs.writeFile(tmp, JSON.stringify(accounts, null, 2), { mode: 0o600 });
  await fs.rename(tmp, FILE);
}

/** Add or replace an account, keyed on the Instagram user id. */
export async function putAccount(account: IgAccount): Promise<void> {
  const all = await readAccounts();
  const next = all.filter((a) => a.userId !== account.userId);
  next.push(account);
  next.sort((a, b) => a.username.localeCompare(b.username));
  await write(next);
}

export async function removeAccount(userId: string): Promise<void> {
  await write((await readAccounts()).filter((a) => a.userId !== userId));
}

export async function getAccount(userId: string): Promise<IgAccount | null> {
  return (await readAccounts()).find((a) => a.userId === userId) ?? null;
}

export function toView(account: IgAccount): IgAccountView {
  // Named rather than destructured-and-discarded: the point is that the token
  // is left out, and a rest spread makes that easy to undo by accident.
  return {
    userId: account.userId,
    username: account.username,
    expiresAt: account.expiresAt,
    connectedAt: account.connectedAt,
    refreshedAt: account.refreshedAt,
    refreshError: account.refreshError ?? null,
  };
}
