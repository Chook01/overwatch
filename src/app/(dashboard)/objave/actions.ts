"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import {
  createMediaContainer, IgError, isPubliclyFetchable, publishingQuota,
  publishMedia,
} from "@/lib/instagram";
import { readAccounts } from "@/lib/instagramAccounts";
import {
  deletePost, deleteRawImage, listPosts, listRawImages, postImageUrl,
  internalUrl, RAW_IMAGE_MAX_BYTES, RAW_IMAGE_TYPES, RawImagesReadOnly, rawImageUrl,
  savePost, uploadRawImage,
} from "@/lib/pocketbase";
import { MissingCollection, type GeneratedPost } from "@/lib/generatedPosts";
import {
  formatHashtags, generatePostImage, instagramWouldCrop, PostError,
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
      // No `thumb=`: PocketBase serves only the sizes a field defines, and
      // asking for one it does not have returns the full file with no error.
      // Next's optimiser resizes instead, as it does on Galerija.
      thumb: rawImageUrl(pick.image),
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
    const res = await fetch(internalUrl(rawImageUrl(record)), {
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
  /** Caption and tags in one piece, which is what gets pasted. */
  description: string;
  created: string;
}

export type SavedListState = {
  posts?: SavedPostView[];
  page?: number;
  totalPages?: number;
  totalItems?: number;
  /** The collection is absent; the screen says which one rather than guessing. */
  missingCollection?: boolean;
  error?: string;
};

function toView(post: GeneratedPost): SavedPostView {
  return {
    id: post.id,
    url: postImageUrl(post),
    thumb: postImageUrl(post),
    caption: post.caption,
    hashtags: post.hashtags,
    description: post.description,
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
    if (error instanceof MissingCollection) return { missingCollection: true };
    return { error: error instanceof Error ? error.message : "Dohvat nije uspio." };
  }
}

export type SaveState = { ok?: string; id?: string; missingCollection?: boolean; error?: string };

/**
 * Put a generated post into the `generated` collection.
 *
 * The image comes back from the browser as the data URL it was rendered from,
 * because that is the only copy — the generator's answer was never written to
 * disk. The description goes up as edited rather than as proposed: what is
 * kept should be what was approved, and it is stored in one piece because
 * that is the shape the collection has and the shape Instagram wants.
 */
export async function savePostToPocketBase(input: {
  dataUrl: string;
  description: string;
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

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

  try {
    const saved = await savePost(
      {
        bytes,
        mime: mime || "image/jpeg",
        filename: `image_${stamp}.${mime === "image/png" ? "png" : "jpg"}`,
        description: input.description,
      },
      session.user.pbToken,
    );
    return { ok: "Spremljeno u PocketBase.", id: saved.id };
  } catch (error) {
    if (error instanceof MissingCollection) return { missingCollection: true };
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

/* ------------------------------------------------- the raw_images shelf */

export interface ShelfImage {
  id: string;
  thumb: string;
  url: string;
  created: string;
  /** True once this photograph has been made into a post. */
  used: boolean;
}

export type ShelfState = {
  images?: ShelfImage[];
  /** PocketBase will only let a superuser write to raw_images. */
  readOnly?: boolean;
  error?: string;
};

export async function listShelf(): Promise<ShelfState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  try {
    const [shelf, used] = await Promise.all([
      listRawImages(session.user.pbToken),
      usedIds(),
    ]);
    return {
      images: shelf.map((image) => ({
        id: image.id,
        thumb: rawImageUrl(image),
        url: rawImageUrl(image),
        created: image.created,
        used: used.has(image.id),
      })),
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Zbirka nije dostupna.",
    };
  }
}

export type UploadState = {
  added?: number;
  failed?: string[];
  readOnly?: boolean;
  error?: string;
};

/**
 * Put photographs on the shelf.
 *
 * Uploaded one at a time rather than in one request: PocketBase takes one
 * record per call, and a batch that failed halfway would leave the operator
 * guessing which of the ten arrived. Each failure is named instead.
 */
export async function uploadToShelf(form: FormData): Promise<UploadState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const files = form
    .getAll("images")
    .filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: "Nema odabranih datoteka." };

  let added = 0;
  const failed: string[] = [];

  for (const file of files) {
    if (!RAW_IMAGE_TYPES.includes(file.type.toLowerCase())) {
      failed.push(`${file.name}: format ${file.type || "nepoznat"} nije podržan`);
      continue;
    }
    if (file.size > RAW_IMAGE_MAX_BYTES) {
      failed.push(
        `${file.name}: ${(file.size / 1024 / 1024).toFixed(1)} MB, najviše ${RAW_IMAGE_MAX_BYTES / 1024 / 1024} MB`,
      );
      continue;
    }

    try {
      await uploadRawImage(
        {
          bytes: new Uint8Array(await file.arrayBuffer()),
          type: file.type,
          name: file.name,
        },
        session.user.pbToken,
      );
      added++;
    } catch (error) {
      // A closed collection is a setting, not a per-file problem: the rest
      // would fail the same way, so stop and say so once.
      if (error instanceof RawImagesReadOnly) return { added, readOnly: true };
      failed.push(`${file.name}: ${error instanceof Error ? error.message : "nije poslano"}`);
    }
  }

  revalidatePath("/objave");
  return { added, failed: failed.length > 0 ? failed : undefined };
}

export async function removeFromShelf(id: string): Promise<UploadState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  try {
    await deleteRawImage(id, session.user.pbToken);
    revalidatePath("/objave");
    return { added: 0 };
  } catch (error) {
    if (error instanceof RawImagesReadOnly) return { readOnly: true };
    return { error: error instanceof Error ? error.message : "Brisanje nije uspjelo." };
  }
}

/* ------------------------------------------------- publishing to Instagram */

export interface PublishTarget {
  username: string;
  /** Posts already made in Meta's rolling 24-hour window. */
  used: number;
  limit: number;
}

export type PublishState = {
  permalink?: string;
  mediaId?: string;
  ok?: string;
  error?: string;
};

/**
 * Put a picture on Instagram.
 *
 * Two steps because Meta makes it two: the picture is staged, which is where a
 * url it cannot fetch is rejected, and only then published. A generated image
 * exists solely in the browser until now, so it is written to PocketBase first
 * — Instagram downloads the file itself and there is nothing to download
 * otherwise.
 *
 * Nothing here runs without a person pressing the button. A post is public and
 * cannot be taken back quietly.
 */
export async function publishToInstagram(input: {
  accountUsername: string;
  caption: string;
  /** An image already in PocketBase, used as-is. */
  imageUrl?: string;
  /** A generated image, stored first so that it has a url at all. */
  dataUrl?: string;
}): Promise<PublishState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const account = (await readAccounts()).find((a) => a.username === input.accountUsername);
  if (!account) return { error: "Račun nije povezan." };

  let imageUrl = input.imageUrl ?? "";

  if (!imageUrl && input.dataUrl) {
    const saved = await savePostToPocketBase({
      dataUrl: input.dataUrl,
      description: input.caption,
    });
    if (saved.error || saved.missingCollection || !saved.id) {
      return {
        error:
          saved.error ??
          "Zbirka „generated” nije dostupna, a slika mora negdje postojati prije objave.",
      };
    }
    const stored = (await listPosts(1, session.user.pbToken)).items.find(
      (p) => p.id === saved.id,
    );
    if (!stored) return { error: "Spremljena slika nije pronađena." };
    imageUrl = postImageUrl(stored);
  }

  if (!imageUrl) return { error: "Nema slike za objavu." };

  if (!isPubliclyFetchable(imageUrl)) {
    return {
      error:
        "Instagram sam preuzima sliku s adrese koju mu damo, a ova aplikacija " +
        "trenutno koristi lokalni PocketBase koji Meta ne može dohvatiti. " +
        "Objava radi kad NEXT_PUBLIC_PB_URL pokazuje na javni PocketBase.",
    };
  }

  try {
    const creationId = await createMediaContainer(
      account.token,
      settings,
      imageUrl,
      input.caption,
    );
    const published = await publishMedia(account.token, settings, creationId);
    revalidatePath("/objave");
    return {
      ok: `Objavljeno na @${account.username}.`,
      mediaId: published.mediaId,
      permalink: published.permalink,
    };
  } catch (error) {
    return { error: error instanceof IgError ? error.message : "Objava nije uspjela." };
  }
}

/** Which accounts can be posted to, and how much of the daily quota is left. */
export async function publishTargets(): Promise<{ targets?: PublishTarget[]; error?: string }> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const accounts = await readAccounts();
  if (accounts.length === 0) return { targets: [] };

  const targets = await Promise.all(
    accounts.map(async (account) => {
      try {
        const quota = await publishingQuota(account.token, settings);
        return { username: account.username, used: quota.used, limit: quota.limit };
      } catch {
        return { username: account.username, used: 0, limit: 0 };
      }
    }),
  );
  return { targets };
}
