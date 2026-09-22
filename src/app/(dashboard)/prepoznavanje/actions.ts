"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { extractNote, ExtractError, Extraction } from "@/lib/extract";
import { listAllOrders, updateOrder, PbError } from "@/lib/pocketbase";
import { readSettings } from "@/lib/settings";
import {
  addressLines, readProposals, putProposals, totalFor, updateProposal,
  type Proposal,
} from "@/lib/proposals";

export type RunState = {
  ran?: number;
  failed?: number;
  skipped?: number;
  ms?: number;
  error?: string;
  firstError?: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Extract the next batch of notes that have not been read yet.
 *
 * Deliberately sequential with a pause between calls: the gateway rate-limits
 * a tight loop, and a run that fails halfway should have cost a known number
 * of calls rather than a thousand in flight.
 */
export async function runBatch(): Promise<RunState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  if (!settings.apiKey) return { error: "Nije postavljen API ključ. Otvorite Postavke." };
  if (!settings.model) return { error: "Nije odabran model. Otvorite Postavke." };

  let orders;
  try {
    orders = await listAllOrders(session.user.pbToken);
  } catch (error) {
    return { error: error instanceof PbError ? error.message : "PocketBase nije dostupan." };
  }

  const seen = await readProposals();
  const queue = orders
    .filter((o) => o.description.trim().length > 0 && !seen[o.id])
    .slice(0, settings.batchSize);

  if (queue.length === 0) {
    return { ran: 0, skipped: orders.length, ms: 0 };
  }

  const started = Date.now();
  const done: Proposal[] = [];
  let failed = 0;
  let firstError: string | undefined;

  for (const order of queue) {
    try {
      const result = await extractNote(order.id, order.description, settings);

      // The note often does not name the customer because the order already
      // does. Falling back costs nothing and saves retyping a name that is
      // sitting one field away.
      const named = result.extraction.customer.name !== null;
      const fallback = !named && order.client.trim().length > 0;
      const extraction = fallback
        ? {
            ...result.extraction,
            customer: { ...result.extraction.customer, name: order.client.trim() },
          }
        : result.extraction;

      done.push({
        orderId: order.id,
        note: order.description,
        nameFromOrder: fallback,
        extraction,
        discrepancies: result.discrepancies,
        model: result.model,
        ms: result.ms,
        extractedAt: result.extractedAt,
        status: "pending",
      });
    } catch (error) {
      failed++;
      const message = error instanceof ExtractError ? error.message : String(error);
      firstError ??= message;
      // A bad key or a wrong model id fails every call; stop rather than
      // hammer the service twenty times over to learn the same thing.
      if (error instanceof ExtractError && (error.status === 401 || error.status === 404)) break;
    }
    if (settings.requestDelayMs) await sleep(settings.requestDelayMs);
  }

  if (done.length) await putProposals(done);
  revalidatePath("/prepoznavanje");

  return { ran: done.length, failed, ms: Date.now() - started, firstError };
}

export type DecideState = { ok?: string; error?: string };

/**
 * Accept a proposal: write it onto the order in PocketBase.
 *
 * Takes the values as edited on screen, not as proposed. The source check is
 * deliberately not re-run over them — it exists to catch a model inventing a
 * phone number, and a person typing one they know is the whole point of the
 * review step.
 *
 * The note itself is left untouched. It is the original record of what the
 * customer asked for, and these fields are a reading of it — overwriting the
 * source with a summary would lose anything the reading missed.
 */
export async function acceptProposal(
  orderId: string,
  edited: unknown,
): Promise<DecideState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const store = await readProposals();
  const proposal = store[orderId];
  if (!proposal) return { error: "Prijedlog ne postoji." };

  // Re-validated because it arrives from the browser, not because the person
  // is not trusted: a number field can still hand back an empty string.
  const parsed = Extraction.safeParse(edited);
  if (!parsed.success) {
    return { error: `Neispravna vrijednost: ${parsed.error.issues[0]?.path.join(".")}` };
  }
  const extraction = parsed.data;

  const body = new FormData();
  const total = totalFor(extraction);
  if (total !== null) body.append("price", String(total));
  body.append("customer_name", extraction.customer.name ?? "");
  body.append("customer_phone", extraction.customer.phone ?? "");
  body.append("customer_address", addressLines(extraction));
  body.append("items", JSON.stringify(extraction.items));
  body.append("extracted_at", proposal.extractedAt);

  try {
    await updateOrder(orderId, body, session.user.pbToken);
  } catch (error) {
    const message =
      error instanceof PbError
        ? `PocketBase je odbio zapis: ${error.message}. Jesu li polja dodana u kolekciju?`
        : "Zapis nije uspio.";
    await updateProposal(orderId, { error: message });
    return { error: message };
  }

  await updateProposal(orderId, {
    status: "accepted",
    decidedAt: new Date().toISOString(),
    // Stored as accepted so the queue shows what was actually written, not
    // what was first suggested.
    extraction,
    error: undefined,
  });
  revalidatePath("/prepoznavanje");
  revalidatePath(`/nalozi/${orderId}`);
  return { ok: "Prihvaćeno." };
}

export async function rejectProposal(orderId: string): Promise<DecideState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  await updateProposal(orderId, {
    status: "rejected",
    decidedAt: new Date().toISOString(),
  });
  revalidatePath("/prepoznavanje");
  return { ok: "Odbačeno." };
}

/**
 * Read a set of notes again, replacing whatever was proposed for them before.
 *
 * Used after a change to the prompt or the checker: the orders already
 * accepted under the old rules are the ones most likely to be wrong, and they
 * are not otherwise reachable, since a run only picks up notes never read.
 */
export async function rereadOrders(orderIds: string[]): Promise<RunState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  if (orderIds.length === 0) return { ran: 0, ms: 0 };

  const settings = await readSettings();
  if (!settings.apiKey || !settings.model) {
    return { error: "Nije postavljen API ključ ili model. Otvorite Postavke." };
  }

  let orders;
  try {
    orders = await listAllOrders(session.user.pbToken);
  } catch (error) {
    return { error: error instanceof PbError ? error.message : "PocketBase nije dostupan." };
  }

  const wanted = new Set(orderIds);
  const queue = orders.filter((o) => wanted.has(o.id) && o.description.trim().length > 0);

  const started = Date.now();
  const done: Proposal[] = [];
  let failed = 0;
  let firstError: string | undefined;

  for (const order of queue) {
    try {
      const result = await extractNote(order.id, order.description, settings);
      const named = result.extraction.customer.name !== null;
      const fallback = !named && order.client.trim().length > 0;

      done.push({
        orderId: order.id,
        note: order.description,
        nameFromOrder: fallback,
        extraction: fallback
          ? {
              ...result.extraction,
              customer: { ...result.extraction.customer, name: order.client.trim() },
            }
          : result.extraction,
        discrepancies: result.discrepancies,
        model: result.model,
        ms: result.ms,
        extractedAt: result.extractedAt,
        // Back to pending: the point is that a person looks at it again.
        status: "pending",
      });
    } catch (error) {
      failed++;
      const message = error instanceof ExtractError ? error.message : String(error);
      firstError ??= message;
      if (error instanceof ExtractError && (error.status === 401 || error.status === 404)) break;
    }
    if (settings.requestDelayMs) await sleep(settings.requestDelayMs);
  }

  if (done.length) await putProposals(done);
  revalidatePath("/prepoznavanje");
  return { ran: done.length, failed, ms: Date.now() - started, firstError };
}
