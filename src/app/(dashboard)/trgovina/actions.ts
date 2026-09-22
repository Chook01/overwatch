"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { createOrder, PbError } from "@/lib/pocketbase";
import { readSettings } from "@/lib/settings";
import {
  listWooOrders, wooAddress, wooClientName, wooDescription, wooItems,
  WooError, type WooOrder,
} from "@/lib/woocommerce";
import { linkedWooIds, putLink } from "@/lib/wooLinks";

export interface PendingWooOrder {
  wooId: number;
  number: string;
  status: string;
  createdAt: string;
  client: string;
  address: string;
  phone: string;
  total: string;
  currency: string;
  items: { product: string; quantity: number; unitPriceKm: number | null }[];
  note: string;
}

export type WooListState = {
  pending?: PendingWooOrder[];
  error?: string;
};

/** Shop orders in a working status that have not been brought across yet. */
export async function listPending(): Promise<WooListState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  if (!settings.wooUrl || !settings.wooKey || !settings.wooSecret) {
    return { error: "Trgovina nije postavljena. Otvorite Postavke." };
  }

  let orders: WooOrder[];
  try {
    orders = await listWooOrders(settings, 50);
  } catch (error) {
    return { error: error instanceof WooError ? error.message : "Dohvat nije uspio." };
  }

  const seen = await linkedWooIds();
  return {
    pending: orders
      .filter((o) => !seen.has(o.id))
      .map((o) => ({
        wooId: o.id,
        number: o.number,
        status: o.status,
        createdAt: o.date_created,
        client: wooClientName(o),
        address: wooAddress(o),
        phone: o.billing.phone.trim(),
        total: o.total,
        currency: o.currency,
        items: wooItems(o).map(({ product, quantity, unitPriceKm }) => ({
          product, quantity, unitPriceKm,
        })),
        note: o.customer_note.trim(),
      })),
  };
}

export type ImportState = { created?: number; failed?: number; error?: string };

/**
 * Create tracker orders from shop orders.
 *
 * Everything the shop already knows is written into the structured fields, so
 * none of it has to be read back out of prose later. The description is still
 * filled, because the phone app shows that field and nothing else.
 */
export async function importWooOrders(wooIds: number[]): Promise<ImportState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  if (wooIds.length === 0) return { created: 0 };

  const settings = await readSettings();
  let orders: WooOrder[];
  try {
    orders = await listWooOrders(settings, 100);
  } catch (error) {
    return { error: error instanceof WooError ? error.message : "Dohvat nije uspio." };
  }

  const wanted = new Set(wooIds);
  const seen = await linkedWooIds();
  const queue = orders.filter((o) => wanted.has(o.id) && !seen.has(o.id));

  let created = 0;
  let failed = 0;

  for (const wooOrder of queue) {
    const body = new FormData();
    body.append("client", wooClientName(wooOrder));
    body.append("description", wooDescription(wooOrder));
    body.append("status", "order");
    body.append("location", "shop");
    body.append("trackingNumber", "");
    body.append("createdBy", session.user.id);
    body.append("customer_name", wooClientName(wooOrder));
    body.append("customer_phone", wooOrder.billing.phone.trim());
    body.append("customer_address", wooAddress(wooOrder));
    body.append("items", JSON.stringify(wooItems(wooOrder)));

    const total = Number(wooOrder.total);
    if (Number.isFinite(total) && total > 0) body.append("price", String(total));

    // The shop is the author of these fields, not the reading of a note, so
    // extracted_at is deliberately left empty — nothing here was guessed.

    try {
      const saved = await createOrder(body, session.user.pbToken);
      await putLink({
        wooId: wooOrder.id,
        wooNumber: wooOrder.number,
        orderId: saved.id,
        importedAt: new Date().toISOString(),
      });
      created++;
    } catch (error) {
      failed++;
      if (error instanceof PbError && error.status === 401) break;
    }
  }

  revalidatePath("/trgovina");
  revalidatePath("/nalozi");
  return { created, failed };
}
