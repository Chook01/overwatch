import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * What has been published to the shop from here.
 *
 * Kept for one reason: a listing created as a draft is invisible on the shop
 * front, so without this the screen could not tell anyone what it had just
 * made or where to go and look at it. WooCommerce remains the record; this is
 * a trail, and losing it costs nothing but the list.
 */
export interface PublishedProduct {
  productId: number;
  title: string;
  status: string;
  permalink: string;
  priceKm: number;
  images: number;
  publishedAt: string;
  /** Empty when the listing was written from a fresh photograph. */
  fromOrderId: string;
}

const FILE = path.join(process.cwd(), "data", "products.json");

export async function readPublished(): Promise<PublishedProduct[]> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8"));
    return Array.isArray(raw) ? (raw as PublishedProduct[]) : [];
  } catch {
    return [];
  }
}

export async function addPublished(entry: PublishedProduct): Promise<void> {
  const all = await readPublished();
  all.unshift(entry);
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  // Written whole to a temporary file and renamed, so an interrupted write
  // cannot leave a half-written file that fails to parse on the next read.
  await fs.writeFile(tmp, JSON.stringify(all.slice(0, 500), null, 2));
  await fs.rename(tmp, FILE);
}
