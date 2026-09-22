import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Which shop orders have already been brought across, and what they became.
 *
 * Held beside the app rather than on the order, so the integration needs no
 * further change to the PocketBase schema. The cost is that losing this file
 * means the importer no longer knows what it has seen and would offer those
 * orders again — so the import screen shows what it is about to create, and
 * nothing is created without a click.
 */
export interface WooLink {
  wooId: number;
  /** The shop's human-facing number, which is not always the id. */
  wooNumber: string;
  orderId: string;
  importedAt: string;
}

const FILE = path.join(process.cwd(), "data", "woocommerce.json");

type Store = Record<string, WooLink>;

export async function readLinks(): Promise<Store> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8")) as Store;
  } catch {
    return {};
  }
}

async function write(store: Store): Promise<void> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(store, null, 2));
  await fs.rename(tmp, FILE);
}

export async function putLink(link: WooLink): Promise<void> {
  const store = await readLinks();
  store[String(link.wooId)] = link;
  await write(store);
}

/** The shop order a tracker order came from, if it came from one. */
export async function linkForOrder(orderId: string): Promise<WooLink | null> {
  const store = await readLinks();
  return Object.values(store).find((l) => l.orderId === orderId) ?? null;
}

export async function linkedWooIds(): Promise<Set<number>> {
  return new Set(Object.values(await readLinks()).map((l) => l.wooId));
}
