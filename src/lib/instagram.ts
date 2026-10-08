import type { Settings } from "./settings";

/**
 * The Instagram API, on the Instagram Login path.
 *
 * `graph.instagram.com`, not `graph.facebook.com`: this app talks to accounts
 * it owns, using tokens generated straight from the App Dashboard, so there is
 * no login flow, no Facebook Page, no App Review. What that path does not
 * carry is insights — hashtags and page metrics need the Facebook Login setup
 * and a linked Page.
 *
 * Tokens are the operational risk here. A long-lived Instagram token lasts 60
 * days and can be refreshed, but only while it is still valid: let one lapse
 * and the only way back is generating a new one by hand in the dashboard. The
 * failure is silent, which is why expiry is stored and shown rather than
 * discovered.
 */

export class IgError extends Error {
  readonly status?: number;
  /** Meta's own numeric code, which says far more than the HTTP status. */
  readonly code?: number;

  constructor(message: string, status?: number, code?: number) {
    super(message);
    this.name = "IgError";
    this.status = status;
    this.code = code;
  }
}

const BASE = "https://graph.instagram.com";

function versionOf(settings: Pick<Settings, "igApiVersion">): string {
  const v = settings.igApiVersion.trim();
  return /^v\d+\.\d+$/.test(v) ? v : "v26.0";
}

