import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { IMAGE_TYPES, isMediaId } from "./media";

/**
 * Photos GEMA serves so Instagram can fetch them.
 *
 * Instagram does not take uploaded bytes for a message: it is handed an
 * address and downloads the picture itself. So a photo picked from the
 * computer, or a saved quick photo, lives here and is served at
 * /api/media/<id> — public, because Meta has no session, and safe to be
 * public because the id is 24 random bytes and nothing lists them.
 *
 * In the data folder, so it sits in the Docker volume with everything else.
 */

export type MediaKind = "quick" | "sent";

interface Entry {
  mime: string;
  kind: MediaKind;
  size: number;
  createdAt: string;
}

const DIR = path.join(process.cwd(), "data", "media");
const INDEX = path.join(DIR, "index.json");

/** A photo sent once is needed only until Instagram has copied it. */
const KEEP_SENT_DAYS = 14;

async function readIndex(): Promise<Record<string, Entry>> {
  try {
    return JSON.parse(await fs.readFile(INDEX, "utf8"));
  } catch {
    return {};
  }
}

async function writeIndex(index: Record<string, Entry>): Promise<void> {
  await fs.mkdir(DIR, { recursive: true });
  const tmp = `${INDEX}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(index, null, 2));
  await fs.rename(tmp, INDEX);
}

const fileOf = (id: string, mime: string) => path.join(DIR, `${id}.${IMAGE_TYPES[mime] ?? "bin"}`);

export async function saveMedia(bytes: Uint8Array, mime: string, kind: MediaKind): Promise<string> {
  if (!IMAGE_TYPES[mime]) throw new Error(`Nepodržana vrsta slike: ${mime}`);
  const id = randomBytes(24).toString("base64url");
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(fileOf(id, mime), bytes);
  const index = await readIndex();
  index[id] = { mime, kind, size: bytes.length, createdAt: new Date().toISOString() };
  await writeIndex(index);
  // Tidied on the way in rather than on a timer: sending is when new files
  // appear, so it is when old ones are worth clearing.
  await pruneSent(index).catch(() => {});
  return id;
}

export async function readMedia(id: string): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!isMediaId(id)) return null;
  const entry = (await readIndex())[id];
  if (!entry) return null;
  try {
    return { bytes: await fs.readFile(fileOf(id, entry.mime)), mime: entry.mime };
  } catch {
    return null;
  }
}

export async function deleteMedia(id: string): Promise<void> {
  if (!isMediaId(id)) return;
  const index = await readIndex();
  const entry = index[id];
  if (!entry) return;
  await fs.rm(fileOf(id, entry.mime), { force: true });
  delete index[id];
  await writeIndex(index);
}

async function pruneSent(index: Record<string, Entry>): Promise<void> {
  const cutoff = Date.now() - KEEP_SENT_DAYS * 86_400_000;
  let changed = false;
  for (const [id, entry] of Object.entries(index)) {
    if (entry.kind !== "sent" || Date.parse(entry.createdAt) > cutoff) continue;
    await fs.rm(fileOf(id, entry.mime), { force: true });
    delete index[id];
    changed = true;
  }
  if (changed) await writeIndex(index);
}
