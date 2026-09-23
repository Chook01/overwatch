/**
 * Saved posts, in the `generated` collection that already holds them.
 *
 * That collection predates this app — 114 records written by an earlier pass
 * at the same idea — and it has exactly two fields of its own: the image, and
 * a `description` carrying the caption with its hashtags on the end. Writing
 * in that shape means the gallery shows the old posts beside the new ones and
 * nobody has to create anything in PocketBase.
 *
 * The cost is that there is nowhere to put alt text, the models used, or the
 * dimensions. Those are shown when a post is made and not kept. Adding fields
 * to the collection would need a superuser, which is not a password this app
 * should hold.
 *
 * Free of any PocketBase import, like `rawImages`: reading and writing live in
 * `pocketbase.ts`, and what is here is what can be tested without a server.
 */

export const POSTS_COLLECTION = "generated";

export interface GeneratedPost {
  id: string;
  collectionId: string;
  image: string;
  /** The caption, with any trailing hashtags already split off. */
  caption: string;
  hashtags: string[];
  /** Exactly what is stored, for copying in one piece. */
  description: string;
  created: string;
}

/** Thrown when the collection is absent, so the UI can say which one. */
export class MissingCollection extends Error {
  constructor() {
    super(`Zbirka ${POSTS_COLLECTION} ne postoji.`);
    this.name = "MissingCollection";
  }
}

/**
 * Tell "there is no such collection" apart from "there is no such record".
 *
 * PocketBase answers 404 to both. They are separated by the message text,
 * which is brittle enough to be worth a test: the real replies are "Missing
 * collection context." and "The requested resource wasn\'t found."
 */
export function isMissingCollection(status: number, message: string): boolean {
  return status === 404 && /collection/i.test(message);
}

/**
 * Strip the throat-clearing an image model sometimes puts before a caption.
 *
 * Ten of the 114 stored descriptions open with "Here is the professional
 * product image for…", and some carry a "**Instagram Caption:**" heading in
 * the middle. That is the model narrating, not the caption, and pasting it
 * into Instagram would be somebody\'s bad day. Removed on read rather than on
 * write, so the stored records are left exactly as they are.
 */
export function cleanDescription(text: string): string {
  let out = text.replace(/\r\n/g, "\n").trim();

  // A heading marking where the caption really starts wins over everything
  // before it.
  const heading = out.match(/^[\s\S]*?\*{0,2}Instagram Caption:?\*{0,2}\s*\n?/i);
  if (heading) out = out.slice(heading[0].length).trim();
  else {
    // Otherwise drop a leading sentence that is the model talking about what
    // it just made. Only the first paragraph, and only when it says so.
    const [first, ...rest] = out.split(/\n{2,}/);
    if (rest.length > 0 && /^(here is|here\u2019s|here's|sure|certainly)\b/i.test(first)) {
      out = rest.join("\n\n").trim();
    }
  }

  // A leading "# " is a markdown heading the model left behind, not a tag:
  // a real hashtag has no space after the hash. Instagram renders no markdown,
  // so pasting it would show the hash.
  out = out.replace(/^#{1,6}[ \t]+/gm, "");

  return out;
}
