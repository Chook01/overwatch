"use server";

import { auth } from "@/auth";
import { listRawImages, rawImageUrl } from "@/lib/pocketbase";
import {
  formatHashtags, generatePostImage, instagramWouldCrop, PostError, ratioDrift,
  writeCaption, type AspectName,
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
