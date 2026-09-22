import { promises as fs } from "node:fs";
import path from "node:path";
import type { Discrepancy, Extraction } from "./extract";

/**
 * The review queue.
 *
 * Proposals are not order data — they are a machine's reading of a note,
 * waiting for a person. They live in a file beside the app until accepted,
 * and only then are written to PocketBase. Keeping them out of the database
 * means a bad run is deleted rather than migrated away from.
 */

export interface Proposal {
  orderId: string;
  /** The note as it was when extracted; a later edit invalidates the reading. */
  note: string;
  extraction: Extraction;
  discrepancies: Discrepancy[];
  model: string;
  ms: number;
  extractedAt: string;
  /**
   * The order's own `client` field, used when the note names no customer.
   * Kept separately so the interface can say the name came from the order
   * rather than from a reading of the note. Optional: proposals written
   * before this existed are still in the queue.
   */
  nameFromOrder?: boolean;
  status: "pending" | "accepted" | "rejected";
  /** Set when accepted or rejected, so a run can be audited afterwards. */
  decidedAt?: string;
  /** Set when a write to PocketBase fails, so it can be retried. */
  error?: string;
}

const FILE = path.join(process.cwd(), "data", "proposals.json");

type Store = Record<string, Proposal>;

export async function readProposals(): Promise<Store> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8")) as Store;
  } catch {
    return {};
  }
}

async function writeProposals(store: Store): Promise<void> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  // Written whole and renamed into place: a crash mid-write would otherwise
  // leave a truncated file and lose every proposal in the queue.
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(store, null, 2));
  await fs.rename(tmp, FILE);
}

export async function putProposals(items: Proposal[]): Promise<void> {
  const store = await readProposals();
  for (const item of items) store[item.orderId] = item;
  await writeProposals(store);
}

export async function updateProposal(
  orderId: string,
  patch: Partial<Proposal>,
): Promise<void> {
  const store = await readProposals();
  const current = store[orderId];
  if (!current) return;
  store[orderId] = { ...current, ...patch };
  await writeProposals(store);
}

export async function listProposals(
  status?: Proposal["status"],
): Promise<Proposal[]> {
  const all = Object.values(await readProposals());
  const filtered = status ? all.filter((p) => p.status === status) : all;
  // Least certain first: the ones worth a person's attention come to the top.
  const rank = { low: 0, medium: 1, high: 2 } as const;
  return filtered.sort(
    (a, b) =>
      rank[a.extraction.confidence] - rank[b.extraction.confidence] ||
      b.discrepancies.length - a.discrepancies.length ||
      a.extractedAt.localeCompare(b.extractedAt),
  );
}

export async function counts(): Promise<Record<Proposal["status"], number>> {
  const all = Object.values(await readProposals());
  return {
    pending: all.filter((p) => p.status === "pending").length,
    accepted: all.filter((p) => p.status === "accepted").length,
    rejected: all.filter((p) => p.status === "rejected").length,
  };
}

/** Formats the customer block the way a shipping label wants it. */
export function addressLines(extraction: Extraction): string {
  const c = extraction.customer;
  return [c.name, c.street, [c.postcode, c.city].filter(Boolean).join(" ")]
    .map((l) => (l ?? "").trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * The price to record: an explicit total, else the items added up.
 *
 * A total of 0 with nothing priced beneath it is read as "no price", not as
 * free. It is what a model returns when it should have returned null, and
 * carrying it through would count the order as a genuine zero in every total.
 * A reviewer who means zero types it, and that path does not come here.
 */
export function totalFor(extraction: Extraction): number | null {
  const priced = extraction.items.filter((i) => i.unitPriceKm !== null);
  const summed = priced.length
    ? priced.reduce((sum, i) => sum + (i.unitPriceKm ?? 0) * i.quantity, 0)
    : null;

  if (extraction.totalPriceKm === 0 && summed === null) return null;
  if (extraction.totalPriceKm !== null) return extraction.totalPriceKm;
  return summed;
}
