"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/auth";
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
});

export type ActionState = { error?: string };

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
  });

  const body = new FormData();
  for (const [key, value] of Object.entries(parsed)) body.append(key, value);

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

  revalidatePath("/nalozi");
  revalidatePath(`/nalozi/${savedId}`);
  redirect(`/nalozi/${savedId}`);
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
