"use server";

import { auth } from "@/auth";
import {
  deletePost, listPosts, listRawImages, postImageUrl, rawImageUrl, savePost,
} from "@/lib/pocketbase";
import { MissingCollection, type GeneratedPost } from "@/lib/generatedPosts";
import {
  formatHashtags, generatePostImage, imageSize, instagramWouldCrop, PostError,
  ratioDrift, writeCaption, type AspectName,
} from "@/lib/post";
import { markUsed, usedIds } from "@/lib/postLog";
import { pickRandom, type RawImage } from "@/lib/rawImages";
import { readSettings } from "@/lib/settings";

export interface DrawnPhoto {
  id: string;
  url: string;
  thumb: string;
  /** Photographs on the shelf not yet made into a post. */
  remaining: number;
  total: number;
  /** The shelf ran out and started a fresh round. */
  cycled: boolean;
}

export type DrawState = { photo?: DrawnPhoto; error?: string };

/**
 * One photograph from the shelf, at random.
 *
 * Separate from generating on purpose: drawing costs nothing, generating costs
 * real money, and a photograph that is wrong for a post should be skippable
 * before anything is spent on it.
 */
export async function drawPhoto(skip: string[] = []): Promise<DrawState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  let shelf: RawImage[];
  try {
    shelf = await listRawImages(session.user.pbToken);
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? `Zbirka raw_images nije dostupna: ${error.message}`
          : "Zbirka raw_images nije dostupna.",
    };
  }
  if (shelf.length === 0) return { error: "Zbirka raw_images je prazna." };

  // What was skipped in this sitting counts as used for the draw, so pressing
  // "druga fotografija" cannot hand back the one just rejected.
  const used = await usedIds();
  const pick = pickRandom(shelf, [...used, ...skip]);
  if (!pick) return { error: "Nema fotografije za odabir." };

  return {
    photo: {
      id: pick.image.id,
      url: rawImageUrl(pick.image),
      thumb: rawImageUrl(pick.image, "700x0"),
      remaining: pick.remaining,
      total: shelf.length,
      cycled: pick.cycled,
    },
  };
}

export interface MadePost {
  image: {
    dataUrl: string;
    width: number;
    height: number;
    bytes: number;
    model: string;
    ms: number;
  };
  /** True when Instagram's feed would crop what came back. */
  wouldCrop: boolean;
  /** How far the result landed from the requested shape, as a percentage. */
  drift: number;
  aspect: AspectName;
  caption: string;
  hashtags: string[];
  altText: string;
  captionModel: string;
}

export type MakeState = { post?: MadePost; error?: string };

/**
 * Produce the image and write the caption.
 *
 * Both run against the ORIGINAL photograph and they run together: the caption
 * must describe the piece as it really is, not as the image model redrew it,
 * and there is no reason for the operator to wait for one and then the other.
 */
export async function makePost(rawImageId: string): Promise<MakeState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  if (!settings.imageModel) return { error: "Nije odabran model za slike. Otvorite Postavke." };
  if (!settings.visionModel) return { error: "Nije odabran slikovni model. Otvorite Postavke." };

  let shelf: RawImage[];
  try {
    shelf = await listRawImages(session.user.pbToken);
  } catch {
    return { error: "Zbirka raw_images nije dostupna." };
  }
  const record = shelf.find((i) => i.id === rawImageId);
  if (!record) return { error: "Fotografija više ne postoji." };

  let source: { bytes: ArrayBuffer; type: string };
  try {
    // The stored file rather than a thumbnail: the generator works from what
    // it is given, and a 200px thumbnail produces a 200px-worth of detail.
    const res = await fetch(rawImageUrl(record), {
      headers: session.user.pbToken ? { Authorization: session.user.pbToken } : {},
      cache: "no-store",
    });
    if (!res.ok) return { error: `Fotografija nije dohvaćena (${res.status}).` };
    source = {
      bytes: await res.arrayBuffer(),
      type: res.headers.get("content-type") || "image/jpeg",
    };
  } catch {
    return { error: "Fotografija nije dohvaćena." };
  }

  const [image, caption] = await Promise.allSettled([
    generatePostImage(source, settings),
    writeCaption(source, settings),
  ]);

  if (image.status === "rejected") {
    const reason = image.reason;
    return {
      error: reason instanceof PostError ? reason.message : "Izrada slike nije uspjela.",
    };
  }
  if (caption.status === "rejected") {
    const reason = caption.reason;
    return {
      error: reason instanceof PostError ? reason.message : "Pisanje opisa nije uspjelo.",
    };
  }

  // Marked only once something was actually produced, so a failed attempt
  // does not quietly remove a photograph from the shelf.
  await markUsed(rawImageId);

  const { width, height } = image.value;
  return {
    post: {
      image: {
        dataUrl: image.value.dataUrl,
        width,
        height,
        bytes: image.value.bytes,
        model: image.value.model,
        ms: image.value.ms,
      },
      wouldCrop: instagramWouldCrop(width, height),
      drift: ratioDrift(width, height, settings.postAspect),
      aspect: settings.postAspect,
      caption: caption.value.caption,
      hashtags: formatHashtags(caption.value.hashtags),
      altText: caption.value.altText,
      captionModel: caption.value.model,
    },
  };
}

