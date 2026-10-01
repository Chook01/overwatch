import { z } from "zod";
import { FEATURE_IDS, isFeatureId } from "./features.ts";
import type { Settings } from "./settings";

/**
 * Turning one settings tab's form into a settings change.
 *
 * Separate from the server action, and pure, because this is the part that can
 * quietly destroy something. The first version had every tab post every
 * setting, carrying the other tabs' values along in hidden inputs; that works
 * until someone adds a field and forgets a hidden input, at which point saving
 * one tab resets a setting on another and nothing says so. Naming the section
 * makes an omitted field mean "not mine to touch", which is what it always
 * meant — and puts the rule somewhere it can be tested.
 */

export const SECTIONS = {
  znacajke: z.object({
    disabledFeatures: z.array(z.string().refine(isFeatureId, "Nepoznata značajka.")),
  }),
  /** The gateway every model call goes through, shared by every tool. */
  ai: z.object({
    baseUrl: z.string().trim().url("Adresa servisa nije ispravan URL."),
  }),
  prepoznavanje: z.object({
    model: z.string().trim(),
    prompt: z.string().trim().min(1, "Upute ne smiju biti prazne."),
    temperature: z.coerce.number().min(0).max(2),
    batchSize: z.coerce.number().int().min(1).max(500),
    requestDelayMs: z.coerce.number().int().min(0).max(10_000),
    verifyAgainstSource: z.coerce.boolean(),
    autoAccept: z.enum(["none", "high", "high-medium"]),
  }),
  /** The shop: WooCommerce keys and the WordPress login for media, one site. */
  trgovina: z.object({
    wooUrl: z.union([z.literal(""), z.string().trim().url("Adresa trgovine nije ispravan URL.")]),
    wooStatuses: z.string().trim(),
    wooPushTracking: z.coerce.boolean(),
    wooCompleteOnPaid: z.coerce.boolean(),
    wpUser: z.string().trim(),
  }),
  artikli: z.object({
    visionModel: z.string().trim(),
    productPrompt: z.string().trim().min(1, "Upute ne smiju biti prazne."),
    productStatus: z.enum(["draft", "publish"]),
  }),
  instagram: z.object({
    igAppId: z.string().trim(),
    igApiVersion: z.string().trim().regex(/^v\d+\.\d+$/, "Verzija izgleda kao v23.0."),
  }),
  objave: z.object({
    imageModel: z.string().trim(),
    imagePrompt: z.string().trim().min(1, "Upute ne smiju biti prazne."),
    captionPrompt: z.string().trim().min(1, "Upute ne smiju biti prazne."),
    postAspect: z.enum(["1:1", "4:5", "9:16"]),
  }),
  asistent: z.object({
    assistantModel: z.string().trim(),
  }),
} as const;

export type SectionName = keyof typeof SECTIONS;

/** Which secret fields belong to which tab, and nowhere else. */
const SECRETS: Record<SectionName, (keyof Settings)[]> = {
  znacajke: [],
  ai: ["apiKey"],
  // The tools below all run on the key from the AI section.
  prepoznavanje: [],
  trgovina: ["wooKey", "wooSecret", "wpAppPassword"],
  artikli: [],
  objave: [],
  instagram: ["igAppSecret"],
  asistent: [],
};

/** Tickboxes, which a browser omits from the form entirely when they are off. */
const CHECKBOXES = new Set([
  "verifyAgainstSource",
  "wooPushTracking",
  "wooCompleteOnPaid",
]);

export function isSection(value: string): value is SectionName {
  return Object.hasOwn(SECTIONS, value);
}

export type ApplyResult =
  | { ok: true; settings: Settings; cleared: (keyof Settings)[] }
  | { ok: false; error: string };

/**
 * Merge one tab's form onto the settings currently held.
 *
 * A secret is never sent to the browser, so its field is rendered blank on
 * every load. Blank therefore has to mean "leave it alone", and a tickbox is
 * the only way to erase one.
 */
export function applySection(
  current: Settings,
  section: string,
  form: FormData,
): ApplyResult {
  if (!isSection(section)) return { ok: false, error: "Nepoznat odjeljak postavki." };
  const schema = SECTIONS[section];

  const input: Record<string, unknown> = {};
  if (section === "znacajke") {
    // One tickbox per feature, ticked = on. What is stored is the unticked
    // ones, so a feature added later is on until someone turns it off.
    input.disabledFeatures = FEATURE_IDS.filter((id) => form.get(`feature_${id}`) !== "on");
  } else {
    for (const key of Object.keys(schema.shape)) {
      input[key] = CHECKBOXES.has(key) ? form.get(key) === "on" : (form.get(key) ?? "");
    }
  }

  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Neispravni podaci." };
  }

  const secrets: Partial<Settings> = {};
  const cleared: (keyof Settings)[] = [];
  for (const name of SECRETS[section]) {
    const clear = form.get(`clear${name[0].toUpperCase()}${name.slice(1)}`) === "on";
    if (clear) {
      secrets[name] = "" as never;
      cleared.push(name);
      continue;
    }
    const typed = String(form.get(name) ?? "").trim();
    if (typed) secrets[name] = typed as never;
  }

  return {
    ok: true,
    settings: { ...current, ...parsed.data, ...secrets },
    cleared,
  };
}
