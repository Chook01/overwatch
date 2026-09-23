"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { extractNote } from "@/lib/extract";
import {
  conversationMessages, IgError, listConversations, threadText,
  type IgAttachment,
} from "@/lib/instagram";
import { readAccounts } from "@/lib/instagramAccounts";
import {
  linkedConversationIds, locationForAccount, putIgLink, readIgLinks,
} from "@/lib/igLinks";
import { createOrder, PbError } from "@/lib/pocketbase";
import type { OrderLocation } from "@/lib/types";
import { readSettings } from "@/lib/settings";
import { totalFor } from "@/lib/proposals";

export interface ThreadView {
  /**
   * Account and conversation together, because the conversation id alone is
   * not unique across the inbox: the two shop accounts message each other, so
   * that thread comes back under both with the same id. Keyed on the id alone,
   * React saw two children with one key and the message cache had the two
   * sides overwriting each other.
   */
  key: string;
  conversationId: string;
  /** Which connected account the thread belongs to. */
  account: string;
  who: string;
  updatedTime: string;
  /** The last line of the thread, for the list. */
  preview: string;
  /** Whether that last line was ours, so the list can mark it. */
  previewFromUs: boolean;
  /** Already turned into an order. */
  linked: boolean;
  orderId?: string;
}

export interface MessageView {
  id: string;
  createdTime: string;
  text: string;
  fromUs: boolean;
  attachments: IgAttachment[];
  /** A kind Meta will not hand over: a voice note, a sticker, a reaction. */
  unsupported: boolean;
}

export type ThreadsState = {
  threads?: ThreadView[];
  /**
   * Every thread's messages, keyed by conversation.
   *
   * Fetched with the list rather than on each click. Measured against the real
   * account: one thread takes 2.1s and all twelve in parallel take 2.9s,
   * because the cost is per-request latency that overlaps. Reading them all
   * adds under a second to one page load and removes a two-second wait from
   * every switch after it.
   */
  messages?: Record<string, MessageView[]>;
  /** No accounts connected yet. */
  needsAccount?: boolean;
  /**
   * The API answered but every account reported no threads — the documented
   * symptom of "Allow access to messages" being off.
   */
  noAccess?: boolean;
  /** When the check ran, so a repeat that finds nothing still shows it ran. */
  checkedAt?: string;
  error?: string;
};

export async function listThreads(): Promise<ThreadsState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const accounts = await readAccounts();
  if (accounts.length === 0) return { needsAccount: true };

  const linked = await readIgLinks();
  const threads: ThreadView[] = [];

  for (const account of accounts) {
    let conversations;
    try {
      conversations = await listConversations(account.token, account.userId, settings);
    } catch (error) {
      return {
        error:
          error instanceof IgError
            ? `@${account.username}: ${error.message}`
            : "Dohvat razgovora nije uspio.",
      };
    }

    for (const conversation of conversations) {
      const link = linked[conversation.id];
      const last = conversation.lastMessage;
      threads.push({
        key: `${account.username}:${conversation.id}`,
        conversationId: conversation.id,
        account: account.username,
        who: conversation.others.map((p) => p.username).filter(Boolean).join(", ")
          || "Nepoznat korisnik",
        updatedTime: conversation.updatedTime,
        preview: last ? last.text.trim() || "Slika ili privitak" : "",
        previewFromUs: last ? last.fromId === account.userId : false,
        linked: Boolean(link),
        orderId: link?.orderId,
      });
    }
  }

  threads.sort((a, b) => b.updatedTime.localeCompare(a.updatedTime));
  const checkedAt = new Date().toISOString();
  if (threads.length === 0) return { noAccess: true, threads: [], checkedAt };

  const messages = await readAllMessages(threads, accounts, settings);
  return { threads, messages, checkedAt };
}

/**
 * Every thread's messages, in one parallel pass, keyed by the composite key
 * rather than the conversation id.
 *
 * A thread that fails is left out rather than failing the inbox: its row still
 * appears and opening it asks again, which is better than an error page
 * because one conversation would not load.
 */
async function readAllMessages(
  threads: ThreadView[],
  accounts: { username: string; userId: string; token: string }[],
  settings: Awaited<ReturnType<typeof readSettings>>,
): Promise<Record<string, MessageView[]>> {
  const byUsername = new Map(accounts.map((a) => [a.username, a]));

  const loaded = await Promise.all(
    threads.map(async (thread) => {
      const account = byUsername.get(thread.account);
      if (!account) return null;
      try {
        const messages = await conversationMessages(
          thread.conversationId,
          account.token,
          settings,
        );
        return [thread.key, toMessageViews(messages, account.userId)] as const;
      } catch {
        return null;
      }
    }),
  );

  return Object.fromEntries(loaded.filter((entry) => entry !== null));
}

function toMessageViews(
  messages: Awaited<ReturnType<typeof conversationMessages>>,
  selfId: string,
): MessageView[] {
  return messages.map((m) => ({
    id: m.id,
    createdTime: m.createdTime,
    text: m.text,
    fromUs: m.fromId === selfId,
    attachments: m.attachments,
    unsupported: m.unsupported,
  }));
}