/* ---------------------------------------------------------------- saving */

export interface SavedPostView {
  id: string;
  url: string;
  thumb: string;
  caption: string;
  hashtags: string[];
  altText: string;
  aspect: string;
  imageModel: string;
  width: number;
  height: number;
  created: string;
}

export type SavedListState = {
  posts?: SavedPostView[];
  page?: number;
  totalPages?: number;
  totalItems?: number;
  /** The collection has not been created yet; the screen explains how. */
  needsSetup?: boolean;
  error?: string;
};

function toView(post: GeneratedPost): SavedPostView {
  return {
    id: post.id,
    url: postImageUrl(post),
    thumb: postImageUrl(post, "400x0"),
    caption: post.caption,
    hashtags: post.hashtags,
    altText: post.altText,
    aspect: post.aspect,
    imageModel: post.imageModel,
    width: post.width,
    height: post.height,
    created: post.created,
  };
}

export async function listSavedPosts(page = 1): Promise<SavedListState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  try {
    const result = await listPosts(page, session.user.pbToken);
    return {
      posts: result.items.map(toView),
      page: result.page,
      totalPages: result.totalPages,
      totalItems: result.totalItems,
    };
  } catch (error) {
    if (error instanceof MissingCollection) return { needsSetup: true };
    return {
      error: error instanceof Error ? error.message : "Dohvat nije uspio.",
    };
  }
}

export type SaveState = { ok?: string; id?: string; needsSetup?: boolean; error?: string };

/**
 * Put a generated post into PocketBase.
 *
 * The image comes back from the browser as the data URL it was rendered from,
 * because that is the only copy — the generator's answer was never written to
 * disk. The caption travels as edited rather than as proposed: what is saved
 * should be what the operator approved.
 */
export async function savePostToPocketBase(input: {
  dataUrl: string;
  caption: string;
  hashtags: string[];
  altText: string;
  sourceImage: string;
  aspect: AspectName;
  imageModel: string;
  captionModel: string;
}): Promise<SaveState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const comma = input.dataUrl.indexOf(",");
  if (!input.dataUrl.startsWith("data:") || comma < 0) {
    return { error: "Slika nije ispravna." };
  }
  const mime = input.dataUrl.slice(5, input.dataUrl.indexOf(";"));
  const bytes = new Uint8Array(Buffer.from(input.dataUrl.slice(comma + 1), "base64"));
  if (bytes.length === 0) return { error: "Slika je prazna." };

  const { width, height } = imageSize(bytes);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

  try {
    const saved = await savePost(
      {
        bytes,
        mime: mime || "image/jpeg",
        filename: `objava-${stamp}.${mime === "image/png" ? "png" : "jpg"}`,
        caption: input.caption,
        hashtags: input.hashtags,
        altText: input.altText,
        sourceImage: input.sourceImage,
        aspect: input.aspect,
        imageModel: input.imageModel,
        captionModel: input.captionModel,
        width,
        height,
      },
      session.user.pbToken,
    );
    return { ok: "Spremljeno u PocketBase.", id: saved.id };
  } catch (error) {
    if (error instanceof MissingCollection) return { needsSetup: true };
    return { error: error instanceof Error ? error.message : "Spremanje nije uspjelo." };
  }
}

export async function deleteSavedPost(id: string): Promise<{ ok?: boolean; error?: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  try {
    await deletePost(id, session.user.pbToken);
    return { ok: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Brisanje nije uspjelo." };
  }
}
