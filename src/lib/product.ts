import { z } from "zod";
import type { Settings } from "./settings";
import type { WooTerm } from "./woocommerce";

/**
 * Turning a photograph of finished work into a shop listing.
 *
 * The same stance as reading an order note: the model's answer is a proposal,
 * checked against something real before anyone sees it, and written nowhere
 * until a person has approved it.
 *
 * What is checked here is the taxonomy. Categories and tags are matched back
 * against the ones the shop actually has, and anything invented is stripped
 * and reported rather than quietly created. That matters more than it sounds:
 * a category is created by being named, so an unchecked model would grow a
 * second, nearly-identical tree beside the real one, and nobody prunes those.
 *
 * What is NOT checked is the prose. A description is writing, not extraction,
 * and there is nothing to compare it against — which is exactly why the price
 * is never the model's to set and the listing is created as a draft.
 */

export const ProductProposal = z.object({
  title: z.string().trim().min(1),
  shortDescription: z.string().trim().default(""),
  description: z.string().trim().default(""),
  category: z.string().trim().nullable().default(null),
  tags: z.array(z.string().trim().min(1)).max(20).default([]),
  material: z.string().trim().nullable().default(null),
  dimensions: z.string().trim().nullable().default(null),
  personalisable: z.boolean().default(false),
  confidence: z.enum(["high", "medium", "low"]).default("low"),
  notes: z.string().trim().nullable().default(null),
});

export type ProductProposal = z.infer<typeof ProductProposal>;

export class ProductError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ProductError";
    this.status = status;
  }
}

/**
 * Compare two term names the way a person would: ignoring case, accents and
 * spacing. "Daske za rezanje", "daske-za-rezanje" and "Daske Za Rezanje" are
 * one category written three ways, and the model will not reliably return the
 * spelling the shop uses.
 */
function foldTerm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findTerm(name: string, terms: WooTerm[]): WooTerm | undefined {
  const wanted = foldTerm(name);
  if (!wanted) return undefined;
  return terms.find(
    (t) => foldTerm(t.name) === wanted || foldTerm(t.slug) === wanted,
  );
}

export interface GroundedProposal {
  proposal: ProductProposal;
  category: WooTerm | null;
  tags: WooTerm[];
  /** Names the model returned that the shop does not have. */
  invented: { field: "category" | "tags"; value: string }[];
}

/**
 * Map a proposal's category and tags onto terms the shop really has.
 *
 * Nothing is created here. A name with no match is removed from the proposal
 * and listed in `invented`, so the screen can show what the model wanted and
 * let a person decide, rather than the shop silently gaining a category.
 */
export function groundProposal(
  proposal: ProductProposal,
  categories: WooTerm[],
  tags: WooTerm[],
): GroundedProposal {
  const invented: GroundedProposal["invented"] = [];

  let category: WooTerm | null = null;
  if (proposal.category) {
    const match = findTerm(proposal.category, categories);
    if (match) category = match;
    else invented.push({ field: "category", value: proposal.category });
  }

  const matchedTags: WooTerm[] = [];
  for (const name of proposal.tags) {
    const match = findTerm(name, tags);
    // Deduplicated: a model asked for tags will happily return "daska" and
    // "daske", which fold to different strings but can match the same term.
    if (match) {
      if (!matchedTags.some((t) => t.id === match.id)) matchedTags.push(match);
    } else {
      invented.push({ field: "tags", value: name });
    }
  }

  return {
    proposal: {
      ...proposal,
      category: category?.name ?? null,
      tags: matchedTags.map((t) => t.name),
    },
    category,
    tags: matchedTags,
    invented,
  };
}

/**
 * The listing body sent to WooCommerce.
 *
 * Kept out of the model's hands: it decides the words, this decides the shape.
 * Paragraphs become <p> because Woo renders the description as HTML and plain
 * newlines would collapse into one block of text.
 */
export function descriptionHtml(proposal: ProductProposal): string {
  const paragraphs = proposal.description
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br />")}</p>`);
  return paragraphs.join("\n");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** The attributes worth showing in the shop, skipping the ones left unknown. */
export function attributesFor(
  proposal: ProductProposal,
): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  if (proposal.material) out.push({ name: "Materijal", value: proposal.material });
  if (proposal.dimensions) out.push({ name: "Dimenzije", value: proposal.dimensions });
  if (proposal.personalisable) {
    out.push({ name: "Personalizacija", value: "Po narudžbi" });
  }
  return out;
}

export interface ProposalResult {
  grounded: GroundedProposal;
  ms: number;
  model: string;
}

/** A photograph as the gateway wants it: a base64 data URL. */
export interface ImageInput {
  bytes: ArrayBuffer;
  type: string;
}

function dataUrl(image: ImageInput): string {
  return `data:${image.type};base64,${Buffer.from(image.bytes).toString("base64")}`;
}

/**
 * Read one piece's photographs and propose a listing.
 *
 * Several photographs of the same object go into a single call rather than one
 * call each: they are angles on one thing, and asking three times would give
 * three different titles to reconcile.
 */
export async function proposeProduct(
  images: ImageInput[],
  settings: Settings,
  terms: { categories: WooTerm[]; tags: WooTerm[] },
): Promise<ProposalResult> {
  if (!settings.apiKey) throw new ProductError("Nije postavljen API ključ.");
  if (!settings.visionModel) throw new ProductError("Nije odabran slikovni model.");
  if (images.length === 0) throw new ProductError("Nema slika.");

  const catalogue = [
    "EXISTING CATEGORIES (choose exactly one, copied exactly, or null):",
    terms.categories.length
      ? terms.categories.map((c) => `- ${c.name}`).join("\n")
      : "- (none yet)",
    "",
    "EXISTING TAGS (choose only from these, copied exactly):",
    terms.tags.length
      ? terms.tags.map((t) => `- ${t.name}`).join("\n")
      : "- (none yet)",
  ].join("\n");

  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${settings.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.visionModel,
        temperature: settings.temperature,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: settings.productPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: catalogue },
              {
                type: "text",
                text:
                  images.length > 1
                    ? `${images.length} photographs of the same piece follow.`
                    : "A photograph of the piece follows.",
              },
              ...images.map((image) => ({
                type: "image_url" as const,
                image_url: { url: dataUrl(image) },
              })),
            ],
          },
        ],
      }),
      cache: "no-store",
    });
  } catch (error) {
    throw new ProductError(
      `Poziv nije uspio: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  const ms = Date.now() - started;
  const body = await res.text();
  if (!res.ok) {
    throw new ProductError(
      `Servis je vratio ${res.status}: ${body.slice(0, 300)}`,
      res.status,
    );
  }

  let content: string;
  try {
    content = JSON.parse(body)?.choices?.[0]?.message?.content ?? "";
  } catch {
    throw new ProductError("Odgovor servisa nije ispravan JSON.");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new ProductError("Model nije vratio JSON. Podržava li odabrani model slike?");
  }

  const parsed = ProductProposal.safeParse(raw);
  if (!parsed.success) {
    throw new ProductError(
      `Odgovor ne odgovara očekivanom obliku: ${parsed.error.issues[0]?.path.join(".")}`,
    );
  }

  return {
    grounded: groundProposal(parsed.data, terms.categories, terms.tags),
    ms,
    model: settings.visionModel,
  };
}
