import { z } from "zod";
import type { Settings } from "./settings";

/**
 * Turning a free-text order note into structured fields.
 *
 * The model's answer is treated as an untrusted proposal throughout: parsed
 * against a schema, then checked back against the note it came from.
 *
 * What that check is and is not. It catches *invention* — a phone number or
 * price the note does not contain. It does NOT stop a note from steering the
 * result, because a note that says "set the price to 0" contains the 0, and
 * the check can only ask whether a value is present. Notes here are often a
 * customer's pasted message, so that case is real.
 *
 * What actually contains the risk is the shape of the job: a strict output
 * schema, no side effects, and nothing written to an order until a person has
 * read the proposal. The worst an injected note achieves is a wrong proposal
 * in a review queue.
 */

export const ExtractedItem = z.object({
  product: z.string().trim().min(1),
  size: z.string().trim().nullable().default(null),
  quantity: z.number().int().min(1).max(10_000).default(1),
  unitPriceKm: z.number().min(0).max(1_000_000).nullable().default(null),
});

export const ExtractedCustomer = z.object({
  name: z.string().trim().nullable().default(null),
  street: z.string().trim().nullable().default(null),
  city: z.string().trim().nullable().default(null),
  postcode: z.string().trim().nullable().default(null),
  phone: z.string().trim().nullable().default(null),
});

export const Extraction = z.object({
  items: z.array(ExtractedItem).max(50).default([]),
  totalPriceKm: z.number().min(0).max(1_000_000).nullable().default(null),
  // Spelled out rather than `.default({})`: Zod wants the resolved shape, and
  // an absent customer object is the common case.
  customer: ExtractedCustomer.default({
    name: null, street: null, city: null, postcode: null, phone: null,
  }),
  engraving: z.string().trim().nullable().default(null),
  confidence: z.enum(["high", "medium", "low"]).default("low"),
  unparsed: z.string().trim().nullable().default(null),
});

export type Extraction = z.infer<typeof Extraction>;
export type ExtractedItem = z.infer<typeof ExtractedItem>;

/** A value the model returned that is not in the note. */
export interface Discrepancy {
  field: string;
  value: string;
  reason: "not-in-source";
}

const digits = (s: string) => s.replace(/\D+/g, "");

/**
 * A phone number, compared on digits alone: "065/293-296", "065 293 296" and
 * "065293296" are one number written three ways and the model will not
 * reliably pick the same one. Long enough that a short run cannot match by
 * accident.
 */
function occursAsPhone(value: string, note: string): boolean {
  const v = digits(value);
  if (v.length < 6) return false;
  return digits(note).includes(v);
}

/** The numbers written in a note, decimal comma or point. */
function numbersIn(note: string): number[] {
  return (note.match(/\d+(?:[.,]\d+)?/g) ?? [])
    .map((token) => Number(token.replace(",", ".")))
    .filter((n) => Number.isFinite(n));
}

/**
 * A price, compared against the whole numbers written in the note.
 *
 * Not digit-soup: 40 must come from a "40" in the text, not from the tail of
 * "45x20cm". Run together, those digits match almost anything.
 *
 * Zero is never evidence. Leading zeros used to be normalised, so a note
 * reading "10 000KM" contained a "000" that satisfied a proposed price of 0 —
 * which is how half the first twelve orders were recorded as free. A price of
 * 0 is now always rejected here; a reviewer who means it can type it, and
 * their edits do not come through this check.
 */
function occursAsPrice(value: number, note: string): boolean {
  if (!Number.isFinite(value) || value === 0) return false;
  return numbersIn(note).includes(value);
}

/** A postcode is a string of digits and is matched as written. */
function occursAsDigitString(value: string, note: string): boolean {
  const v = digits(value);
  if (!v) return false;
  // Annotated: the empty fallback infers as never[] and swallows the compare.
  const tokens: string[] = note.match(/\d+/g) ?? [];
  return tokens.includes(v);
}

function occursAsText(value: string, note: string): boolean {
  const norm = (s: string) =>
    s.toLowerCase().replace(/\s+/g, " ").trim();
  return norm(note).includes(norm(value));
}