async function ig<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store" });
  } catch (error) {
    throw new IgError(
      `Instagram nije dostupan: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new IgError("Odgovor Instagrama nije JSON.", res.status);
  }

  const err = (body as { error?: { message?: string; code?: number } }).error;
  if (err) {
    // Meta's messages are specific and worth showing as they are — a wrong
    // version, an expired token and a missing permission read differently.
    throw new IgError(err.message ?? `Instagram ${res.status}`, res.status, err.code);
  }
  if (!res.ok) throw new IgError(`Instagram ${res.status}`, res.status);

  return body as T;
}

export interface IgIdentity {
  /** The Instagram-scoped user id, which is what conversations hang off. */
  userId: string;
  username: string;
  accountType: string;
}

/** Who a token belongs to. Doubles as the check that a token works at all. */
export async function igIdentity(
  token: string,
  settings: Pick<Settings, "igApiVersion">,
): Promise<IgIdentity> {
  const params = new URLSearchParams({
    fields: "user_id,username,account_type",
    access_token: token,
  });
  const body = await ig<{ user_id?: string; id?: string; username?: string; account_type?: string }>(
    `${BASE}/${versionOf(settings)}/me?${params}`,
  );
  return {
    // `user_id` is the Instagram-scoped id; `id` is the app-scoped one, and
    // only the first works against the messaging endpoints.
    userId: String(body.user_id ?? body.id ?? ""),
    username: String(body.username ?? ""),
    accountType: String(body.account_type ?? ""),
  };
}

export interface TokenLife {
  token: string;
  /** ISO timestamp, or null when Meta did not say. */
  expiresAt: string | null;
}

function expiryFrom(expiresIn: unknown): string | null {
  const seconds = Number(expiresIn);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(Date.now() + seconds * 1000).toISOString();
}

/**
 * Extend a long-lived token by another 60 days.
 *
 * Unversioned by design: Meta documents this endpoint without a version
 * prefix, and adding one has it answer for a different route.
 */
export async function refreshIgToken(token: string): Promise<TokenLife> {
  const params = new URLSearchParams({
    grant_type: "ig_refresh_token",
    access_token: token,
  });
  const body = await ig<{ access_token?: string; expires_in?: number }>(
    `${BASE}/refresh_access_token?${params}`,
  );
  return {
    token: String(body.access_token ?? token),
    expiresAt: expiryFrom(body.expires_in),
  };
}

/**
 * Turn a short-lived token into a long-lived one.
 *
 * Needed only when the dashboard handed over a short-lived token; a long-lived
 * one refuses this exchange, which is how the caller tells them apart.
 */
export async function exchangeIgToken(
  token: string,
  appSecret: string,
): Promise<TokenLife> {
  const params = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: appSecret,
    access_token: token,
  });
  const body = await ig<{ access_token?: string; expires_in?: number }>(
    `${BASE}/access_token?${params}`,
  );
  return {
    token: String(body.access_token ?? token),
    expiresAt: expiryFrom(body.expires_in),
  };
}

/** Days until a token dies; null when its expiry was never learned. */
export function daysLeft(expiresAt: string | null, now = Date.now()): number | null {
  if (!expiresAt) return null;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return null;
  return Math.floor((at - now) / 86_400_000);
}

/** Days of life left at which a token is renewed. */
export const RENEW_WITHIN_DAYS = 20;

/**
 * Whether a token should be refreshed now.
 *
 * Meta refuses to refresh a token younger than 24 hours, so a freshly
 * connected account is left alone, and so is one refreshed in the last day —
 * the daily check and the inbox both ask, and one call a day is plenty.
 *
 * Twenty days of headroom: renewal runs daily inside the server, so a few
 * days would do, but a container that is stopped for a fortnight's holiday
 * must still come back with live tokens.
 */
export function shouldRefresh(
  account: { expiresAt: string | null; connectedAt: string; refreshedAt?: string | null },
  now = Date.now(),
): boolean {
  const age = now - Date.parse(account.connectedAt);
  if (!Number.isFinite(age) || age < 25 * 3_600_000) return false;

  if (account.refreshedAt) {
    const since = now - Date.parse(account.refreshedAt);
    if (Number.isFinite(since) && since < 24 * 3_600_000) return false;
  }

  const left = daysLeft(account.expiresAt, now);
  // An unknown expiry is worth a daily attempt: it is the state a token
  // lands in when Meta would not say, and refreshing teaches us the date.
  if (left === null) return true;
  return left <= RENEW_WITHIN_DAYS && left > 0;
}

/* --------------------------------------------------------- conversations */

export interface IgParticipant {
  id: string;
  username: string;
}

export interface IgConversation {
  id: string;
  updatedTime: string;
  /** Everyone in the thread except us; usually exactly one person. */
  others: IgParticipant[];
  /** The latest message, so a list can show a preview without a call each. */
  lastMessage: IgMessage | null;
}

export interface IgMessage {
  id: string;
  createdTime: string;
  fromId: string;
  fromUsername: string;
  text: string;
  attachments: IgAttachment[];
  /**
   * Meta's own flag for a kind it will not render through the API — a voice
   * note, a sticker, a reaction. Worth keeping apart from a message that is
   * simply empty, because one has an explanation and the other does not.
   */
  unsupported: boolean;
}

/**
 * A photograph, video, shared post or file hanging off a message.
 *
 * Both directions carry these. An earlier version of this comment claimed
 * Meta withheld attachments on messages the business sent — that was drawn
 * from a single sample and is wrong: counted across the real inbox, 15 of 22
 * text-less messages return an attachment and the sender makes no difference.
 * Some messages genuinely have nothing to return, whoever sent them.
 *
 * The urls are signed and expire, which decides how they are rendered: never
 * through an image optimiser, because a cached copy outlives the signature
 * and starts serving a 403 to everyone.
 */
export interface IgAttachment {
  kind: "image" | "video" | "share" | "file";
  /** What to show, or what to link to when there is nothing to show. */
  url: string;
  /** A still for a video, or the preview image of a shared post. */
  previewUrl: string;
  width: number;
  height: number;
}

function attachmentsOf(raw: unknown, shares: unknown): IgAttachment[] {
  const out: IgAttachment[] = [];

  const rows = (raw as { data?: unknown[] } | undefined)?.data;
  for (const entry of Array.isArray(rows) ? rows : []) {
    const row = (entry ?? {}) as Record<string, unknown>;

    const image = row.image_data as Record<string, unknown> | undefined;
    if (image?.url) {
      out.push({
        kind: "image",
        url: String(image.url),
        previewUrl: String(image.preview_url ?? image.url),
        width: Number(image.width) || 0,
        height: Number(image.height) || 0,
      });
      continue;
    }

    const video = row.video_data as Record<string, unknown> | undefined;
    if (video?.url) {
      out.push({
        kind: "video",
        url: String(video.url),
        previewUrl: String(video.preview_url ?? ""),
        width: Number(video.width) || 0,
        height: Number(video.height) || 0,
      });
      continue;
    }

    // A shared post arrives as a template carrying its own preview image.
    const template = row.generic_template as Record<string, unknown> | undefined;
    if (template?.media_url) {
      out.push({
        kind: "share",
        url: String(template.url ?? template.media_url),
        previewUrl: String(template.media_url),
        width: 0,
        height: 0,
      });
      continue;
    }

    if (row.file_url) {
      out.push({
        kind: "file",
        url: String(row.file_url),
        previewUrl: "",
        width: 0,
        height: 0,
      });
    }
  }

  // `shares` is its own field, not an attachment: a reel or post sent into the
  // thread, which has a link but no picture of its own.
  const shared = (shares as { data?: unknown[] } | undefined)?.data;
  for (const entry of Array.isArray(shared) ? shared : []) {
    const link = String(((entry ?? {}) as Record<string, unknown>).link ?? "");
    if (link && !out.some((a) => a.url === link)) {
      out.push({ kind: "share", url: link, previewUrl: "", width: 0, height: 0 });
    }
  }

  return out;
}

function participantsOf(raw: unknown): IgParticipant[] {
  const data = (raw as { data?: unknown[] } | undefined)?.data;
  if (!Array.isArray(data)) return [];
  return data.map((p) => {
    const row = (p ?? {}) as Record<string, unknown>;
    return { id: String(row.id ?? ""), username: String(row.username ?? "") };
  });
}

/**
 * Threads for a connected account, newest activity first.
 *
 * An empty list with a paging cursor is the documented symptom of the account
 * not having "Allow access to messages" switched on under Connected tools —
 * the API answers 200 and says nothing, so the caller has to recognise it.
 */
export async function listConversations(
  token: string,
  selfId: string,
  settings: Pick<Settings, "igApiVersion">,
  limit = 25,
): Promise<IgConversation[]> {
  // The last message comes back nested in the same request. One call for the
  // whole inbox is what lets the list show a preview per thread instead of
  // making someone open each one to find out what it says.
  // The preview renders the last message's text and which side sent it, and
  // nothing else — so nothing else is asked for. Attachments and shares on the
  // nested message were being fetched for sixty threads and thrown away.
  //
  // The nested edge itself is what this call costs: measured across both
  // accounts, 2.1s without a preview against 3.9s with one. The preview is
  // what makes an inbox readable without opening every thread, so it stays.
  const fields =
    "id,updated_time,participants,messages.limit(1){id,created_time,from,message}";
  const params = new URLSearchParams({
    fields,
    limit: String(Math.min(50, Math.max(1, limit))),
    access_token: token,
  });
  const body = await ig<{ data?: unknown[] }>(
    `${BASE}/${versionOf(settings)}/me/conversations?${params}`,
  );

  const rows = Array.isArray(body.data) ? body.data : [];
  return rows.map((entry) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const nested = (row.messages as { data?: unknown[] } | undefined)?.data;
    const last = Array.isArray(nested) && nested.length > 0 ? toMessage(nested[0]) : null;

    return {
      id: String(row.id ?? ""),
      updatedTime: String(row.updated_time ?? ""),
      // Our own account is in `participants` too; a thread named after
      // ourselves would be useless.
      others: participantsOf(row.participants).filter((p) => p.id !== selfId),
      lastMessage: last,
    };
  });
}

function toMessage(entry: unknown): IgMessage {
  const row = (entry ?? {}) as Record<string, unknown>;
  const from = (row.from ?? {}) as Record<string, unknown>;
  return {
    id: String(row.id ?? ""),
    createdTime: String(row.created_time ?? ""),
    fromId: String(from.id ?? ""),
    fromUsername: String(from.username ?? ""),
    text: String(row.message ?? ""),
    attachments: attachmentsOf(row.attachments, row.shares),
    unsupported: row.is_unsupported === true,
  };
}

/**
 * The messages in one thread, oldest first.
 *
 * Asked for as a nested field rather than through `/messages`, which returns
 * ids alone and would need one call per message to read any of them.
 */
export async function conversationMessages(
  conversationId: string,
  token: string,
  settings: Pick<Settings, "igApiVersion">,
  limit = 40,
): Promise<IgMessage[]> {
  const params = new URLSearchParams({
    fields:
      `messages.limit(${Math.min(100, Math.max(1, limit))})` +
      "{id,created_time,from,message,attachments,shares,is_unsupported}",
    access_token: token,
  });
  const body = await ig<{ messages?: { data?: unknown[] } }>(
    `${BASE}/${versionOf(settings)}/${conversationId}?${params}`,
  );

  const rows = Array.isArray(body.messages?.data) ? body.messages!.data! : [];
  // Meta returns newest first; a conversation reads the other way round.
  return rows.map(toMessage).reverse();
}

/**
 * A thread as text for the extractor to read, and as the order's description.
 *
 * Our own replies are kept rather than stripped, and labelled. They carry half
 * the agreement — a price quoted by the workshop and accepted with "moze"
 * appears nowhere else — and dropping them would lose it. Empty messages
 * (a photo with no caption) are marked rather than omitted, because a gap in
 * the conversation changes how the rest reads.
 *
 * Takes a plain `fromUs` flag so the browser can build the same text from the
 * messages it already holds, without a round trip just to be told what it is
 * already showing.
 */
export function transcript(
  lines: { text: string; fromUs: boolean }[],
  theirName: string,
): string {
  return lines
    .map((line) => {
      const who = line.fromUs ? "Mi" : theirName || "Kupac";
      return `${who}: ${line.text.trim() || "(slika ili privitak)"}`;
    })
    .join("\n");
}

export function threadText(
  messages: IgMessage[],
  selfId: string,
  theirName: string,
): string {
  return transcript(
    messages.map((m) => ({
      text: m.text,
      fromUs: m.fromId === selfId,
      name: m.fromUsername,
    })),
    theirName,
  );
}

/* --------------------------------------------------------------- replies */

/**
 * Instagram's ceiling on one message, in bytes rather than characters: č, ž
 * and an emoji each count for more than one.
 */
export const MAX_MESSAGE_BYTES = 1000;

export interface SentMessage {
  messageId: string;
}

/**
 * Send a text reply into a thread.
 *
 * Meta refuses a reply more than 24 hours after the customer last wrote,
 * unless the app holds the Human Agent permission, which this one does not.
 * The screen works the window out before offering to send; this is where the
 * refusal lands if it was wrong, and it says so in words.
 */
export async function sendTextMessage(
  token: string,
  selfId: string,
  recipientId: string,
  text: string,
  settings: Pick<Settings, "igApiVersion">,
): Promise<SentMessage> {
  return postMessage(token, selfId, recipientId, { text }, settings);
}

async function postMessage(
  token: string,
  selfId: string,
  recipientId: string,
  message: Record<string, unknown>,
  settings: Pick<Settings, "igApiVersion">,
): Promise<SentMessage> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/${versionOf(settings)}/${selfId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ recipient: { id: recipientId }, message }),
      cache: "no-store",
    });
  } catch (error) {
    throw new IgError(
      `Instagram nije dostupan: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  const body = (await res.json().catch(() => null)) as
    | { message_id?: string; error?: { message?: string; code?: number; error_subcode?: number } }
    | null;
  const err = body?.error;
  if (err || !res.ok) {
    // 2534022 is Meta's "outside of allowed window". Its own wording is
    // English and technical; the person reading it needs to know what to do.
    //
    // Meta's original is kept on the end. The same code also comes back when
    // the window is open but the app was never told about the customer's
    // message (no webhook subscription), and the translation alone hid that.
    if (err?.error_subcode === 2534022 || /allowed window/i.test(err?.message ?? "")) {
      throw new IgError(
        `Instagram odbija odgovor: kaže da je izvan dopuštenog prozora od 24 sata. Ako je kupac pisao nedavno, aplikacija vjerojatno nije pretplaćena na poruke (webhook). (Instagram: ${err?.message ?? "outside of allowed window"} [${err?.code ?? "?"}/${err?.error_subcode ?? "?"}])`,
        res.status,
        err?.code,
      );
    }
    if (err?.error_subcode === 2534014) {
      throw new IgError("Instagram ne pronalazi primatelja — možda je obrisao račun ili vas blokirao.", res.status, err.code);
    }
    throw new IgError(err?.message ?? `Instagram ${res.status}`, res.status, err?.code);
  }
  return { messageId: String(body?.message_id ?? "") };
}

/**
 * Send a photo into a thread. Instagram fetches it from `imageUrl` itself,
 * so the address must be public — the same constraint as publishing.
 */
export async function sendImageMessage(
  token: string,
  selfId: string,
  recipientId: string,
  imageUrl: string,
  settings: Pick<Settings, "igApiVersion">,
): Promise<SentMessage> {
  return postMessage(token, selfId, recipientId, { attachment: { type: "image", payload: { url: imageUrl } } }, settings);
}

/* ------------------------------------------------------------ publishing */

/**
 * Whether an address is one Instagram's servers could actually fetch.
 *
 * Publishing does not upload bytes: Meta is handed a url and downloads the
 * picture itself. A loopback or private address is reachable from this
 * machine and from nowhere else, so a post built from one fails on Meta's
 * side with a download error that says nothing about the real cause.
 */
export function isPubliclyFetchable(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    return false;
  }
  if (host === "::1" || host.startsWith("127.") || host.startsWith("0.")) return false;
  if (host.startsWith("10.") || host.startsWith("192.168.")) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  // Link-local, including the cloud metadata address.
  if (host.startsWith("169.254.")) return false;
  return true;
}

