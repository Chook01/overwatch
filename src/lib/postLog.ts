import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Which photographs have already been made into posts.
 *
 * Only so "random" does not keep offering the same few. Losing the file costs
 * nothing but a round of repeats, which is why it is not in PocketBase.
 */
export interface PostUse {
  rawImageId: string;
  usedAt: string;
}

const FILE = path.join(process.cwd(), "data", "posts.json");

export async function readUses(): Promise<PostUse[]> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8"));
    return Array.isArray(raw) ? (raw as PostUse[]) : [];
  } catch {
    return [];
  }
}

export async function markUsed(rawImageId: string): Promise<void> {
  const all = await readUses();
  const next = [
    { rawImageId, usedAt: new Date().toISOString() },
    ...all.filter((u) => u.rawImageId !== rawImageId),
  ];
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next.slice(0, 1000), null, 2));
  await fs.rename(tmp, FILE);
}

export async function usedIds(): Promise<Set<string>> {
  return new Set((await readUses()).map((u) => u.rawImageId));
}
