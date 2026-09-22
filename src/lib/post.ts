import { z } from "zod";
import type { Settings } from "./settings";

/**
 * Turning a photograph from the raw_images shelf into a post: a produced
 * image, and a caption to go under it.
 *
 * The two halves are deliberately given different sources. The caption is
 * written from the ORIGINAL photograph, never from the generated one — the
 * generator may have altered the piece, and a caption describing an invention
 * would make that invention sound deliberate.
 *
 * What this cannot check. An image model rebuilds what it is shown, and it
 * does not know that the checkerboard on a Croatian grb has a fixed number of
 * squares or that the name on a board belongs to a real customer. The prompt
 * asks it to leave the object alone; nothing here can confirm that it did.
 * That is why both pictures are put side by side for a person to compare, and
 * why nothing is posted anywhere from this app.
 */

export const ASPECTS = {
  "1:1": { w: 1, h: 1, label: "Kvadrat 1:1" },
  "4:5": { w: 4, h: 5, label: "Portret 4:5" },
  "9:16": { w: 9, h: 16, label: "Priča 9:16" },
} as const;

export type AspectName = keyof typeof ASPECTS;

export function aspectRatio(name: AspectName): number {
  const a = ASPECTS[name];
  return a.w / a.h;
}

/**
 * Instagram crops a feed image whose ratio falls outside 4:5 to 1.91:1. A
 * generated image is usually close to what was asked for but rarely exact —
 * 928x1152 is 0.806 where 4:5 is 0.800 — so the question is not "is it exact"
 * but "will the feed leave it alone".
 */
export function instagramWouldCrop(width: number, height: number): boolean {
  if (!width || !height) return false;
  const ratio = width / height;
  return ratio < 0.8 - 0.001 || ratio > 1.91 + 0.001;
}

/** How far off the requested shape the result landed, as a percentage. */
export function ratioDrift(
  width: number,
  height: number,
  aspect: AspectName,
): number {
  if (!width || !height) return 0;
  const want = aspectRatio(aspect);
  return Math.abs(width / height - want) / want * 100;
}

/**
 * Width and height straight out of the file's own header.
 *
 * Done by hand rather than with an image library: the app needs two numbers to
 * tell the operator what came back, and that is not worth a native dependency
 * that has to compile on every machine this runs on.
 */
export function imageSize(bytes: Uint8Array): { width: number; height: number } {
  const none = { width: 0, height: 0 };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // PNG: an IHDR chunk at a fixed offset.
  if (
    bytes.length > 24 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  // JPEG: walk the segment chain to a start-of-frame marker.
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      // C4, C8 and CC are Huffman and arithmetic tables, not frame headers.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
      }
      const length = view.getUint16(i + 2);
      if (length < 2) return none;
      i += 2 + length;
    }
    return none;
  }

  // WebP: a RIFF container, whose VP8/VP8L/VP8X chunks each store size differently.
  if (
    bytes.length > 30 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) {
    const chunk = String.fromCharCode(...bytes.slice(12, 16));
    if (chunk === "VP8X") {
      return {
        width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
        height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
      };
    }
    if (chunk === "VP8 ") {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    if (chunk === "VP8L") {
      const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }

  return none;
}

export const Caption = z.object({
  caption: z.string().trim().min(1),
  hashtags: z.array(z.string().trim().min(1)).max(30).default([]),
  altText: z.string().trim().default(""),
});

export type Caption = z.infer<typeof Caption>;

/**
 * Hashtags as they go into the post.
 *
 * The model is asked for them without the # so it cannot decide the
 * formatting; it is applied here, once, along with stripping the spaces that
 * would otherwise split one tag into two.
 */
export function formatHashtags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.replace(/^#+/, "").replace(/\s+/g, "").toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(`#${tag}`);
  }
  return out;
}

/**
 * Split an edited caption back into prose and tags.
 *
 * The operator edits one text box, but the saved record keeps the two apart so
 * the gallery can render them differently and a tag stays a tag.
 *
 * Only a trailing run of hashtag-only lines counts. A "#" in the middle of a
 * sentence is part of the sentence, and a caption that ends in a real sentence
 * has no tags at all rather than a guess at some.
 */
