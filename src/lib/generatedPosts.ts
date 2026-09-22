/**
 * Saved posts: the shape of the record, and the rules about it.
 *
 * Free of any PocketBase import, like `rawImages`. Reading and writing live in
 * `pocketbase.ts`; what is here is what can be reasoned about — and tested —
 * without a server.
 *
 * The collection itself is never created from this app. PocketBase only lets a
 * superuser add one, and that password is not something this app should hold,
 * so the screen shows the definition and the setup steps instead.
 */

export const POSTS_COLLECTION = "generated_posts";

export interface GeneratedPost {
  id: string;
  collectionId: string;
  image: string;
  caption: string;
  hashtags: string[];
  altText: string;
  sourceImage: string;
  aspect: string;
  imageModel: string;
  captionModel: string;
  width: number;
  height: number;
  created: string;
}

/** Thrown when the collection has not been made yet, so the UI can say so. */
export class MissingCollection extends Error {
  constructor() {
    super(`Zbirka ${POSTS_COLLECTION} ne postoji.`);
    this.name = "MissingCollection";
  }
}

/**
 * Tell "there is no such collection" apart from "there is no such record".
 *
 * PocketBase answers 404 to both, and only the first is a setup step. They are
 * separated by the message text, which is brittle enough to be worth a test:
 * the real replies are "Missing collection context." and "The requested
 * resource wasn\'t found."
 */
export function isMissingCollection(status: number, message: string): boolean {
  return status === 404 && /collection/i.test(message);
}

/**
 * A record as PocketBase returns it.
 *
 * `hashtags` is a json field, which arrives parsed — but the same column
 * written by hand, or by an older client, can be a string.
 */
export function toGeneratedPost(raw: Record<string, unknown>): GeneratedPost {
  let hashtags = raw.hashtags;
  if (typeof hashtags === "string") {
    try {
      hashtags = JSON.parse(hashtags);
    } catch {
      hashtags = [];
    }
  }

  return {
    id: String(raw.id ?? ""),
    collectionId: String(raw.collectionId ?? ""),
    image: String(raw.image ?? ""),
    caption: String(raw.caption ?? ""),
    hashtags: Array.isArray(hashtags) ? hashtags.map(String) : [],
    altText: String(raw.alt_text ?? ""),
    sourceImage: String(raw.source_image ?? ""),
    aspect: String(raw.aspect ?? ""),
    imageModel: String(raw.image_model ?? ""),
    captionModel: String(raw.caption_model ?? ""),
    width: Number(raw.width) || 0,
    height: Number(raw.height) || 0,
    created: String(raw.created ?? ""),
  };
}

export interface SavePostInput {
  bytes: Uint8Array;
  mime: string;
  filename: string;
  caption: string;
  hashtags: string[];
  altText: string;
  sourceImage: string;
  aspect: string;
  imageModel: string;
  captionModel: string;
  width: number;
  height: number;
}

export interface PostPage {
  items: GeneratedPost[];
  page: number;
  totalPages: number;
  totalItems: number;
}

/**
 * The collection definition, shown on screen when it is missing.
 *
 * Offered as an import because typing ten field names by hand invites a typo
 * that fails later and looks like a bug in the app. The panel also writes the
 * fields out longhand, because this format belongs to a particular PocketBase
 * version and could not be tried from here — creating a collection needs the
 * superuser password.
 */
export const POSTS_SCHEMA = [
  {
    name: POSTS_COLLECTION,
    type: "base",
    // Read is open, matching the rest of this instance, so an <img> can load
    // the file without a per-file token. These are pictures made for a public
    // Instagram feed; nothing private is exposed by it.
    listRule: "",
    viewRule: "",
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id != ""',
    deleteRule: '@request.auth.id != ""',
    fields: [
      {
        name: "image", type: "file", required: true, maxSelect: 1,
        maxSize: 10485760,
        mimeTypes: ["image/jpeg", "image/png", "image/webp"],
        thumbs: ["400x0", "900x0"],
      },
      { name: "caption", type: "text", max: 4000 },
      { name: "hashtags", type: "json", maxSize: 5000 },
      { name: "alt_text", type: "text", max: 1000 },
      { name: "source_image", type: "text", max: 50 },
      { name: "aspect", type: "text", max: 10 },
      { name: "image_model", type: "text", max: 120 },
      { name: "caption_model", type: "text", max: 120 },
      { name: "width", type: "number" },
      { name: "height", type: "number" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  },
];
