"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { extractNote } from "@/lib/extract";
import {
  conversationMessages, IgError, isPubliclyFetchable, listConversations, MAX_MESSAGE_BYTES,
  sendImageMessage, sendTextMessage, threadText,
  type IgAttachment,
} from "@/lib/instagram";
import { readAccounts, type IgAccount } from "@/lib/instagramAccounts";
import {
  linkedConversationIds, locationForAccount, putIgLink, readIgLinks,
} from "@/lib/igLinks";
import { createOrder, PbError } from "@/lib/pocketbase";
import type { OrderLocation } from "@/lib/types";
import { readSettings } from "@/lib/settings";
import { renewDueTokens } from "@/lib/tokenRenewal";
import { checkImage } from "@/lib/media";
import { saveMedia } from "@/lib/mediaStore";
import { publicOrigin } from "@/lib/publicOrigin";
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
  /** The other person's Instagram-scoped id: where a reply is addressed. */
  recipientId: string;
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
  /** Shown before Instagram has confirmed it; only ever set in the browser. */
  pending?: boolean;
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

/**
 * The thread list for every connected account, newest first.
 *
 * Accounts run in parallel: each list call is about three seconds of Instagram
 * latency, and doing them one after another doubled the wait for no reason.
 */
async function collectThreads(
  accounts: IgAccount[],
  settings: Awaited<ReturnType<typeof readSettings>>,
): Promise<{ threads: ThreadView[]; error?: string }> {
  const linked = await readIgLinks();

  const perAccount = await Promise.all(
    accounts.map(async (account) => {
      try {
        const conversations = await listConversations(
          account.token,
          account.userId,
          settings,
        );
        return { account, conversations };
      } catch (error) {
        return {
          account,
          conversations: null,
          message:
            error instanceof IgError
              ? `@${account.username}: ${error.message}`
              : `@${account.username}: dohvat nije uspio.`,
        };
      }
    }),
  );

  const failed = perAccount.find((r) => r.conversations === null);
  if (failed && perAccount.every((r) => r.conversations === null)) {
    return { threads: [], error: failed.message };
  }

  const threads: ThreadView[] = [];
  for (const { account, conversations } of perAccount) {
    for (const conversation of conversations ?? []) {
      const link = linked[conversation.id];
      const last = conversation.lastMessage;
      threads.push({
        key: `${account.username}:${conversation.id}`,
        conversationId: conversation.id,
        account: account.username,
        who: conversation.others.map((p) => p.username).filter(Boolean).join(", ")
          || "Nepoznat korisnik",
        recipientId: conversation.others[0]?.id ?? "",
        updatedTime: conversation.updatedTime,
        preview: last ? last.text.trim() || "Slika ili privitak" : "",
        previewFromUs: last ? last.fromId === account.userId : false,
        linked: Boolean(link),
        orderId: link?.orderId,
      });
    }
  }

  threads.sort((a, b) => b.updatedTime.localeCompare(a.updatedTime));
  return { threads };
}

export async function listThreads(): Promise<ThreadsState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const accounts = await readAccounts();
  if (accounts.length === 0) return { needsAccount: true };

  // A second chance at renewal besides the daily check, not waited for: the
  // inbox uses the token it has, and a renewed one is picked up next load.
  void renewDueTokens().catch(() => {});

  const { threads, error } = await collectThreads(accounts, settings);
  if (error) return { error };

  const checkedAt = new Date().toISOString();
  if (threads.length === 0) return { noAccess: true, threads: [], checkedAt };

  // Only the top of the list is read here. Reading all sixty threads took ten
  // seconds against the real accounts — Instagram latency, which no build
  // changes — and nobody reads sixty conversations before the page appears.
  // The rest are fetched in the background once the inbox is on screen.
  const messages = await readAllMessages(threads.slice(0, PRELOAD), accounts, settings);
  return { threads, messages, checkedAt };
}

/** How many conversations are read before the page is handed over. */
const PRELOAD = 8;

/**
 * Messages for named threads, for filling in behind the first screenful.
 *
 * Takes the threads rather than looking them up: the conversation lists were
 * just fetched to draw the inbox, and asking for them again to answer a
 * question the caller can already answer would undo what this exists to save.
 */
export async function loadMessages(
  wanted: { key: string; conversationId: string; account: string }[],
): Promise<{ messages?: Record<string, MessageView[]>; error?: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  if (wanted.length === 0) return { messages: {} };

  const settings = await readSettings();
  const accounts = await readAccounts();
  const byUsername = new Map(accounts.map((a) => [a.username, a]));

  const loaded = await Promise.all(
    wanted.slice(0, 60).map(async (thread) => {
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
        // Left out rather than failing the batch; opening it asks again.
        return null;
      }
    }),
  );

  return { messages: Object.fromEntries(loaded.filter((e) => e !== null)) };
}

