import {
  cleanDescription, isMissingCollection, MissingCollection, POSTS_COLLECTION,
  type GeneratedPost,
} from "./generatedPosts";
import { splitCaption } from "./post";
import type { RawImage } from "./rawImages";
import type { Order, OrderItem, OrderLocation, OrderStatus, PbList, PbUser } from "./types";

/**
 * The public PocketBase origin: what a browser, the image optimiser and
 * Instagram are given in file links. Compiled in at build time.
 */
export const PB_URL = (
  process.env.NEXT_PUBLIC_PB_URL ?? "http://127.0.0.1:8090"
).replace(/\/$/, "");

/**
 * Where this server itself sends API requests. Read at run time, never
 * compiled in, and falls back to the public origin.
 *
 * Set when PocketBase is reachable directly — same host, same Docker network —
 * so sign-in and every read and write skip Cloudflare. Going through it, the
 * server's POSTs were met by Bot Fight Mode with a challenge page, which the
 * app could only read as "wrong e-mail or password".
 */
export const PB_API_URL = (process.env.PB_INTERNAL_URL || PB_URL).replace(/\/$/, "");

/** A public file link rewritten to the internal origin, for the server's own fetches. */
export function internalUrl(publicUrl: string): string {
  return publicUrl.startsWith(PB_URL)
    ? PB_API_URL + publicUrl.slice(PB_URL.length)
    : publicUrl;
}

/** PocketBase reports its own failures in the body; surface that, not "500". */
export class PbError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "PbError";
  }
}

async function pb<T>(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<T> {
  const { token, headers, ...rest } = init;
  const res = await fetch(`${PB_API_URL}/api${path}`, {
    ...rest,
    headers: {
      ...(token ? { Authorization: token } : {}),
      ...headers,
    },
    // Orders change from the phone while this app is open; a cached list would
    // quietly show yesterday's board.
    cache: "no-store",
  });

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (body as { message?: string } | null)?.message ?? `PocketBase ${res.status}`;
    throw new PbError(message, res.status, body);
  }
  return body as T;
}

const STATUSES = new Set<OrderStatus>(["order", "done", "delivery", "payment"]);
const LOCATIONS = new Set<OrderLocation>([
  "shop",
  "graver_elite",
  "daske_za_rezanje",
  "olx",
  "messenger",
  "whatsapp",
  "personal",
  "unknown",
]);

/**
 * Records written before the collection gained `trackingNumber` and
 * `createdBy` come back without those keys at all, and a record can carry a
 * status string the app has never heard of. Everything downstream may then
 * assume the shape is complete.
 */
function normalise(raw: Record<string, unknown>): Order {
  const status = raw.status as OrderStatus;
  const location = raw.location as OrderLocation;

  // PocketBase always sends an `expand` object when asked, but leaves it empty
  // if the related record is not readable — the users collection hides rows
  // from everyone but their owner, so this is empty far more often than not.
  const expanded = (raw.expand as { createdBy?: Partial<PbUser> } | undefined)
    ?.createdBy;

  return {
    id: String(raw.id ?? ""),
    collectionId: String(raw.collectionId ?? ""),
    collectionName: String(raw.collectionName ?? "orders"),
    client: String(raw.client ?? ""),
    description: stripHtml(String(raw.description ?? "")),
    status: STATUSES.has(status) ? status : "order",
    location: LOCATIONS.has(location) ? location : "unknown",
    images: Array.isArray(raw.images) ? (raw.images as string[]) : [],
    trackingNumber: String(raw.trackingNumber ?? ""),
    createdBy: String(raw.createdBy ?? ""),
    createdByName: String(expanded?.name || expanded?.username || ""),
    created: String(raw.created ?? ""),
    updated: String(raw.updated ?? ""),

    // An empty PocketBase number field comes back as 0, which is a real price
    // an order could have. Only extracted_at distinguishes "never read" from
    // "read, and it was free" — so a bare 0 means unset. Anything above zero
    // is a price somebody set, by hand, from the shop or through the
    // assistant, and hiding it because no model read it lost typed prices.
    price: raw.extracted_at
      ? toNumber(raw.price)
      : (toNumber(raw.price) ?? 0) > 0 ? toNumber(raw.price) : null,
    customerName: String(raw.customer_name ?? ""),
    customerPhone: String(raw.customer_phone ?? ""),
    customerAddress: String(raw.customer_address ?? ""),
    items: toItems(raw.items),
    extractedAt: String(raw.extracted_at ?? ""),
  };
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * A PocketBase JSON field arrives parsed, but the same column written by hand
 * or by an older client can be a string. Anything that is not a usable row is
 * dropped rather than rendered as `undefined × undefined`.
 */
function toItems(value: unknown): OrderItem[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];

  return raw.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const row = entry as Record<string, unknown>;
    const product = String(row.product ?? "").trim();
    if (!product) return [];
    return [{
      product,
      size: row.size == null || row.size === "" ? null : String(row.size),
      quantity: Math.max(1, Number(row.quantity) || 1),
      unitPriceKm: toNumber(row.unitPriceKm),
    }];
  });
}

