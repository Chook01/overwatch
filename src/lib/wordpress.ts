import type { Settings } from "./settings";

/**
 * WordPress core's REST API, used for one thing: putting a photograph into the
 * media library.
 *
 * WooCommerce's consumer key does not open this door. It authenticates
 * `wc/v3` and nothing else, so a product can be created with it but an image
 * cannot be uploaded. WordPress core takes a user plus an application password
 * instead (Users -> Profile -> Application Passwords), which is what this uses.
 *
 * The alternative Woo offers is handing it `images: [{ src }]` and letting
 * WordPress fetch the file itself. That was rejected: it requires the photo to
 * already sit at a public URL, which a locally-run tracker cannot provide, and
 * it turns an upload failure into something that happens on a machine we
 * cannot see. Sending the bytes fails here, visibly, with a message.
 */

export class WpError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "WpError";
    this.status = status;
  }
}

function credentials(settings: Settings) {
  const base = settings.wooUrl.trim().replace(/\/+$/, "");
  if (!base) throw new WpError("Nije postavljena adresa trgovine.");
  if (!settings.wpUser || !settings.wpAppPassword) {
    throw new WpError("Nisu postavljeni WordPress korisnik i lozinka aplikacije.");
  }
  if (!/^https:\/\//i.test(base)) {
    // WordPress itself refuses application passwords over plain HTTP, and it
    // is right to: this is a real account's credential, not a scoped key.
    throw new WpError("Adresa trgovine mora biti https://.");
  }

  // WordPress prints application passwords in groups of four ("abcd EFGH …")
  // and strips the spaces before comparing. Stripped here too, so a password
  // pasted as shown and one pasted without spaces behave the same.
  const password = settings.wpAppPassword.replace(/\s+/g, "");
  return {
    base,
    auth: `Basic ${Buffer.from(`${settings.wpUser}:${password}`).toString("base64")}`,
  };
}

/** The shape of a media item, trimmed to what the app uses. */
export interface WpMedia {
  id: number;
  source_url: string;
}

async function failure(res: Response, fallback: string): Promise<WpError> {
  const text = await res.text();
  let message = `${fallback} (${res.status})`;
  try {
    const body = JSON.parse(text);
    if (body?.message) message = String(body.message);
  } catch {
    // An HTML page rather than JSON: the REST route is not where we think.
  }
  if (res.status === 401 || res.status === 403) {
    message += " Provjerite korisnika i lozinku aplikacije.";
  }
  return new WpError(message, res.status);
}

/** Types WordPress accepts for a product photograph. */
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** 8 MB — comfortably under a default `upload_max_filesize` of 32 or 64 MB. */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/**
 * Put one image into the media library and return it.
 *
 * The filename matters more than it looks: it becomes the attachment's slug
 * and part of its URL, so a phone's `1000092323.jpg` would leave the shop full
 * of numeric filenames. Callers pass a name derived from the listing.
 */
export async function uploadMedia(
  settings: Settings,
  file: { bytes: ArrayBuffer; type: string; name: string },
): Promise<WpMedia> {
  const { base, auth } = credentials(settings);

  const type = file.type.toLowerCase();
  if (!ALLOWED.has(type)) {
    throw new WpError(`Format ${file.type || "nepoznat"} nije podržan.`);
  }
  if (file.bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new WpError(
      `Slika je ${(file.bytes.byteLength / 1024 / 1024).toFixed(1)} MB, najviše ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
    );
  }

  let res: Response;
  try {
    res = await fetch(`${base}/wp-json/wp/v2/media`, {
      method: "POST",
      headers: {
        Authorization: auth,
        "Content-Type": type,
        // WordPress reads the filename from here, not from a multipart part.
        "Content-Disposition": `attachment; filename="${safeFilename(file.name)}"`,
      },
      body: file.bytes,
      cache: "no-store",
    });
  } catch (error) {
    throw new WpError(
      `WordPress nije dostupan: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  if (!res.ok) throw await failure(res, "Slanje slike nije uspjelo");

  const body = (await res.json()) as Partial<WpMedia>;
  if (typeof body.id !== "number") {
    throw new WpError("WordPress nije vratio oznaku slike.");
  }
  return { id: body.id, source_url: String(body.source_url ?? "") };
}

/**
 * A filename WordPress will not mangle: ASCII, no path separators, one
 * extension. Croatian letters are folded rather than stripped, so "daska-za-
 * rezanje-srce" survives as something readable instead of "dska-z-rezanje".
 */
export function safeFilename(name: string): string {
  const folded = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");

  const dot = folded.lastIndexOf(".");
  const stem = dot > 0 ? folded.slice(0, dot) : folded;
  const ext = dot > 0 ? folded.slice(dot + 1) : "jpg";

  const cleanStem =
    stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "slika";
  const cleanExt = ext.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4) || "jpg";

  return `${cleanStem}.${cleanExt}`;
}

/** Proves the user and application password work, and that uploads are allowed. */
export async function pingWordPress(
  settings: Settings,
): Promise<{ name: string; canUpload: boolean }> {
  const { base, auth } = credentials(settings);

  let res: Response;
  try {
    // `context=edit` makes WordPress return the capability list, which is how
    // a user who can log in but cannot upload is caught here rather than
    // halfway through publishing a listing.
    res = await fetch(`${base}/wp-json/wp/v2/users/me?context=edit`, {
      headers: { Authorization: auth },
      cache: "no-store",
    });
  } catch (error) {
    throw new WpError(
      `WordPress nije dostupan: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  if (!res.ok) throw await failure(res, "Provjera nije uspjela");

  const body = (await res.json()) as {
    name?: string;
    capabilities?: Record<string, boolean>;
  };
  return {
    name: String(body.name ?? settings.wpUser),
    canUpload: Boolean(body.capabilities?.upload_files),
  };
}
