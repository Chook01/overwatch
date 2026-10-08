import { z } from "zod";

/**
 * Photos sent in Instagram replies: what Instagram accepts, and the saved
 * "quick photos". Pure, so the screens, the server and the tests agree.
 */

/**
 * What Instagram takes as an image attachment. WebP and HEIC are refused —
 * phones save HEIC by default, and Meta's answer for it is an unhelpful
 * "could not fetch", so it is caught here with a sentence that says why.
 */
export const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
};

/** Instagram's ceiling for an image attachment. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function checkImage(type: string, size: number): string | null {
  if (!IMAGE_TYPES[type]) {
    if (type === "image/heic" || type === "image/heif") {
      return "HEIC (zadani format iPhonea) Instagram ne prima. Spremite sliku kao JPG ili je pošaljite s mobitela.";
    }
    if (type === "image/webp") return "WebP Instagram ne prima u porukama. Pošaljite JPG ili PNG.";
    return "Instagram u porukama prima samo JPG, PNG i GIF.";
  }
  if (size <= 0) return "Slika je prazna.";
  if (size > MAX_IMAGE_BYTES) {
    return `Slika je ${(size / 1024 / 1024).toFixed(1)} MB; Instagram prima najviše ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`;
  }
  return null;
}

/**
 * A stored file's id is also its public address, so it must be unguessable:
 * 24 random bytes, base64url. Anything else is not one of ours.
 */
export function isMediaId(value: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(value);
}

/* --------------------------------------------------------- quick photos */

export const QuickPhoto = z.object({
  id: z.string().min(1).max(40),
  title: z.string().trim().min(1, "Upišite naziv.").max(60, "Naziv je predug."),
  /** The stored file; see lib/mediaStore. */
  mediaId: z.string().refine(isMediaId),
});

export type QuickPhoto = z.infer<typeof QuickPhoto>;

export const MAX_QUICK_PHOTOS = 40;

/** Move an item one place up or down; the order is the order shown. */
export function moveItem<T extends { id: string }>(list: T[], id: string, by: -1 | 1): T[] {
  const at = list.findIndex((r) => r.id === id);
  const to = at + by;
  if (at === -1 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

export function renameItem<T extends { id: string; title: string }>(
  list: T[],
  id: string,
  title: string,
): { ok: true; list: T[] } | { ok: false; error: string } {
  const clean = title.trim();
  if (!clean) return { ok: false, error: "Upišite naziv." };
  if (clean.length > 60) return { ok: false, error: "Naziv je predug." };
  if (!list.some((r) => r.id === id)) return { ok: false, error: "Slika nije pronađena." };
  return { ok: true, list: list.map((r) => (r.id === id ? { ...r, title: clean } : r)) };
}
