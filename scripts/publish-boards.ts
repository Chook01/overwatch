/**
 * List a folder of cutting-board photographs in the shop, one product each.
 *
 *   npm run boards -- ~/Pictures/Daske/2026/11            # shows the plan
 *   npm run boards -- ~/Pictures/Daske/2026/11 --publish  # creates them
 *
 * Run from the repo root: settings and the import ledger live in `data/`.
 *
 * What has been listed is remembered in `data/boards.json` by path, so a
 * second run over the same folder creates nothing twice. Nothing is compared
 * against the shop's own titles: a new 45 × 20 board at 45 KM is a different
 * board from the one sold in August, with the same name.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { parseBoardFile, type Board } from "../src/lib/boards.ts";
import { addPublished } from "../src/lib/productLog.ts";
import { readSettings } from "../src/lib/settings.ts";
import { createProduct, listProductCategories, listProductTags } from "../src/lib/woocommerce.ts";
import { uploadMedia } from "../src/lib/wordpress.ts";

const LEDGER = path.join(process.cwd(), "data", "boards.json");

interface LedgerEntry {
  path: string;
  productId: number;
  permalink: string;
  at: string;
}

async function readLedger(): Promise<LedgerEntry[]> {
  try {
    const raw = JSON.parse(await fs.readFile(LEDGER, "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

async function appendLedger(entry: LedgerEntry): Promise<void> {
  const all = await readLedger();
  all.push(entry);
  await fs.mkdir(path.dirname(LEDGER), { recursive: true });
  await fs.writeFile(LEDGER, JSON.stringify(all, null, 2) + "\n");
}

const TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};

async function main() {
  const args = process.argv.slice(2);
  const publish = args.includes("--publish");
  const dir = args.find((a) => !a.startsWith("--"));
  if (!dir) {
    console.error("Upotreba: npm run boards -- <mapa> [--publish]");
    process.exit(1);
  }
  const folder = path.resolve(dir.replace(/^~(?=\/)/, process.env.HOME ?? "~"));

  const settings = await readSettings();
  const [categories, tags] = await Promise.all([
    listProductCategories(settings),
    listProductTags(settings),
  ]);
  const categoryId = new Map(categories.map((c) => [c.slug, c.id]));
  const tagId = new Map(tags.map((t) => [t.slug, t.id]));

  const done = new Set((await readLedger()).map((e) => e.path));
  const files = (await fs.readdir(folder, { withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => e.name)
    .sort();

  const todo: Board[] = [];
  for (const file of files) {
    const full = path.join(folder, file);
    if (done.has(full)) {
      console.log(`  već objavljeno  ${file}`);
      continue;
    }
    const r = parseBoardFile(file);
    if ("skip" in r) {
      console.log(`  PRESKAČEM       ${file} — ${r.skip}`);
      continue;
    }
    // A slug the shop lacks is refused rather than created: a category is
    // made by being named, and nobody prunes the near-duplicates.
    // Tags are looser: a board of a wood the shop has no tag for is still a
    // board, listed with the tags that do exist.
    const missing = r.board.categories.filter((s) => !categoryId.has(s));
    if (missing.length) {
      console.log(`  PRESKAČEM       ${file} — trgovina nema kategoriju: ${missing.join(", ")}`);
      continue;
    }
    const absentTags = r.board.tags.filter((s) => !tagId.has(s));
    if (absentTags.length) {
      console.log(`  bez oznake      ${file} — trgovina nema: ${absentTags.join(", ")}`);
      r.board.tags = r.board.tags.filter((s) => tagId.has(s));
    }
    todo.push(r.board);
    console.log(
      `  ${publish ? "objavljujem" : "objavilo bi se"}  ${file}\n` +
        `      ${r.board.title} · ${r.board.priceKm} KM · ${r.board.categories.join(", ")} · #${r.board.tags.join(" #")}`,
    );
  }

  if (!publish) {
    console.log(`\n${todo.length} za objavu. Ništa nije poslano; dodajte --publish.`);
    return;
  }

  let ok = 0;
  for (const board of todo) {
    const full = path.join(folder, board.file);
    try {
      const bytes = await fs.readFile(full);
      const media = await uploadMedia(settings, {
        bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        type: TYPES[path.extname(board.file).toLowerCase()],
        // Kept as the workshop named it: the filename already says what the
        // board is, and the shop's existing photos are named the same way.
        name: board.file,
      });
      const created = await createProduct(settings, {
        name: board.title,
        status: "publish",
        regularPrice: board.priceKm,
        description: "",
        shortDescription: "",
        categoryIds: board.categories.map((s) => categoryId.get(s)!),
        tagIds: board.tags.map((s) => tagId.get(s)!),
        imageIds: [media.id],
        attributes: [],
      });
      await appendLedger({ path: full, productId: created.id, permalink: created.permalink, at: new Date().toISOString() });
      await addPublished({
        productId: created.id,
        title: board.title,
        status: created.status,
        permalink: created.permalink,
        priceKm: board.priceKm,
        images: 1,
        publishedAt: new Date().toISOString(),
        fromOrderId: "",
      });
      ok++;
      console.log(`  ✓ ${board.title} → ${created.permalink}`);
    } catch (error) {
      // One failure stops the run: a shop that refused one board will refuse
      // the next for the same reason, and the ledger makes rerunning safe.
      console.error(`  ✗ ${board.file}: ${error instanceof Error ? error.message : error}`);
      break;
    }
  }
  console.log(`\nObjavljeno ${ok} od ${todo.length}.`);
}

await main();