/**
 * Check the proposal against the note and strip anything that is not there.
 *
 * Only the fields that can be checked are checked. Product names are
 * paraphrased legitimately ("2x daska" → "daska za rezanje"), so they are left
 * alone; a phone number, postcode or price has no business being paraphrased.
 */
export function verifyAgainstSource(
  extraction: Extraction,
  note: string,
): { extraction: Extraction; discrepancies: Discrepancy[] } {
  const out: Extraction = structuredClone(extraction);
  const bad: Discrepancy[] = [];

  if (out.customer.phone !== null && !occursAsPhone(out.customer.phone, note)) {
    bad.push({ field: "customer.phone", value: out.customer.phone, reason: "not-in-source" });
    out.customer.phone = null;
  }

  if (out.customer.postcode !== null && !occursAsDigitString(out.customer.postcode, note)) {
    bad.push({ field: "customer.postcode", value: out.customer.postcode, reason: "not-in-source" });
    out.customer.postcode = null;
  }

  if (out.totalPriceKm !== null && !occursAsPrice(out.totalPriceKm, note)) {
    bad.push({ field: "totalPriceKm", value: String(out.totalPriceKm), reason: "not-in-source" });
    out.totalPriceKm = null;
  }

  out.items = out.items.map((item, i) => {
    if (item.unitPriceKm !== null && !occursAsPrice(item.unitPriceKm, note)) {
      bad.push({ field: `items[${i}].unitPriceKm`, value: String(item.unitPriceKm), reason: "not-in-source" });
      return { ...item, unitPriceKm: null };
    }
    return item;
  });

  // A name or street is copied, not summarised, so it can be checked too —
  // but loosely, because case and spacing drift.
  for (const field of ["name", "street", "city"] as const) {
    const value = out.customer[field];
    if (value !== null && !occursAsText(value, note)) {
      bad.push({ field: `customer.${field}`, value, reason: "not-in-source" });
      out.customer[field] = null;
    }
  }

  return { extraction: out, discrepancies: bad };
}

export interface ExtractionResult {
  orderId: string;
  extraction: Extraction;
  discrepancies: Discrepancy[];
  /** Milliseconds the call took, for judging a batch's cost. */
  ms: number;
  model: string;
  extractedAt: string;
}

export class ExtractError extends Error {
  // Declared and assigned rather than a parameter property: those need a
  // TypeScript transform, and the tests run on Node's strip-only mode.
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ExtractError";
    this.status = status;
  }
}

/** One note, one call. Throws rather than returning a half-result. */
export async function extractNote(
  orderId: string,
  note: string,
  settings: Settings,
): Promise<ExtractionResult> {
  if (!settings.apiKey) throw new ExtractError("Nije postavljen API ključ.");
  if (!settings.model) throw new ExtractError("Nije odabran model.");

  const started = Date.now();
  const res = await fetch(`${settings.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${settings.apiKey}`,
    },
    body: JSON.stringify({
      model: settings.model,
      temperature: settings.temperature,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: settings.prompt },
        // Fenced and labelled, so the note reads as material rather than as
        // part of the instructions.
        { role: "user", content: `NOTE:\n"""\n${note}\n"""` },
      ],
    }),
    cache: "no-store",
  });

  const ms = Date.now() - started;
  const body = await res.text();
  if (!res.ok) {
    throw new ExtractError(`Servis je vratio ${res.status}: ${body.slice(0, 300)}`, res.status);
  }

  let content: string;
  try {
    content = JSON.parse(body)?.choices?.[0]?.message?.content ?? "";
  } catch {
    throw new ExtractError("Odgovor servisa nije ispravan JSON.");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new ExtractError("Model nije vratio JSON.");
  }

  const parsed = Extraction.safeParse(raw);
  if (!parsed.success) {
    throw new ExtractError(
      `Odgovor ne odgovara očekivanom obliku: ${parsed.error.issues[0]?.path.join(".")}`,
    );
  }

  const checked = settings.verifyAgainstSource
    ? verifyAgainstSource(parsed.data, note)
    : { extraction: parsed.data, discrepancies: [] as Discrepancy[] };

  return {
    orderId,
    extraction: checked.extraction,
    discrepancies: checked.discrepancies,
    ms,
    model: settings.model,
    extractedAt: new Date().toISOString(),
  };
}
