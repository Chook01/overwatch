import type { Settings } from "./settings";

/**
 * The WooCommerce REST API, v3.
 *
 * The shop is the one channel where an order already exists as structured
 * data — customer, address, line items, total — and where the current process
 * is to retype it into a free-text box, destroying all of it. Everything here
 * exists to stop that.
 */

export class WooError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "WooError";
    this.status = status;
  }
}

export interface WooLineItem {
  id: number;
  name: string;
  quantity: number;
  /** Per-unit price as the shop reports it; `total` is the line, not the unit. */
  price: number;
  total: string;
}

export interface WooOrder {
  id: number;
  number: string;
  status: string;
  currency: string;
  total: string;
  date_created: string;
  customer_note: string;
  billing: {
    first_name: string;
    last_name: string;
    address_1: string;
    address_2: string;
    city: string;
    postcode: string;
    phone: string;
    email: string;
  };
  shipping: {
    first_name: string;
    last_name: string;
    address_1: string;
    address_2: string;
    city: string;
    postcode: string;
  };
  line_items: WooLineItem[];
}

function credentials(settings: Settings) {
  const base = settings.wooUrl.trim().replace(/\/+$/, "");
  if (!base) throw new WooError("Nije postavljena adresa trgovine.");
  if (!settings.wooKey || !settings.wooSecret) {
    throw new WooError("Nisu postavljeni ključ i tajna trgovine.");
  }
  if (!/^https:\/\//i.test(base)) {
    // Over plain HTTP the key and secret travel in the clear, and Woo expects
    // OAuth 1.0a signing rather than Basic auth. Refused rather than silently
    // sending credentials unencrypted.
    throw new WooError("Adresa trgovine mora biti https://.");
  }
  return {
    base,
    auth: `Basic ${Buffer.from(`${settings.wooKey}:${settings.wooSecret}`).toString("base64")}`,
  };
}

async function woo<T>(
  settings: Settings,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const { base, auth } = credentials(settings);
  let res: Response;
  try {
    res = await fetch(`${base}/wp-json/wc/v3${path}`, {
      ...init,
      headers: {
        Authorization: auth,
        "Content-Type": "application/json",
        ...init.headers,
      },
      cache: "no-store",
    });
  } catch (error) {
    throw new WooError(
      `Trgovina nije dostupna: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }

  const text = await res.text();
  if (!res.ok) {
    // Woo reports its own failures in the body and they are far more useful
    // than the status alone — a wrong key says so in words.
    let message = `Trgovina je vratila ${res.status}`;
    try {
      const body = JSON.parse(text);
      if (body?.message) message = String(body.message);
    } catch {
      // Not JSON: an HTML error page, which means the path is wrong.
    }
    throw new WooError(message, res.status);
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new WooError("Odgovor trgovine nije JSON. Je li REST API uključen?");
  }
}

/** Orders in the statuses that count as work to do, newest first. */
export async function listWooOrders(
  settings: Settings,
  perPage = 50,
): Promise<WooOrder[]> {
  const statuses = settings.wooStatuses
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(",");
  const params = new URLSearchParams({
    per_page: String(Math.min(100, Math.max(1, perPage))),
    orderby: "date",
    order: "desc",
  });
  if (statuses) params.set("status", statuses);
  return woo<WooOrder[]>(settings, `/orders?${params}`);
}

/** A cheap call that proves the URL, key and secret all work together. */
export async function pingWoo(settings: Settings): Promise<{ orders: number }> {
  const { base, auth } = credentials(settings);
  const res = await fetch(`${base}/wp-json/wc/v3/orders?per_page=1`, {
    headers: { Authorization: auth },
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let message = `Trgovina je vratila ${res.status}`;
    try {
      const body = JSON.parse(text);
      if (body?.message) message = String(body.message);
    } catch {
      /* HTML error page */
    }
    throw new WooError(message, res.status);
  }
  // Woo reports the full count in a header; the body is only the first page.
  return { orders: Number(res.headers.get("x-wp-total") ?? 0) };
}

export async function updateWooOrder(
  settings: Settings,
  wooId: number,
  body: Record<string, unknown>,
): Promise<void> {
  await woo(settings, `/orders/${wooId}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

/** How the shop's own name for a person should read on an order. */
export function wooClientName(order: WooOrder): string {
  const b = `${order.billing.first_name} ${order.billing.last_name}`.trim();
  if (b) return b;
  const s = `${order.shipping.first_name} ${order.shipping.last_name}`.trim();
  return s || `Web Shop #${order.number}`;
}

/** Shipping address if the shop has one, else billing. */
export function wooAddress(order: WooOrder): string {
  const pick =
    order.shipping.address_1.trim() || order.shipping.city.trim()
      ? order.shipping
      : order.billing;
  const name = `${pick.first_name} ${pick.last_name}`.trim();
  return [
    name,
    pick.address_1,
    pick.address_2,
    [pick.postcode, pick.city].filter((v) => v && v.trim()).join(" "),
  ]
    .map((line) => (line ?? "").trim())
    .filter(Boolean)
    .join("\n");
}

export function wooItems(order: WooOrder) {
  return order.line_items.map((line) => ({
    product: line.name,
    size: null,
    quantity: Math.max(1, Number(line.quantity) || 1),
    unitPriceKm: Number.isFinite(Number(line.price)) ? Number(line.price) : null,
  }));
}

/**
 * The description written onto the tracker order.
 *
 * Deliberately readable prose rather than a dump: the phone app shows this
 * field and nothing else, so it has to stand alone there. The structured
 * fields carry the same information for everything that can use them.
 */
export function wooDescription(order: WooOrder): string {
  const lines = order.line_items.map(
    (l) => `${l.quantity}× ${l.name}${Number(l.price) ? ` — ${l.price} ${order.currency}` : ""}`,
  );
  const note = order.customer_note.trim();
  return [
    `Web Shop #${order.number}`,
    "",
    ...lines,
    "",
    wooAddress(order),
    order.billing.phone.trim(),
    note ? `\nNapomena kupca: ${note}` : "",
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