export interface PublishQuota {
  used: number;
  /** Meta's ceiling for a rolling 24 hours; 50 at the time of writing. */
  limit: number;
}

export async function publishingQuota(
  token: string,
  settings: Pick<Settings, "igApiVersion">,
): Promise<PublishQuota> {
  const body = await ig<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(
    `${BASE}/${versionOf(settings)}/me/content_publishing_limit?fields=config,quota_usage&access_token=${token}`,
  );
  const row = body.data?.[0];
  return {
    used: Number(row?.quota_usage) || 0,
    limit: Number(row?.config?.quota_total) || 50,
  };
}

/**
 * Stage a picture for publishing and return the container id.
 *
 * Separate from publishing because Meta makes it separate: this is where the
 * image is fetched and rejected, so a bad url fails here rather than half way
 * through putting something on the feed.
 */
export async function createMediaContainer(
  token: string,
  settings: Pick<Settings, "igApiVersion">,
  imageUrl: string,
  caption: string,
): Promise<string> {
  if (!isPubliclyFetchable(imageUrl)) {
    throw new IgError(
      "Instagram sam preuzima sliku, pa adresa mora biti javno dostupna. " +
        `Ova (${imageUrl.split("/")[2] ?? imageUrl}) nije.`,
    );
  }

  const res = await fetch(`${BASE}/${versionOf(settings)}/me/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image_url: imageUrl, caption, access_token: token }),
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  const err = (body as { error?: { message?: string; code?: number } } | null)?.error;
  if (err) throw new IgError(err.message ?? "Priprema objave nije uspjela.", res.status, err.code);

  const id = String((body as { id?: string } | null)?.id ?? "");
  if (!id) throw new IgError("Instagram nije vratio oznaku objave.");
  return id;
}

export interface PublishedMedia {
  mediaId: string;
  permalink: string;
}

/** Put a staged container on the feed. This is the irreversible step. */
export async function publishMedia(
  token: string,
  settings: Pick<Settings, "igApiVersion">,
  creationId: string,
): Promise<PublishedMedia> {
  const res = await fetch(`${BASE}/${versionOf(settings)}/me/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ creation_id: creationId, access_token: token }),
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  const err = (body as { error?: { message?: string; code?: number } } | null)?.error;
  if (err) throw new IgError(err.message ?? "Objava nije uspjela.", res.status, err.code);

  const mediaId = String((body as { id?: string } | null)?.id ?? "");
  if (!mediaId) throw new IgError("Instagram nije vratio oznaku objavljene slike.");

  // Asked for separately: media_publish returns only an id, and a link is what
  // lets someone check what actually went out.
  let permalink = "";
  try {
    const info = await ig<{ permalink?: string }>(
      `${BASE}/${versionOf(settings)}/${mediaId}?fields=permalink&access_token=${token}`,
    );
    permalink = String(info.permalink ?? "");
  } catch {
    // The post exists either way; only the link is missing.
  }
  return { mediaId, permalink };
}
