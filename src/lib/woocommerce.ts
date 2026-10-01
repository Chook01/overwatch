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

/** A product category or tag as the shop already has it. */
export interface WooTerm {
  id: number;
  name: string;
  slug: string;
  count: number;
}

/**
 * Every category (or tag) the shop has, walked page by page.
 *
 * These are read so the model can be made to choose from them rather than
 * invent its own. A shop that already sorts work into "Daske za rezanje" does
 * not benefit from a listing filed under "Personalized Gifts".
 */
async function allTerms(
  settings: Settings,
  kind: "categories" | "tags",
): Promise<WooTerm[]> {
  const out: WooTerm[] = [];

  // 100 is Woo's per-page ceiling; above it the API returns an error rather
  // than more rows, so pages have to be asked for one at a time.
  for (let page = 1; page <= 20; page++) {
    const batch = await woo<WooTerm[]>(
      settings,
      `/products/${kind}?per_page=100&page=${page}&orderby=count&order=desc`,
    );
    out.push(
      ...batch.map((t) => ({
        id: t.id,
        name: String(t.name ?? ""),
        slug: String(t.slug ?? ""),
        count: Number(t.count) || 0,
      })),
    );
    if (batch.length < 100) break;
  }

  return out;
}

export const listProductCategories = (settings: Settings) =>
  allTerms(settings, "categories");
export const listProductTags = (settings: Settings) => allTerms(settings, "tags");

export interface NewProduct {
  name: string;
  /** `draft` keeps it out of the shop until someone has looked at it there. */
  status: "draft" | "publish";
  regularPrice: number;
  description: string;
  shortDescription: string;
  categoryIds: number[];
  tagIds: number[];
  imageIds: number[];
  /** Rendered as WooCommerce attributes, which show in the product table. */
  attributes: { name: string; value: string }[];
}

export interface CreatedProduct {
  id: number;
  permalink: string;
  status: string;
}