export function splitCaption(text: string): { text: string; tags: string[] } {
  const lines = text.split("\n");
  const tags: string[] = [];

  while (lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (last === "") { lines.pop(); continue; }
    const words = last.split(/\s+/);
    if (!words.every((w) => w.startsWith("#") && w.length > 1)) break;
    tags.unshift(...words);
    lines.pop();
  }

  return { text: lines.join("\n").trim(), tags };
}

export class PostError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "PostError";
    this.status = status;
  }
}

interface SourceImage {
  bytes: ArrayBuffer;
  type: string;
}

function dataUrl(image: SourceImage): string {
  return `data:${image.type};base64,${Buffer.from(image.bytes).toString("base64")}`;
}

async function gateway(
  settings: Settings,
  body: Record<string, unknown>,
): Promise<{ json: Record<string, unknown>; ms: number }> {
  if (!settings.apiKey) throw new PostError("Nije postavljen API ključ.");

  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${settings.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch (error) {
    throw new PostError(
      `Poziv nije uspio: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  const ms = Date.now() - started;
  const text = await res.text();
  if (!res.ok) {
    throw new PostError(`Servis je vratio ${res.status}: ${text.slice(0, 300)}`, res.status);
  }
  try {
    return { json: JSON.parse(text), ms };
  } catch {
    throw new PostError("Odgovor servisa nije ispravan JSON.");
  }
}

export interface GeneratedImage {
  /** A data URL, which is what the gateway returns and what the page renders. */
  dataUrl: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  ms: number;
  model: string;
}

/** Re-photograph the piece. One call, one image back. */
export async function generatePostImage(
  source: SourceImage,
  settings: Settings,
): Promise<GeneratedImage> {
  if (!settings.imageModel) throw new PostError("Nije odabran model za slike.");
  if (!settings.imagePrompt.trim()) throw new PostError("Upute za sliku su prazne.");

  const aspect = ASPECTS[settings.postAspect];
  const { json, ms } = await gateway(settings, {
    model: settings.imageModel,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `${settings.imagePrompt}\n\nOutput aspect ratio: ${aspect.w}:${aspect.h}.`,
          },
          { type: "image_url", image_url: { url: dataUrl(source) } },
        ],
      },
    ],
  });

  const choices = json.choices as
    | { message?: { images?: { image_url?: { url?: string } }[] } }[]
    | undefined;
  const url = choices?.[0]?.message?.images?.[0]?.image_url?.url;
  if (!url?.startsWith("data:")) {
    // The commonest cause by far: a model that reads images but cannot make
    // one, which answers with prose instead and no error.
    throw new PostError(
      "Model nije vratio sliku. Podržava li odabrani model izradu slika?",
    );
  }

  const comma = url.indexOf(",");
  const mime = url.slice(5, url.indexOf(";")) || "image/png";
  const binary = Buffer.from(url.slice(comma + 1), "base64");
  const { width, height } = imageSize(new Uint8Array(binary));

  return {
    dataUrl: url,
    mime,
    bytes: binary.length,
    width,
    height,
    ms,
    model: settings.imageModel,
  };
}

export interface WrittenCaption extends Caption {
  ms: number;
  model: string;
}

/**
 * Write the caption from the original photograph.
 *
 * Deliberately the original and not the generated image: if the generator
 * changed the piece, a caption written from its output would describe
 * something the workshop never made.
 */
export async function writeCaption(
  source: SourceImage,
  settings: Settings,
): Promise<WrittenCaption> {
  if (!settings.visionModel) throw new PostError("Nije odabran slikovni model.");
  // An empty system message makes the gateway answer 400 with
  // "system message must have content", which tells an operator nothing.
  if (!settings.captionPrompt.trim()) throw new PostError("Upute za opis su prazne.");

  const { json, ms } = await gateway(settings, {
    model: settings.visionModel,
    temperature: settings.temperature,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: settings.captionPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: "The photograph of the piece follows." },
          { type: "image_url", image_url: { url: dataUrl(source) } },
        ],
      },
    ],
  });

  const choices = json.choices as { message?: { content?: string } }[] | undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(choices?.[0]?.message?.content ?? "");
  } catch {
    throw new PostError("Model nije vratio JSON za opis.");
  }

  const parsed = Caption.safeParse(raw);
  if (!parsed.success) {
    throw new PostError(
      `Opis ne odgovara očekivanom obliku: ${parsed.error.issues[0]?.path.join(".")}`,
    );
  }

  return { ...parsed.data, ms, model: settings.visionModel };
}
