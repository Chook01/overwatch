/**
 * Cutting boards listed straight from their photographs' filenames.
 *
 * The workshop names each finished board's photo `daska-<drvo>-<dužina>-
 * <širina>-<cijena>.webp` — "daska-orah-45-21-45" is a 45 × 21 cm walnut board
 * at 45 KM. Everything a board listing needs is in that name, so nothing here
 * is guessed and no model is asked.
 *
 * The rules below copy what the shop already does by hand, read off its ~90
 * existing boards, so the new listings sit beside the old ones unnoticed.
 */

/**
 * Woods the shop files under a subcategory of their own, and names in the
 * title. Any other wood — orah, bukva, trešnja — is a plain board, as the
 * shop has always listed them.
 */
export const SPECIAL_WOODS = ["epoxy", "maslina"] as const;

/** Parent category every board goes in. */
export const BOARD_CATEGORY = "daska-za-rezanje";

/** Tag every board carries alongside its wood. */
export const BOARD_TAG = "daska";

export interface Board {
  file: string;
  wood: string;
  lengthCm: number;
  widthCm: number;
  priceKm: number;
  title: string;
  /** Category slugs: parent, size, and for epoxy/maslina the material. */
  categories: string[];
  /** Tag slugs. The wood's may not exist in the shop; the caller drops it. */
  tags: string[];
}

export type Parsed = { board: Board } | { file: string; skip: string };

const NAME = /^daska(?:-([a-z]+))?-(\d+)-(\d+)-(\d+)\.(webp|jpe?g|png)$/i;

/**
 * The size subcategory, by length.
 *
 * Boundaries go up, as the shop has always filed them: a 40 cm board is
 * Srednje, a 55 cm one Velike, a 70 cm one Dugačke.
 */
export function sizeCategory(lengthCm: number): string {
  if (lengthCm < 40) return "male-do-40-cm";
  if (lengthCm < 55) return "srednje-40-55-cm";
  if (lengthCm < 70) return "velike-55-70-cm";
  return "dugacke-70-cm";
}

export function parseBoardFile(file: string): Parsed {
  const m = NAME.exec(file);
  if (!m) return { file, skip: "ime nije oblika daska-drvo-dužina-širina-cijena" };

  const [, rawWood, l, w, p] = m;
  if (!rawWood) return { file, skip: "u imenu nema vrste drva" };
  const wood = rawWood.toLowerCase();
  const special = (SPECIAL_WOODS as readonly string[]).includes(wood);

  const lengthCm = Number(l);
  const widthCm = Number(w);
  const priceKm = Number(p);
  // Zero is never a price here either: a filename typed with a 0 is a
  // mistake, and the shop would sell the board for nothing.
  if (!lengthCm || !widthCm) return { file, skip: "dimenzija je nula" };
  if (!priceKm) return { file, skip: "cijena je nula" };
  if (widthCm > lengthCm) return { file, skip: "širina je veća od dužine" };

  const suffix = special ? ` - ${wood.toUpperCase()}` : "";
  return {
    board: {
      file,
      wood,
      lengthCm,
      widthCm,
      priceKm,
      title: `Daska za rezanje ${lengthCm}cm x ${widthCm}cm${suffix}`,
      categories: [
        BOARD_CATEGORY,
        sizeCategory(lengthCm),
        ...(special ? [wood] : []),
      ],
      tags: [BOARD_TAG, wood],
    },
  };
}
