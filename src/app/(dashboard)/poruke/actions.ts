"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { extractNote, ExtractError } from "@/lib/extract";
import {
  conversationMessages, IgError, listConversations, threadText,
  type IgAttachment,
} from "@/lib/instagram";
import { readAccounts } from "@/lib/instagramAccounts";
import {
  linkedConversationIds, locationForAccount, putIgLink, readIgLinks,
} from "@/lib/igLinks";
import { createOrder, PbError } from "@/lib/pocketbase";
import { readSettings } from "@/lib/settings";
import { totalFor } from "@/lib/proposals";

export interface ThreadView {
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
 * Every thread's messages, in one parallel pass.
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
        return [thread.conversationId, toMessageViews(messages, account.userId)] as const;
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

/**
 * Turn a thread into an order.
 *
 * The transcript becomes the description, because the phone app shows that
 * field and nothing else, and the extractor fills the structured columns from
 * the same text. Unlike the shop import, `extracted_at` is set: everything
 * beyond the transcript here was read by a model and should be reviewable as
 * such.
 */
export async function orderFromThread(
  conversationId: string,
  accountUsername: string,
): Promise<CreateState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const account = (await readAccounts()).find((a) => a.username === accountUsername);
  if (!account) return { error: "Račun nije povezan." };

  if ((await linkedConversationIds()).has(conversationId)) {
    return { error: "Iz ovog razgovora je nalog već napravljen." };
  }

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

  const body = new FormData();
  body.append("description", note);
  body.append("status", "order");
  body.append("location", locationForAccount(account.username));
  body.append("trackingNumber", "");
  body.append("createdBy", session.user.id);

  // The extractor is allowed to fail without taking the order with it: a
  // thread saved as prose is still better than a thread retyped by hand.
  let client = who ? `@${who}` : "Instagram";
  try {
    const result = await extractNote("", note, settings);
    const e = result.extraction;
    if (e.customer.name) client = e.customer.name;
    body.append("customer_name", e.customer.name ?? "");
    body.append("customer_phone", e.customer.phone ?? "");
    body.append(
      "customer_address",
      [e.customer.street, [e.customer.postcode, e.customer.city].filter(Boolean).join(" ")]
        .filter(Boolean)
        .join("\n"),
    );
    body.append("items", JSON.stringify(e.items));
    const total = totalFor(e);
    if (total !== null) body.append("price", String(total));
    body.append("extracted_at", result.extractedAt);
  } catch (error) {
    if (error instanceof ExtractError) {
      // Left unextracted rather than half-filled; the order still gets made.
    }
  }

  body.append("client", client);

  try {
    const saved = await createOrder(body, session.user.pbToken);
    await putIgLink({
      conversationId,
      orderId: saved.id,
      username: who,
      importedAt: new Date().toISOString(),
    });
    revalidatePath("/poruke");
    revalidatePath("/nalozi");
    return { orderId: saved.id };
  } catch (error) {
    return {
      error: error instanceof PbError ? error.message : "Nalog nije spremljen.",
    };
  }
}
