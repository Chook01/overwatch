import { promises as fs } from "node:fs";
import path from "node:path";
import type { OrderLocation } from "./types";

/**
 * Which Instagram threads have already become orders.
 *
 * Beside the app rather than on the order, for the same reason as the shop
 * import: no schema change, and the cost of losing the file is that a thread
 * is offered again — which the screen shows before creating anything.
 */
export interface IgLink {
  conversationId: string;
  orderId: string;
  username: string;
  importedAt: string;
}

const FILE = path.join(process.cwd(), "data", "instagramLinks.json");

type Store = Record<string, IgLink>;

export async function readIgLinks(): Promise<Store> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8")) as Store;
  } catch {
    return {};
  }
}

export async function putIgLink(link: IgLink): Promise<void> {
  const store = await readIgLinks();
  store[link.conversationId] = link;
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(store, null, 2));
  await fs.rename(tmp, FILE);
}

export async function linkedConversationIds(): Promise<Set<string>> {
  return new Set(Object.keys(await readIgLinks()));
}

/**
 * Which channel an account's orders belong to.
 *
 * The workshop already files orders by where they came from, and until now
 * that was typed by hand. A thread knows its own account, so the channel is a
 * fact here rather than a choice — but only for accounts the tracker has a
 * column for; anything else is left as `unknown` rather than guessed into the
 * wrong bucket.
 */
export function locationForAccount(username: string): OrderLocation {
  const handle = username.trim().toLowerCase().replace(/^@/, "");
  if (handle === "graver.elite" || handle === "graver_elite") return "graver_elite";
  if (handle === "daske_za_rezanje" || handle === "daske.za.rezanje") {
    return "daske_za_rezanje";
  }
  return "unknown";
}