/**
 * A cheap check for what changed, for the background poll.
 *
 * Only the conversation lists are fetched — two calls, not sixty — and
 * messages are read solely for threads whose `updated_time` moved or that were
 * not there before. Most minutes nothing has changed and the poll costs one
 * call per account, which is what makes running it every minute reasonable
 * rather than a way to exhaust the rate limit by tea time.
 */
export async function pollThreads(
  known: Record<string, string>,
): Promise<ThreadsState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const accounts = await readAccounts();
  if (accounts.length === 0) return { needsAccount: true };

  const { threads, error } = await collectThreads(accounts, settings);
  if (error) return { error };

  const checkedAt = new Date().toISOString();
  if (threads.length === 0) return { noAccess: true, threads: [], checkedAt };

  const stale = threads.filter((t) => known[t.key] !== t.updatedTime);
  const messages = stale.length
    ? await readAllMessages(stale, accounts, settings)
    : {};

  // Only the threads that moved carry messages; the caller merges them over
  // what it already holds rather than replacing the lot.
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

export type ReplyState = { messageId?: string; sentAt?: string; error?: string };

/**
 * Send a reply into a thread.
 *
 * Returns as soon as Instagram accepts it. Reading the thread back for the
 * stored copy took another 2–3 seconds on every send, and the reply box sat
 * waiting for it; the screen now shows the message at once and reads the
 * thread back in the background.
 */
export async function sendReply(input: {
  conversationId: string;
  account: string;
  recipientId: string;
  text: string;
}): Promise<ReplyState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const text = input.text.trim();
  if (!text) return { error: "Poruka je prazna." };
  if (new TextEncoder().encode(text).length > MAX_MESSAGE_BYTES) {
    return { error: `Poruka je preduga za Instagram (najviše ${MAX_MESSAGE_BYTES} bajtova).` };
  }
  if (!input.recipientId) return { error: "Ne zna se kome poslati — osvježite popis razgovora." };

  const settings = await readSettings();
  const account = (await readAccounts()).find((a) => a.username === input.account);
  if (!account) return { error: "Račun nije povezan." };

  try {
    const sent = await sendTextMessage(account.token, account.userId, input.recipientId, text, settings);
    return { messageId: sent.messageId, sentAt: new Date().toISOString() };
  } catch (error) {
    return { error: error instanceof IgError ? error.message : "Poruka nije poslana." };
  }
}

/**
 * Send one photo into a thread: a saved quick photo, or a file picked on the
 * computer.
 *
 * Instagram fetches the picture from an address rather than taking the
 * bytes, so the photo is stored and served by GEMA first. That only works
 * where Meta can reach this deployment — checked before anything is stored,
 * so a laptop gets a sentence instead of Meta's "could not fetch".
 */
export async function sendPhoto(form: FormData): Promise<ReplyState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };

  const conversationId = String(form.get("conversationId") ?? "");
  const accountName = String(form.get("account") ?? "");
  const recipientId = String(form.get("recipientId") ?? "");
  if (!conversationId || !recipientId) return { error: "Ne zna se kome poslati — osvježite popis razgovora." };

  const origin = await publicOrigin();
  if (!origin || !isPubliclyFetchable(`${origin}/`)) {
    return {
      error: "Slike se mogu slati samo s objavljene GEMA-e: Instagram sliku dohvaća sam, a ova adresa mu nije dostupna.",
    };
  }

  const settings = await readSettings();
  const account = (await readAccounts()).find((a) => a.username === accountName);
  if (!account) return { error: "Račun nije povezan." };

  let mediaId: string;
  const quickId = String(form.get("quickPhotoId") ?? "");
  if (quickId) {
    const quick = settings.quickPhotos.find((p) => p.id === quickId);
    if (!quick) return { error: "Ta brza slika više ne postoji." };
    mediaId = quick.mediaId;
  } else {
    const file = form.get("photo");
    if (!(file instanceof File)) return { error: "Nije odabrana slika." };
    const problem = checkImage(file.type, file.size);
    if (problem) return { error: problem };
    mediaId = await saveMedia(new Uint8Array(await file.arrayBuffer()), file.type, "sent");
  }

  try {
    const sent = await sendImageMessage(
      account.token, account.userId, recipientId, `${origin}/api/media/${mediaId}`, settings,
    );
    return { messageId: sent.messageId, sentAt: new Date().toISOString() };
  } catch (error) {
    return { error: error instanceof IgError ? error.message : "Slika nije poslana." };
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
