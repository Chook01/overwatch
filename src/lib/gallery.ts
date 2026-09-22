import { fileUrl } from "./pocketbase";
import type { Order } from "./types";

export interface Photo {
  /** Unique across the register: one order can carry several files. */
  key: string;
  thumb: string;
  full: string;
  isVector: boolean;
  orderId: string;
  client: string;
  created: string;
  status: Order["status"];
}

/**
 * Every photograph in the register, newest order first.
 *
 * Built in memory rather than by a query: `images` is a file field, and
 * PocketBase will not filter on its contents — `images != ''` matches every
 * record, empty ones included. Walking the orders is also the only way to
 * know which order a file belongs to, which is the point of the page.
 */
export function photosFrom(orders: Order[]): Photo[] {
  const photos: Photo[] = [];

  for (const order of orders) {
    for (const filename of order.images) {
      photos.push({
        key: `${order.id}/${filename}`,
        // PocketBase only serves the sizes configured on the field, and none
        // are, so `?thumb=` would hand back the original — a megabyte a tile.
        // The full file is requested and Next resizes it once, then caches.
        thumb: fileUrl(order, filename),
        full: fileUrl(order, filename),
        // Next refuses to optimise SVG unless told to allow it, which would
        // mean serving attacker-authored markup from our own origin. The few
        // vectors here are passed through untouched instead.
        isVector: filename.toLowerCase().endsWith(".svg"),
        orderId: order.id,
        client: order.client,
        created: order.created,
        status: order.status,
      });
    }
  }

  return photos;
}
