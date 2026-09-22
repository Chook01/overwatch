"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/auth";
import { extractNote, ExtractError, type Extraction } from "@/lib/extract";
import { readSettings } from "@/lib/settings";
import { updateWooOrder, WooError } from "@/lib/woocommerce";
import { linkForOrder } from "@/lib/wooLinks";
import { createOrder, deleteOrder, updateOrder } from "@/lib/pocketbase";
import { PbError } from "@/lib/pocketbase";
import type { TrackingEvent } from "@/lib/types";

const OrderInput = z.object({
  client: z.string().trim().min(1, "Ime klijenta je obavezno."),
  description: z.string().trim(),
  status: z.enum(["order", "done", "delivery", "payment"]),
  location: z.enum([
    "shop",
    "graver_elite",
    "daske_za_rezanje",
    "olx",
    "messenger",
    "whatsapp",
    "personal",
    "unknown",
  ]),
  trackingNumber: z.string().trim(),
  // Accepted from the order screen so a wrong price can be corrected where it
  // is noticed. Line items stay in the review screen, which is built for them.
  price: z.union([z.literal(""), z.coerce.number().min(0).max(1_000_000)]),
  customerName: z.string().trim(),
  customerPhone: z.string().trim(),
  customerAddress: z.string().trim(),
  /** JSON, because the column is; validated below rather than trusted. */
  items: z.string(),
});

export type ActionState = {
  error?: string;
  /** Set on a successful save; a token so two saves in a row both report. */
  savedAt?: number;
  /** What, if anything, was sent on to the shop. */
  shopNote?: string;
};

/**
 * PocketBase takes the record and the uploaded files in one multipart body,
 * and appends to a file field when the key carries a `+`. The photographs are
 * forwarded untouched; everything else is validated first.
 */
function toPocketBase(form: FormData): FormData {
  const parsed = OrderInput.parse({
    client: form.get("client") ?? "",
    description: form.get("description") ?? "",
    status: form.get("status") ?? "order",
    location: form.get("location") ?? "unknown",
    trackingNumber: form.get("trackingNumber") ?? "",
    price: form.get("price") ?? "",
    customerName: form.get("customerName") ?? "",
    customerPhone: form.get("customerPhone") ?? "",
    customerAddress: form.get("customerAddress") ?? "",
    items: form.get("items") ?? "[]",
  });

  const body = new FormData();
  body.append("client", parsed.client);
  body.append("description", parsed.description);
  body.append("status", parsed.status);
  body.append("location", parsed.location);
  body.append("trackingNumber", parsed.trackingNumber);
  // PocketBase field names, which are snake_case and do not match the form's.
  //
  // An empty price is omitted rather than sent as "": a PATCH only touches the
  // fields it carries, so leaving it out keeps whatever is there. Sending ""
  // to a number field risks the service rejecting the whole update, which
  // would break saving every order that has no price — most of them.
  if (parsed.price !== "") body.append("price", String(parsed.price));
  body.append("customer_name", parsed.customerName);
  body.append("customer_phone", parsed.customerPhone);
  body.append("customer_address", parsed.customerAddress);
  body.append("items", normaliseItems(parsed.items));

  for (const file of form.getAll("photos")) {
    if (file instanceof File && file.size > 0) body.append("images+", file);
  }
  return body;
}

export async function saveOrder(
  id: string | null,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  let body: FormData;
  try {
    body = toPocketBase(form);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { error: error.issues[0]?.message ?? "Neispravni podaci." };
    }
    throw error;
  }

  // Only a new record records its author; editing must not reassign an order
  // to whoever happened to open it.
  if (!id) body.append("createdBy", session.user.id);

  let savedId: string;
  try {
    const saved = id
      ? await updateOrder(id, body, session.user.pbToken)
      : await createOrder(body, session.user.pbToken);
    savedId = saved.id;
  } catch (error) {
    if (error instanceof PbError) {
      return {
        error:
          error.status === 400
            ? "Spremanje nije uspjelo — provjerite sva polja."
            : error.message,
      };
    }
    throw error;
  }

  // Read back off the body that was actually sent, rather than re-deriving
  // them: toPocketBase owns the validated values and this is what it produced.
  const pushed = await pushToShop(
    savedId,
    String(body.get("trackingNumber") ?? ""),
    String(body.get("status") ?? ""),
  );

  revalidatePath("/nalozi");
  revalidatePath(`/nalozi/${savedId}`);

  // A new order goes to its own page, which is where the person wants to be.
  // An edit stays put: redirecting would remount the form and throw away the
  // confirmation, and there is nowhere better to go than the page already open.
  if (!id) redirect(`/nalozi/${savedId}`);
  return { savedAt: Date.now(), shopNote: pushed ?? undefined };
}