/**
 * Descriptions were typed into a rich-text field in an earlier version of the
 * mobile app, so some carry <p> and <br>. The tracker strips them on read and
 * this app has to agree, or the same order reads differently on each screen.
 */
function stripHtml(value: string): string {
  return value
    .replaceAll("<br>", "\n")
    .replaceAll("</p><p>", "\n")
    .replace(/<\/?p>/g, "")
    .trim();
}

/** URL of a stored photograph; pass `thumb` for PocketBase's resized copy. */
export function fileUrl(order: Order, filename: string, thumb?: string): string {
  const q = thumb ? `?thumb=${thumb}` : "";
  return `${PB_URL}/api/files/${order.collectionId}/${order.id}/${filename}${q}`;
}

export async function login(
  identity: string,
  password: string,
): Promise<{ token: string; record: PbUser }> {
  return pb("/collections/users/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity, password }),
  });
}

/**
 * PocketBase filter values are interpolated into a query string, so anything
 * coming from a search box has to be escaped or a stray apostrophe — "D'Angelo"
 * — either breaks the query or changes what it means.
 */
function quote(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

export interface OrderQuery {
  /** Empty means every status; "active" means anything not yet paid. */
  status?: OrderStatus | "active" | "";
  location?: OrderLocation | "";
  createdBy?: string;
  search?: string;
  page?: number;
  perPage?: number;
}

function buildOrderFilter(query: OrderQuery): string {
  const clauses: string[] = [];

  if (query.status === "active") clauses.push("status!='payment'");
  else if (query.status) clauses.push(`status=${quote(query.status)}`);

  if (query.location) clauses.push(`location=${quote(query.location)}`);
  if (query.createdBy) clauses.push(`createdBy=${quote(query.createdBy)}`);

  const search = query.search?.trim();
  if (search) {
    const q = quote(`%${search}%`);
    clauses.push(`(client~${q} || description~${q} || trackingNumber~${q})`);
  }

  return clauses.join(" && ");
}

export interface OrderPage {
  items: Order[];
  page: number;
  totalPages: number;
  totalItems: number;
}

/**
 * One page of orders, filtered by PocketBase rather than in the browser. The
 * register is past a thousand records; shipping all of them to the client to
 * filter there would send half a megabyte on every page load.
 */
export async function listOrders(
  query: OrderQuery = {},
  token?: string,
): Promise<OrderPage> {
  const params = new URLSearchParams({
    // Sorted by last touch, but the row shows `created` — deliberately two
    // different fields answering two different questions. The position says
    // "something happened here", so adding a note to a five-day-old order
    // brings it back to the top; the date says how long the job has been
    // waiting, which is what the workshop actually needs to see.
    sort: "-updated",
    page: String(query.page ?? 1),
    perPage: String(query.perPage ?? 50),
    expand: "createdBy",
  });

  const filter = buildOrderFilter(query);
  if (filter) params.set("filter", filter);

  const list = await pb<PbList<Record<string, unknown>>>(
    `/collections/orders/records?${params}`,
    { token },
  );

  return {
    items: list.items.map(normalise),
    page: list.page,
    totalPages: list.totalPages,
    totalItems: list.totalItems,
  };
}

/**
 * Every order, walked page by page. Used only by the statistics page, which
 * has to count across the whole register — this never reaches the browser.
 *
 * PocketBase honours perPage above its default, but a page still has to be
 * asked for: a single large request silently returns only the first page,
 * which is how the register quietly lost 750 records.
 */
export async function listAllOrders(token?: string): Promise<Order[]> {
  const perPage = 500;
  const all: Order[] = [];

  for (let page = 1; ; page++) {
    const list = await pb<PbList<Record<string, unknown>>>(
      `/collections/orders/records?sort=-updated&perPage=${perPage}&page=${page}`,
      { token },
    );
    all.push(...list.items.map(normalise));
    if (page >= list.totalPages || list.items.length === 0) break;
  }

  return all;
}

export async function getOrder(id: string, token?: string): Promise<Order> {
  const raw = await pb<Record<string, unknown>>(
    `/collections/orders/records/${id}?expand=createdBy`,
    { token },
  );
  return normalise(raw);
}

export async function createOrder(body: FormData, token?: string): Promise<Order> {
  const raw = await pb<Record<string, unknown>>("/collections/orders/records", {
    method: "POST",
    body,
    token,
  });
  return normalise(raw);
}

export async function updateOrder(
  id: string,
  body: FormData,
  token?: string,
): Promise<Order> {
  const raw = await pb<Record<string, unknown>>(
    `/collections/orders/records/${id}`,
    { method: "PATCH", body, token },
  );
  return normalise(raw);
}

export async function deleteOrder(id: string, token?: string): Promise<void> {
  await fetch(`${PB_API_URL}/api/collections/orders/records/${id}`, {
    method: "DELETE",
    headers: token ? { Authorization: token } : {},
  });
}

/**
 * Every photograph on the raw_images shelf.
 *
 * Read whole rather than asking for one at random: PocketBase has no random
 * sort, and the shelf is small enough that the entire list costs less than
 * the round trips a server-side shuffle would need.
 */
export async function listRawImages(token?: string): Promise<RawImage[]> {
  const all: RawImage[] = [];

  for (let page = 1; ; page++) {
    const list = await pb<PbList<Record<string, unknown>>>(
      `/collections/raw_images/records?perPage=200&page=${page}&sort=-created`,
      { token },
    );

    for (const raw of list.items) {
      // A row whose file field is empty was started and never finished; it
      // would otherwise be picked and then fail at the fetch.
      const image = String(raw.image ?? "");
      if (!image) continue;
      all.push({
        id: String(raw.id ?? ""),
        collectionId: String(raw.collectionId ?? ""),
        image,
        created: String(raw.created ?? ""),
      });
    }
    if (page >= list.totalPages || list.items.length === 0) break;
  }

  return all;
}

/** What PocketBase will store as a photograph, and the ceiling on size. */
export const RAW_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const RAW_IMAGE_MAX_BYTES = 12 * 1024 * 1024;

/**
 * Thrown when PocketBase refuses the write because the collection is closed.
 *
 * `raw_images` ships with no create rule, which in PocketBase means superuser
 * only. That is a setting rather than a fault, so the screen has to say which
 * setting rather than reporting a failure.
 */
export class RawImagesReadOnly extends Error {
  constructor() {
    super("PocketBase dopušta pisanje u raw_images samo administratoru.");
    this.name = "RawImagesReadOnly";
  }
}

async function rawImages(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<Record<string, unknown>> {
  const { token, ...rest } = init;
  const res = await fetch(`${PB_API_URL}/api/collections/raw_images${path}`, {
    ...rest,
    headers: { ...(token ? { Authorization: token } : {}), ...rest.headers },
    cache: "no-store",
  });

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (body as { message?: string } | null)?.message ?? "";
    if (res.status === 403) throw new RawImagesReadOnly();
    throw new PbError(message || `PocketBase ${res.status}`, res.status, body);
  }
  return (body ?? {}) as Record<string, unknown>;
}

export async function uploadRawImage(
  file: { bytes: Uint8Array; type: string; name: string },
  token?: string,
): Promise<RawImage> {
  const form = new FormData();
  form.append("image", new Blob([file.bytes as BlobPart], { type: file.type }), file.name);

  const raw = await rawImages("/records", { method: "POST", body: form, token });
  return {
    id: String(raw.id ?? ""),
    collectionId: String(raw.collectionId ?? ""),
    image: String(raw.image ?? ""),
    created: String(raw.created ?? ""),
  };
}

export async function deleteRawImage(id: string, token?: string): Promise<void> {
  await rawImages(`/records/${id}`, { method: "DELETE", token });
}

export function rawImageUrl(image: RawImage, thumb?: string): string {
  const q = thumb ? `?thumb=${thumb}` : "";
  return `${PB_URL}/api/files/${image.collectionId}/${image.id}/${image.image}${q}`;
}

/* ------------------------------------------------ saved Instagram posts */

/**
 * The saved-posts collection, which this app never creates.
 *
 * Its own request helper rather than `pb`: a 404 here usually means the
 * collection has not been made yet, which is a setup step and not a failure,
 * and the difference has to be preserved all the way to the screen.
 */
async function posts(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<Record<string, unknown>> {
  const { token, ...rest } = init;
  const res = await fetch(`${PB_API_URL}/api/collections/${POSTS_COLLECTION}${path}`, {
    ...rest,
    headers: { ...(token ? { Authorization: token } : {}), ...rest.headers },
    cache: "no-store",
  });

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (body as { message?: string } | null)?.message ?? "";
    if (isMissingCollection(res.status, message)) throw new MissingCollection();
    throw new PbError(message || `PocketBase ${res.status}`, res.status, body);
  }
  return (body ?? {}) as Record<string, unknown>;
}

export function postImageUrl(post: GeneratedPost, thumb?: string): string {
  const q = thumb ? `?thumb=${thumb}` : "";
  return `${PB_URL}/api/files/${post.collectionId}/${post.id}/${post.image}${q}`;
}

/**
 * A stored record, with its single description pulled apart for display.
 *
 * The collection keeps caption and hashtags in one field, which is what gets
 * pasted into Instagram. The gallery wants them separately, so the split
 * happens here on the way out and the stored text is left alone.
 */
function toGeneratedPost(raw: Record<string, unknown>): GeneratedPost {
  const description = cleanDescription(String(raw.description ?? ""));
  const { text, tags } = splitCaption(description);

  return {
    id: String(raw.id ?? ""),
    collectionId: String(raw.collectionId ?? ""),
    image: String(raw.image ?? ""),
    caption: text,
    hashtags: tags,
    description,
    created: String(raw.created ?? ""),
  };
}

export interface SavePostInput {
  bytes: Uint8Array;
  mime: string;
  filename: string;
  /** Caption and hashtags as one block — the collection has one text field. */
  description: string;
}

export async function savePost(
  input: SavePostInput,
  token?: string,
): Promise<GeneratedPost> {
  const form = new FormData();
  form.append(
    "image",
    new Blob([input.bytes as BlobPart], { type: input.mime }),
    input.filename,
  );
  form.append("description", input.description);

  return toGeneratedPost(await posts("/records", { method: "POST", body: form, token }));
}

export interface PostPage {
  items: GeneratedPost[];
  page: number;
  totalPages: number;
  totalItems: number;
}

export async function listPosts(
  page = 1,
  token?: string,
  perPage = 24,
): Promise<PostPage> {
  const body = await posts(`/records?page=${page}&perPage=${perPage}&sort=-created`, { token });
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  return {
    items: items.map(toGeneratedPost),
    page: Number(body.page) || 1,
    totalPages: Number(body.totalPages) || 1,
    totalItems: Number(body.totalItems) || 0,
  };
}

export async function deletePost(id: string, token?: string): Promise<void> {
  await posts(`/records/${id}`, { method: "DELETE", token });
}