export async function createProduct(
  settings: Settings,
  product: NewProduct,
): Promise<CreatedProduct> {
  const body = {
    name: product.name,
    type: "simple",
    status: product.status,
    // Sent as a string: Woo stores prices as strings, and a JSON number would
    // be reformatted by PHP's float handling on the way in.
    regular_price: product.regularPrice.toFixed(2),
    description: product.description,
    short_description: product.shortDescription,
    categories: product.categoryIds.map((id) => ({ id })),
    tags: product.tagIds.map((id) => ({ id })),
    images: product.imageIds.map((id) => ({ id })),
    attributes: product.attributes.map((a, i) => ({
      name: a.name,
      position: i,
      visible: true,
      // Not used for variations: this is a simple product, and a variation
      // attribute without variations makes the product unpurchasable.
      variation: false,
      options: [a.value],
    })),
  };

  const created = await woo<CreatedProduct>(settings, "/products", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return {
    id: created.id,
    permalink: String(created.permalink ?? ""),
    status: String(created.status ?? product.status),
  };
}

/* ------------------------------------------------- the assistant's view */

/** A product with the fields the assistant reads and may change. */
export interface WooProduct {
  id: number;
  name: string;
  status: string;
  permalink: string;
  price: string;
  regular_price: string;
  sale_price: string;
  stock_status: string;
  manage_stock: boolean;
  stock_quantity: number | null;
  short_description: string;
  description: string;
  categories: { id: number; name: string }[];
  tags: { id: number; name: string }[];
  total_sales: number;
  date_modified: string;
}

const PRODUCT_FIELDS =
  "id,name,status,permalink,price,regular_price,sale_price,stock_status,manage_stock,stock_quantity,short_description,description,categories,tags,total_sales,date_modified";

function toProduct(raw: Record<string, unknown>): WooProduct {
  const terms = (v: unknown) =>
    (Array.isArray(v) ? v : []).map((t) => ({
      id: Number((t as { id: unknown }).id),
      name: String((t as { name?: unknown }).name ?? ""),
    }));
  return {
    id: Number(raw.id),
    name: String(raw.name ?? ""),
    status: String(raw.status ?? ""),
    permalink: String(raw.permalink ?? ""),
    price: String(raw.price ?? ""),
    regular_price: String(raw.regular_price ?? ""),
    sale_price: String(raw.sale_price ?? ""),
    stock_status: String(raw.stock_status ?? ""),
    // Woo answers `manage_stock: "parent"` on variations; this shop has none,
    // and anything other than a real true means "not counted".
    manage_stock: raw.manage_stock === true,
    stock_quantity: raw.stock_quantity == null ? null : Number(raw.stock_quantity),
    short_description: String(raw.short_description ?? ""),
    description: String(raw.description ?? ""),
    categories: terms(raw.categories),
    tags: terms(raw.tags),
    total_sales: Number(raw.total_sales) || 0,
    date_modified: String(raw.date_modified ?? ""),
  };
}

export interface ProductSearch {
  search?: string;
  category?: number;
  tag?: number;
  status?: "any" | "publish" | "draft" | "private" | "pending";
  stock_status?: "instock" | "outofstock" | "onbackorder";
  on_sale?: boolean;
  min_price?: number;
  max_price?: number;
  orderby?: "date" | "title" | "price" | "popularity" | "modified";
  order?: "asc" | "desc";
  page?: number;
  per_page?: number;
}

/** One page of products, and how many match in total. */
export async function searchProducts(
  settings: Settings,
  q: ProductSearch,
): Promise<{ products: WooProduct[]; total: number; totalPages: number }> {
  const params = new URLSearchParams({
    per_page: String(Math.min(100, Math.max(1, q.per_page ?? 50))),
    page: String(Math.max(1, q.page ?? 1)),
    status: q.status ?? "any",
    _fields: PRODUCT_FIELDS,
  });
  if (q.search) params.set("search", q.search);
  if (q.category) params.set("category", String(q.category));
  if (q.tag) params.set("tag", String(q.tag));
  if (q.stock_status) params.set("stock_status", q.stock_status);
  if (q.on_sale !== undefined) params.set("on_sale", String(q.on_sale));
  if (q.min_price !== undefined) params.set("min_price", String(q.min_price));
  if (q.max_price !== undefined) params.set("max_price", String(q.max_price));
  if (q.orderby) params.set("orderby", q.orderby);
  if (q.order) params.set("order", q.order);

  // The totals are in the headers, so this one goes round `woo()`.
  const { base, auth } = credentials(settings);
  let res: Response;
  try {
    res = await fetch(`${base}/wp-json/wc/v3/products?${params}`, {
      headers: { Authorization: auth },
      cache: "no-store",
    });
  } catch (error) {
    throw new WooError(
      `Trgovina nije dostupna: ${error instanceof Error ? error.message : "greška mreže"}`,
    );
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new WooError(String(body?.message ?? `Trgovina je vratila ${res.status}`), res.status);
  }
  return {
    products: (Array.isArray(body) ? body : []).map(toProduct),
    total: Number(res.headers.get("x-wp-total") ?? 0),
    totalPages: Number(res.headers.get("x-wp-totalpages") ?? 1),
  };
}

/** Exactly these products, in any status. Missing ids are simply absent. */
export async function productsByIds(settings: Settings, ids: number[]): Promise<WooProduct[]> {
  const out: WooProduct[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const page = await woo<Record<string, unknown>[]>(
      settings,
      `/products?include=${chunk.join(",")}&per_page=100&status=any&_fields=${PRODUCT_FIELDS}`,
    );
    out.push(...page.map(toProduct));
  }
  return out;
}

export interface BatchResult {
  id: number;
  error?: string;
}

/** Up to a hundred updates in one request; Woo reports each one separately. */
export async function updateProductsBatch(
  settings: Settings,
  updates: ({ id: number } & Record<string, unknown>)[],
): Promise<BatchResult[]> {
  const out: BatchResult[] = [];
  for (let i = 0; i < updates.length; i += 100) {
    const body = await woo<{ update?: Record<string, unknown>[] }>(settings, "/products/batch", {
      method: "POST",
      body: JSON.stringify({ update: updates.slice(i, i + 100) }),
    });
    for (const row of body.update ?? []) {
      const error = (row.error as { message?: string } | undefined)?.message;
      out.push({ id: Number(row.id), ...(error ? { error } : {}) });
    }
  }
  return out;
}

/** Categories with their parent, which the flat term list leaves out. */
export async function categoryTree(
  settings: Settings,
): Promise<{ id: number; name: string; parent: number; count: number }[]> {
  const out: { id: number; name: string; parent: number; count: number }[] = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await woo<Record<string, unknown>[]>(
      settings,
      `/products/categories?per_page=100&page=${page}&_fields=id,name,parent,count`,
    );
    out.push(...batch.map((c) => ({
      id: Number(c.id),
      name: String(c.name ?? ""),
      parent: Number(c.parent) || 0,
      count: Number(c.count) || 0,
    })));
    if (batch.length < 100) break;
  }
  return out;
}

export async function getWooOrder(settings: Settings, id: number): Promise<WooOrder> {
  return woo<WooOrder>(settings, `/orders/${id}`);
}

/** Shop orders in any status, newest first. */
export async function searchWooOrders(
  settings: Settings,
  q: { status?: string; search?: string; after?: string; page?: number; per_page?: number },
): Promise<WooOrder[]> {
  const params = new URLSearchParams({
    per_page: String(Math.min(100, Math.max(1, q.per_page ?? 30))),
    page: String(Math.max(1, q.page ?? 1)),
    orderby: "date",
    order: "desc",
    status: q.status || "any",
  });
  if (q.search) params.set("search", q.search);
  if (q.after) params.set("after", q.after);
  return woo<WooOrder[]>(settings, `/orders?${params}`);
}