export async function removeOrder(id: string): Promise<void> {
  const session = await auth();
  if (!session?.user) return;

  await deleteOrder(id, session.user.pbToken);
  revalidatePath("/nalozi");
  redirect("/nalozi");
}

/**
 * The parcel service the mobile tracker already talks to. Called from the
 * server so the browser never reaches a third-party host directly.
 */
export async function trackParcel(
  trackingNumber: string,
): Promise<{ events?: TrackingEvent[]; error?: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  if (!trackingNumber.trim()) return { error: "Unesite broj pošiljke." };

  const url =
    process.env.TRACKING_URL ?? "https://order-tracker.graver-elite.com/track";

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: trackingNumber.trim() }),
      cache: "no-store",
    });
    if (!res.ok) return { error: `Servis za praćenje vratio je ${res.status}.` };

    const data = await res.json();
    if (!Array.isArray(data)) return { error: "Nema podataka za ovaj broj." };
    return { events: data as TrackingEvent[] };
  } catch {
    return { error: "Servis za praćenje nije dostupan." };
  }
}

/**
 * Read a pasted message while the order is being written, rather than months
 * later over the archive.
 *
 * Nothing is stored and nothing is queued: the reading goes straight into the
 * form for the person to correct before saving, which is the same review step
 * the batch flow has, just brought forward to where the work happens.
 */
export async function extractDraft(
  note: string,
): Promise<{ extraction?: Extraction; discrepancies?: number; error?: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  if (!note.trim()) return { error: "Nema teksta za čitanje." };

  const settings = await readSettings();
  if (!settings.apiKey || !settings.model) {
    return { error: "Nije postavljen API ključ ili model. Otvorite Postavke." };
  }

  try {
    const result = await extractNote("draft", note, settings);
    return {
      extraction: result.extraction,
      discrepancies: result.discrepancies.length,
    };
  } catch (error) {
    return {
      error: error instanceof ExtractError ? error.message : "Čitanje nije uspjelo.",
    };
  }
}

/**
 * The item list arrives as a JSON string from a hidden field. Re-read here so
 * a malformed or hand-edited value cannot reach the column, and so an order
 * saved without ever being read still writes a valid empty list.
 */
function normaliseItems(raw: string): string {
  const Item = z.object({
    product: z.string().trim().min(1),
    size: z.string().trim().nullable().catch(null),
    quantity: z.number().int().min(1).max(10_000).catch(1),
    unitPriceKm: z.number().min(0).max(1_000_000).nullable().catch(null),
  });
  try {
    const parsed = z.array(Item).max(50).safeParse(JSON.parse(raw));
    return JSON.stringify(parsed.success ? parsed.data : []);
  } catch {
    return "[]";
  }
}

/**
 * Send a tracking number, and optionally a completion, back to the shop.
 *
 * Only for orders that came from the shop, and never fatal: the tracker order
 * is already saved by this point, and a shop that is down must not turn a
 * successful save into a failed one. What happened is reported instead.
 */
async function pushToShop(
  orderId: string,
  trackingNumber: string,
  status: string,
): Promise<string | null> {
  const link = await linkForOrder(orderId);
  if (!link) return null;

  const settings = await readSettings();
  if (!settings.wooUrl || !settings.wooKey || !settings.wooSecret) return null;

  const body: Record<string, unknown> = {};

  if (settings.wooPushTracking && trackingNumber.trim()) {
    // A note on the order rather than a custom field: every Woo install has
    // notes, and plugins disagree about where a tracking number lives.
    body.meta_data = [{ key: "_tracking_number", value: trackingNumber.trim() }];
    body.customer_note = `Broj pošiljke: ${trackingNumber.trim()}`;
  }
  if (settings.wooCompleteOnPaid && status === "payment") {
    body.status = "completed";
  }
  if (Object.keys(body).length === 0) return null;

  try {
    await updateWooOrder(settings, link.wooId, body);
    return `Trgovina #${link.wooNumber} ažurirana.`;
  } catch (error) {
    return `Trgovina #${link.wooNumber} nije ažurirana: ${
      error instanceof WooError ? error.message : "greška"
    }`;
  }
}
