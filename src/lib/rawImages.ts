/**
 * Choosing from the raw_images shelf: photographs of finished work, kept for
 * posting rather than attached to any order.
 *
 * Deliberately free of any PocketBase import. Fetching lives in
 * `pocketbase.ts`; what is here is the decision about which photograph to
 * offer, which is the part worth testing.
 */

export interface RawImage {
  id: string;
  collectionId: string;
  image: string;
  created: string;
}

export interface RawImagePick {
  image: RawImage;
  /** How many of the shelf are still unused in this round. */
  remaining: number;
  /** True when every photograph had been used and the round started over. */
  cycled: boolean;
}

/**
 * One photograph at random, preferring those not used yet.
 *
 * Plain random repeats sooner than people expect — with 78 photographs there
 * is a better-than-even chance of a repeat within ten draws. Drawing from the
 * unused ones, and starting a fresh round only once the shelf is exhausted,
 * makes "random" mean what an operator assumes it means.
 */
export function pickRandom(
  images: RawImage[],
  usedIds: Iterable<string>,
  random: () => number = Math.random,
): RawImagePick | null {
  if (images.length === 0) return null;

  const used = new Set(usedIds);
  const fresh = images.filter((i) => !used.has(i.id));
  const cycled = fresh.length === 0;
  const pool = cycled ? images : fresh;

  // The modulo is not redundant: Math.random() is specified as < 1, but the
  // generator is a parameter and a caller's may not be. An index past the end
  // would read to the operator as "the shelf is empty".
  const image = pool[Math.floor(random() * pool.length) % pool.length];
  return { image, remaining: cycled ? images.length : fresh.length, cycled };
}
