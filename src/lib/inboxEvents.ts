import { EventEmitter } from "node:events";
import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * From the webhook receiver to every open inbox, inside one server process.
 *
 * GEMA runs as one container, so an in-memory emitter is the whole of the
 * plumbing — no queue, no database. Kept on globalThis because the dev server
 * reloads modules on every edit, and two copies of the emitter would have the
 * receiver shouting into one and the inbox listening on the other.
 */

export interface InboxEvent {
  /** Usernames of the accounts with news. */
  accounts: string[];
  at: string;
}

const g = globalThis as typeof globalThis & { __gemaInbox?: EventEmitter };
const bus = (g.__gemaInbox ??= new EventEmitter().setMaxListeners(100));

export function publishInbox(event: InboxEvent): void {
  bus.emit("inbox", event);
}

export function subscribeInbox(listener: (event: InboxEvent) => void): () => void {
  bus.on("inbox", listener);
  return () => bus.off("inbox", listener);
}

/* -------------------------------------------------------------- status */

/**
 * When a genuine delivery last arrived, so Postavke can say whether Meta's
 * side is actually set up — an address that verified once and then never
 * receives anything looks exactly like a quiet day otherwise.
 */
export interface WebhookStatus {
  lastEventAt: string | null;
  lastRejectedAt: string | null;
  received: number;
}

const FILE = path.join(process.cwd(), "data", "instagramWebhook.json");

export async function readWebhookStatus(): Promise<WebhookStatus> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8"));
    return {
      lastEventAt: raw.lastEventAt ?? null,
      lastRejectedAt: raw.lastRejectedAt ?? null,
      received: Number(raw.received) || 0,
    };
  } catch {
    return { lastEventAt: null, lastRejectedAt: null, received: 0 };
  }
}

export async function noteWebhook(kind: "accepted" | "rejected"): Promise<void> {
  const now = await readWebhookStatus();
  const next: WebhookStatus =
    kind === "accepted"
      ? { ...now, lastEventAt: new Date().toISOString(), received: now.received + 1 }
      : { ...now, lastRejectedAt: new Date().toISOString() };
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2));
  await fs.rename(tmp, FILE);
}
