"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/auth";
import {
  attributesFor, descriptionHtml, proposeProduct, ProductError, ProductProposal,
} from "@/lib/product";
import { addPublished, readPublished } from "@/lib/productLog";
import { readSettings } from "@/lib/settings";
import {
  createProduct, listProductCategories, listProductTags, WooError, type WooTerm,
} from "@/lib/woocommerce";
import { MAX_UPLOAD_BYTES, uploadMedia, WpError } from "@/lib/wordpress";

/** Photographs of one piece; more than this is angles nobody needs. */
const MAX_IMAGES = 6;

export interface Catalogue {
  categories: WooTerm[];
  tags: WooTerm[];
}

export type CatalogueState = { catalogue?: Catalogue; error?: string };

/** The shop's own categories and tags, which the editor offers and the model must choose from. */
export async function loadCatalogue(): Promise<CatalogueState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  if (!settings.wooUrl || !settings.wooKey || !settings.wooSecret) {
    return { error: "Trgovina nije postavljena. Otvorite Postavke." };
  }

  try {
    const [categories, tags] = await Promise.all([
      listProductCategories(settings),
      listProductTags(settings),
    ]);
    return { catalogue: { categories, tags } };
  } catch (error) {
    return {
      error: error instanceof WooError ? error.message : "Dohvat kataloga nije uspio.",
    };
  }
}

/**
 * Read the uploaded photographs out of a form.
 *
 * Size and type are checked here as well as in the upload client, because this
 * is where a browser's file picker meets the server and neither the count nor
 * the bytes have been anyone's responsibility yet.
 */
async function imagesFrom(
  form: FormData,
): Promise<{ bytes: ArrayBuffer; type: string; name: string }[]> {
  const files = form.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) throw new ProductError("Odaberite barem jednu sliku.");
  if (files.length > MAX_IMAGES) {
    throw new ProductError(`Najviše ${MAX_IMAGES} slika po artiklu.`);
  }

  const out = [];
  for (const file of files) {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new ProductError(
        `"${file.name}" je ${(file.size / 1024 / 1024).toFixed(1)} MB, najviše ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
      );
    }
    out.push({ bytes: await file.arrayBuffer(), type: file.type, name: file.name });
  }
  return out;
}

export type ProposeState = {
  proposal?: ProductProposal;
  categoryId?: number | null;
  tagIds?: number[];
  invented?: { field: "category" | "tags"; value: string }[];
  ms?: number;
  model?: string;
  error?: string;
};

/** Look at the photographs and propose a listing. Writes nothing anywhere. */
export async function proposeListing(form: FormData): Promise<ProposeState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const catalogue = await loadCatalogue();
  if (catalogue.error) return { error: catalogue.error };

  try {
    const images = await imagesFrom(form);
    const { grounded, ms, model } = await proposeProduct(images, settings, {
      categories: catalogue.catalogue!.categories,
      tags: catalogue.catalogue!.tags,
    });
    return {
      proposal: grounded.proposal,
      categoryId: grounded.category?.id ?? null,
      tagIds: grounded.tags.map((t) => t.id),
      invented: grounded.invented,
      ms,
      model,
    };
  } catch (error) {
    return {
      error: error instanceof ProductError ? error.message : "Prijedlog nije uspio.",
    };
  }
}

const PublishForm = z.object({
  title: z.string().trim().min(1, "Naslov ne smije biti prazan."),
  shortDescription: z.string().trim(),
  description: z.string().trim(),
  material: z.string().trim(),
  dimensions: z.string().trim(),
  personalisable: z.coerce.boolean(),
  // Never null and never zero: the owner types this, and a listing priced at
  // nothing is the one mistake a draft would not make obvious.
  priceKm: z.coerce.number().positive("Unesite cijenu veću od nule.").max(1_000_000),
  categoryId: z.coerce.number().int().nonnegative(),
  status: z.enum(["draft", "publish"]),
});

export type PublishState = {
  ok?: string;
  productId?: number;
  permalink?: string;
  status?: string;
  error?: string;
};

/**
 * Put the listing in the shop.
 *
 * Images go up first. If one fails the product is not created at all, because
 * a listing with no photograph is worse than no listing: it is already in the
 * catalogue and has to be found and fixed rather than simply retried.
 */
export async function publishListing(form: FormData): Promise<PublishState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const parsed = PublishForm.safeParse({
    title: form.get("title") ?? "",
    shortDescription: form.get("shortDescription") ?? "",
    description: form.get("description") ?? "",
    material: form.get("material") ?? "",
    dimensions: form.get("dimensions") ?? "",
    personalisable: form.get("personalisable") === "on",
    priceKm: form.get("priceKm") ?? 0,
    categoryId: form.get("categoryId") ?? 0,
    status: form.get("status") ?? "draft",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Neispravni podaci." };
  }

  const tagIds = String(form.get("tagIds") ?? "")
    .split(",")
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

  const settings = await readSettings();

  let images: { bytes: ArrayBuffer; type: string; name: string }[];
  try {
    images = await imagesFrom(form);
  } catch (error) {
    return { error: error instanceof ProductError ? error.message : "Slike nisu ispravne." };
  }

  const mediaIds: number[] = [];
  try {
    for (const [i, image] of images.entries()) {
      // Named after the listing rather than the phone's camera roll, so the
      // shop's media library stays readable.
      const suffix = images.length > 1 ? `-${i + 1}` : "";
      const media = await uploadMedia(settings, {
        ...image,
        name: `${parsed.data.title}${suffix}.${extensionFor(image.type)}`,
      });
      mediaIds.push(media.id);
    }
  } catch (error) {
    return {
      error:
        error instanceof WpError
          ? `Slanje slike nije uspjelo: ${error.message}`
          : "Slanje slike nije uspjelo.",
    };
  }

  const proposal = ProductProposal.parse({
    title: parsed.data.title,
    shortDescription: parsed.data.shortDescription,
    description: parsed.data.description,
    material: parsed.data.material || null,
    dimensions: parsed.data.dimensions || null,
    personalisable: parsed.data.personalisable,
  });

  let created;
  try {
    created = await createProduct(settings, {
      name: parsed.data.title,
      status: parsed.data.status,
      regularPrice: parsed.data.priceKm,
      description: descriptionHtml(proposal),
      shortDescription: proposal.shortDescription,
      categoryIds: parsed.data.categoryId > 0 ? [parsed.data.categoryId] : [],
      tagIds,
      imageIds: mediaIds,
      attributes: attributesFor(proposal),
    });
  } catch (error) {
    return {
      error:
        error instanceof WooError
          ? `Artikl nije stvoren: ${error.message} Slike su već u medijskoj biblioteci.`
          : "Artikl nije stvoren.",
    };
  }

  await addPublished({
    productId: created.id,
    title: parsed.data.title,
    status: created.status,
    permalink: created.permalink,
    priceKm: parsed.data.priceKm,
    images: mediaIds.length,
    publishedAt: new Date().toISOString(),
    fromOrderId: String(form.get("fromOrderId") ?? ""),
  });

  revalidatePath("/artikli");
  return {
    ok:
      created.status === "draft"
        ? "Artikl je spremljen kao skica. Vidljiv je samo u WordPressu."
        : "Artikl je objavljen u trgovini.",
    productId: created.id,
    permalink: created.permalink,
    status: created.status,
  };
}

function extensionFor(type: string): string {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "image/gif") return "gif";
  return "jpg";
}

export async function recentlyPublished() {
  if (!(await auth())?.user) return [];
  return (await readPublished()).slice(0, 12);
}
