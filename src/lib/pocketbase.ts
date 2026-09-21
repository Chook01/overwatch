import type { Order, OrderLocation, OrderStatus, PbList, PbUser } from "./types";

export const PB_URL = (
  process.env.NEXT_PUBLIC_PB_URL ?? "http://127.0.0.1:8090"
).replace(/\/$/, "");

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
  const res = await fetch(`${PB_URL}/api${path}`, {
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
    created: String(raw.created ?? ""),
    updated: String(raw.updated ?? ""),
  };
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

export async function listOrders(token?: string): Promise<Order[]> {
  // 500 covers the whole register comfortably; PocketBase caps perPage anyway.
  const list = await pb<PbList<Record<string, unknown>>>(
    "/collections/orders/records?sort=-updated&perPage=500",
    { token },
  );
  return list.items.map(normalise);
}

export async function getOrder(id: string, token?: string): Promise<Order> {
  const raw = await pb<Record<string, unknown>>(
    `/collections/orders/records/${id}`,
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
  await fetch(`${PB_URL}/api/collections/orders/records/${id}`, {
    method: "DELETE",
    headers: token ? { Authorization: token } : {},
  });
}

export async function listUsers(token?: string): Promise<PbUser[]> {
  const list = await pb<PbList<PbUser>>(
    "/collections/users/records?perPage=200",
    { token },
  );
  return list.items;
}