export type ThreadState = {
  messages?: MessageView[];
  who?: string;
  error?: string;
};

/** One thread's messages, for reading in the pane beside the list. */
export async function readThread(
  conversationId: string,
  accountUsername: string,
): Promise<ThreadState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const account = (await readAccounts()).find((a) => a.username === accountUsername);
  if (!account) return { error: "Račun nije povezan." };

  try {
    const messages = await conversationMessages(conversationId, account.token, settings);
    return { messages: toMessageViews(messages, account.userId) };
  } catch (error) {
    return { error: error instanceof IgError ? error.message : "Razgovor nije dohvaćen." };
  }
}

export type CreateState = { orderId?: string; error?: string };

export interface OrderDraft {
  client: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: { product: string; size: string | null; quantity: number; unitPriceKm: number | null }[];
  priceKm: number | null;
  /** The transcript, which becomes the order's description. */
  note: string;
  location: OrderLocation;
  /** What the model said about its own reading. */
  confidence: "high" | "medium" | "low";
  /** Values the model produced that are not in the transcript, and were dropped. */
  discrepancies: string[];
  /** True when the extractor could not run; the draft is then the bare thread. */
  unread: boolean;
}

export type DraftState = { draft?: OrderDraft; error?: string };

/**
 * Read a thread and propose an order from it. Writes nothing.
 *
 * Split from saving on purpose: the extractor is reading a conversation, not a
 * form, and it is wrong often enough that creating the order straight from its
 * answer means correcting records afterwards instead of a proposal before.
 */
export async function proposeOrder(
  conversationId: string,
  accountUsername: string,
): Promise<DraftState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const account = (await readAccounts()).find((a) => a.username === accountUsername);
  if (!account) return { error: "Račun nije povezan." };

  let note: string;
  let who = "";
  try {
    const messages = await conversationMessages(conversationId, account.token, settings);
    if (messages.length === 0) return { error: "Razgovor je prazan." };
    const conversations = await listConversations(account.token, account.userId, settings, 50);
    who = conversations.find((c) => c.id === conversationId)?.others[0]?.username ?? "";
    note = threadText(messages, account.userId, who);
  } catch (error) {
    return { error: error instanceof IgError ? error.message : "Razgovor nije dohvaćen." };
  }

  const base: OrderDraft = {
    client: who ? `@${who}` : "Instagram",
    customerName: "",
    customerPhone: "",
    customerAddress: "",
    items: [],
    priceKm: null,
    note,
    location: locationForAccount(account.username),
    confidence: "low",
    discrepancies: [],
    unread: false,
  };

  try {
    const result = await extractNote("", note, settings);
    const e = result.extraction;
    return {
      draft: {
        ...base,
        client: e.customer.name || base.client,
        customerName: e.customer.name ?? "",
        customerPhone: e.customer.phone ?? "",
        customerAddress: [
          e.customer.street,
          [e.customer.postcode, e.customer.city].filter(Boolean).join(" "),
        ]
          .filter(Boolean)
          .join("\n"),
        items: e.items,
        priceKm: totalFor(e),
        confidence: e.confidence,
        discrepancies: result.discrepancies.map((d) => `${d.field}: ${d.value}`),
      },
    };
  } catch {
    // The thread still makes an order; it just arrives unread, and the screen
    // says so rather than presenting empty fields as a confident reading.
    return { draft: { ...base, unread: true } };
  }
}

/**
 * Create the order from the draft as it stands on screen.
 *
 * `extracted_at` is set only when the extractor actually ran. A draft the
 * operator typed themselves is not a machine reading and should not appear in
 * the review queue as one.
 */
export async function saveOrder(input: {
  conversationId: string;
  accountUsername: string;
  draft: OrderDraft;
  extracted: boolean;
}): Promise<CreateState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  if ((await linkedConversationIds()).has(input.conversationId)) {
    return { error: "Iz ovog razgovora je nalog već napravljen." };
  }

  const { draft } = input;
  const body = new FormData();
  body.append("client", draft.client.trim() || "Instagram");
  body.append("description", draft.note);
  body.append("status", "order");
  body.append("location", draft.location);
  body.append("trackingNumber", "");
  body.append("createdBy", session.user.id);
  body.append("customer_name", draft.customerName.trim());
  body.append("customer_phone", draft.customerPhone.trim());
  body.append("customer_address", draft.customerAddress.trim());
  body.append("items", JSON.stringify(draft.items.filter((i) => i.product.trim())));
  if (draft.priceKm !== null && Number.isFinite(draft.priceKm)) {
    body.append("price", String(draft.priceKm));
  }
  if (input.extracted) body.append("extracted_at", new Date().toISOString());

  try {
    const saved = await createOrder(body, session.user.pbToken);
    await putIgLink({
      conversationId: input.conversationId,
      orderId: saved.id,
      username: draft.client,
      importedAt: new Date().toISOString(),
    });
    revalidatePath("/poruke");
    revalidatePath("/nalozi");
    return { orderId: saved.id };
  } catch (error) {
    return { error: error instanceof PbError ? error.message : "Nalog nije spremljen." };
  }
}
