import { z } from "zod";
import type { Order } from "./types";
import type { WooProduct } from "./woocommerce";
import { replyWindow, utf8Bytes } from "./replies.ts";

/**
 * What the assistant may change, and how a change is shown before it happens.
 *
 * The model never writes anything. It calls a "propose" tool, the arguments
 * are checked here against a strict schema, and the result is laid out
 * against the record as it is right now — one row per field, before and
 * after. Only a person clicking Izvrši sends it. Everything in this file is
 * pure, because this is the part that decides what reaches the live shop.
 *
 * Two values are kept for every touched field: what is sent (`payload`) and
 * what was there when it was proposed (`before`). The second does two jobs.
 * If the record has moved on by the time someone clicks — a sale, an edit on
 * the phone — the item is skipped rather than written over the newer value.
 * And it is the undo: putting `before` back is the reverse change.
 */

export class PlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanError";
  }
}

export interface DiffRow {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface PlanItem {
  /** Product or order id; "new" for an order that does not exist yet. */
  targetId: string;
  targetLabel: string;
  rows: DiffRow[];
  payload: Record<string, unknown>;
  before: Record<string, unknown>;
  /** Set once Izvrši has run; undo touches only the items marked done. */
  state?: "done" | "skipped" | "failed";
}

export type ChangeKind = "products" | "orders" | "newOrder" | "shopOrders" | "igReply";
export type ChangeStatus = "pending" | "applied" | "rejected" | "failed" | "undone";

export interface Outcome {
  done: number;
  /** Changed by someone else since the proposal; left alone. */
  skipped: { label: string; reason: string }[];
  failed: { label: string; reason: string }[];
}

export interface PendingChange {
  id: string;
  kind: ChangeKind;
  summary: string;
  /** Something the person should know before clicking, e.g. a customer e-mail. */
  warning?: string;
  createdAt: string;
  status: ChangeStatus;
  items: PlanItem[];
  resolvedAt?: string;
  outcome?: Outcome;
  undoOutcome?: Outcome;
  /** A new order made from an Instagram thread, linked so Poruke shows it. */
  link?: { account: string; conversationId: string };
}

/* ------------------------------------------------------------ helpers */

/** Models send "49.90" as often as 49.90. Both mean the same price. */
const money = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : v),
  z.number().positive("Cijena mora biti veća od nule.").max(100_000),
);

const text = (max: number) => z.string().max(max);

export function km(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toFixed(2)} KM` : String(value);
}

/** Descriptions are HTML and long; the card shows the start of the words. */
export function plainSnippet(value: unknown, max = 140): string {
  const plain = String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return "—";
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}

export function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}\n…[skraćeno, ${value.length - max} znakova više]` : value;
}

/* ------------------------------------------------------------ products */

export const PRODUCT_STATUS = {
  publish: "objavljeno",
  draft: "skica",
  private: "privatno",
  pending: "čeka pregled",
} as const;

export const STOCK_STATUS = {
  instock: "na zalihi",
  outofstock: "rasprodano",
  onbackorder: "po narudžbi",
} as const;

export const ProductChange = z
  .object({
    id: z.coerce.number().int().positive(),
    regular_price: money.optional(),
    /** null takes the product off sale. */
    sale_price: money.nullable().optional(),
    status: z.enum(["publish", "draft", "private", "pending"]).optional(),
    stock_status: z.enum(["instock", "outofstock", "onbackorder"]).optional(),
    manage_stock: z.boolean().optional(),
    stock_quantity: z.number().int().min(0).max(100_000).nullable().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    short_description: text(5_000).optional(),
    description: text(20_000).optional(),
    /** Replaces the product's categories; it does not add to them. */
    category_ids: z.array(z.coerce.number().int().positive()).min(1).max(10).optional(),
    /** Replaces the product's tags. */
    tag_ids: z.array(z.coerce.number().int().positive()).max(30).optional(),
  })
  .strict();

export type ProductChange = z.infer<typeof ProductChange>;

export const ProposeProducts = z.object({
  summary: z.string().trim().min(1).max(300),
  changes: z.array(ProductChange).min(1).max(100),
});

const idList = (terms: { id: number }[]) =>
  terms.map((t) => ({ id: Number(t.id) })).sort((a, b) => a.id - b.id);

const names = (ids: number[], lookup: Map<number, string>) =>
  ids.map((id) => lookup.get(id) ?? `#${id}`).join(", ") || "—";

/**
 * One product's proposed change, laid out against the product as it is.
 * Returns null when nothing would actually change, so a proposal of "set the
 * price to what it already is" does not ask for a click.
 */
export function planProduct(
  current: WooProduct,
  change: ProductChange,
  terms: { categories: Map<number, string>; tags: Map<number, string> },
): PlanItem | null {
  const rows: DiffRow[] = [];
  const payload: Record<string, unknown> = {};
  const before: Record<string, unknown> = {};

  const set = (field: string, label: string, raw: unknown, was: unknown, shown: [string, string]) => {
    if (sameValue(field, raw, was)) return;
    payload[field] = raw;
    before[field] = was;
    rows.push({ field, label, before: shown[0], after: shown[1] });
  };

  if (change.name !== undefined) {
    set("name", "Naziv", change.name, current.name, [current.name || "—", change.name]);
  }
  if (change.regular_price !== undefined) {
    const next = change.regular_price.toFixed(2);
    set("regular_price", "Cijena", next, current.regular_price, [km(current.regular_price), km(next)]);
  }
  if (change.sale_price !== undefined) {
    const next = change.sale_price === null ? "" : change.sale_price.toFixed(2);
    set("sale_price", "Akcijska cijena", next, current.sale_price, [km(current.sale_price), km(next)]);
  }

  // A sale price at or above the regular one is the kind of mistake that
  // reads fine in a list of numbers and looks absurd on the shop front.
  // An unpriced product has "" here, which Number() would read as zero.
  const regularRaw = String(payload.regular_price ?? current.regular_price ?? "");
  const regular = Number(regularRaw);
  const sale = String(payload.sale_price ?? current.sale_price ?? "");
  if (sale !== "" && regularRaw !== "" && Number(sale) >= regular) {
    throw new PlanError(
      `"${current.name}": akcijska cijena (${km(sale)}) mora biti manja od redovne (${km(regular)}).`,
    );
  }

  if (change.status !== undefined) {
    set("status", "Objava", change.status, current.status, [
      PRODUCT_STATUS[current.status as keyof typeof PRODUCT_STATUS] ?? current.status,
      PRODUCT_STATUS[change.status],
    ]);
  }
  if (change.stock_status !== undefined) {
    set("stock_status", "Zaliha", change.stock_status, current.stock_status, [
      STOCK_STATUS[current.stock_status as keyof typeof STOCK_STATUS] ?? current.stock_status,
      STOCK_STATUS[change.stock_status],
    ]);
  }
  if (change.manage_stock !== undefined) {
    set("manage_stock", "Praćenje količine", change.manage_stock, current.manage_stock, [
      current.manage_stock ? "da" : "ne",
      change.manage_stock ? "da" : "ne",
    ]);
  }
  if (change.stock_quantity !== undefined) {
    const tracked = (payload.manage_stock ?? current.manage_stock) === true;
    if (!tracked && change.stock_quantity !== null) {
      throw new PlanError(
        `"${current.name}": količina se može postaviti samo uz manage_stock: true.`,
      );
    }
    set("stock_quantity", "Količina", change.stock_quantity, current.stock_quantity, [
      current.stock_quantity === null ? "—" : String(current.stock_quantity),
      change.stock_quantity === null ? "—" : String(change.stock_quantity),
    ]);
  }
  if (change.short_description !== undefined) {
    set("short_description", "Kratki opis", change.short_description, current.short_description, [
      plainSnippet(current.short_description),
      plainSnippet(change.short_description),
    ]);
  }
  if (change.description !== undefined) {
    set("description", "Opis", change.description, current.description, [
      plainSnippet(current.description),
      plainSnippet(change.description),
    ]);
  }
  if (change.category_ids !== undefined) {
    const unknown = change.category_ids.filter((id) => !terms.categories.has(id));
    if (unknown.length) throw new PlanError(`Nepostojeće kategorije: ${unknown.join(", ")}.`);
    const next = idList(change.category_ids.map((id) => ({ id })));
    set("categories", "Kategorije", next, idList(current.categories), [
      current.categories.map((c) => c.name).join(", ") || "—",
      names(change.category_ids, terms.categories),
    ]);
  }
  if (change.tag_ids !== undefined) {
    const unknown = change.tag_ids.filter((id) => !terms.tags.has(id));
    if (unknown.length) throw new PlanError(`Nepostojeće oznake: ${unknown.join(", ")}.`);
    const next = idList(change.tag_ids.map((id) => ({ id })));
    set("tags", "Oznake", next, idList(current.tags), [
      current.tags.map((t) => t.name).join(", ") || "—",
      names(change.tag_ids, terms.tags),
    ]);
  }

  if (rows.length === 0) return null;
  return { targetId: String(current.id), targetLabel: current.name, rows, payload, before };
}

/**
 * Whether two stored values are the same, in the sense the shop means.
 * "45" and "45.00" are one price; two category lists in a different order
 * are one set of categories.
 */
export function sameValue(field: string, a: unknown, b: unknown): boolean {
  if (field === "categories" || field === "tags") {
    const ids = (v: unknown) =>
      (Array.isArray(v) ? v : []).map((t) => Number((t as { id: unknown }).id)).sort((x, y) => x - y).join(",");
    return ids(a) === ids(b);
  }
  if (field === "regular_price" || field === "sale_price" || field === "price") {
    const n = (v: unknown) => (v === null || v === undefined || v === "" ? "" : Number(v).toFixed(2));
    return n(a) === n(b);
  }
  const norm = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return norm(a) === norm(b);
}

/**
 * The fields of `expected` that no longer hold on `current` — someone changed
 * the record after it was proposed. Empty means it is safe to write.
 */
export function drifted(expected: Record<string, unknown>, current: Record<string, unknown>): string[] {
  return Object.keys(expected).filter((field) => !sameValue(field, expected[field], current[field]));
}

/** The shop's own values for the fields a product change can touch. */
export function productSnapshot(p: WooProduct): Record<string, unknown> {
  return {
    name: p.name,
    regular_price: p.regular_price,
    sale_price: p.sale_price,
    status: p.status,
    stock_status: p.stock_status,
    manage_stock: p.manage_stock,
    stock_quantity: p.stock_quantity,
    short_description: p.short_description,
    description: p.description,
    categories: idList(p.categories),
    tags: idList(p.tags),
  };
}

/* ------------------------------------------------------------- orders */

const ORDER_STATUS_HR = { order: "Naručeno", done: "Gotovo", delivery: "Poslano", payment: "Plaćeno" } as const;
const LOCATIONS = [
  "shop", "graver_elite", "daske_za_rezanje", "olx", "messenger", "whatsapp", "personal", "unknown",
] as const;

const orderFields = {
  client: z.string().trim().min(1).max(200),
  description: text(10_000),
  status: z.enum(["order", "done", "delivery", "payment"]),
  location: z.enum(LOCATIONS),
  trackingNumber: z.string().trim().max(100),
  price: money,
  customer_name: z.string().trim().max(200),
  customer_phone: z.string().trim().max(100),
  customer_address: text(1_000),
};

export const OrderChange = z
  .object({
    id: z.string().trim().min(1).max(50),
    client: orderFields.client.optional(),
    description: orderFields.description.optional(),
    status: orderFields.status.optional(),
    location: orderFields.location.optional(),
    trackingNumber: orderFields.trackingNumber.optional(),
    price: orderFields.price.optional(),
    customer_name: orderFields.customer_name.optional(),
    customer_phone: orderFields.customer_phone.optional(),
    customer_address: orderFields.customer_address.optional(),
  })
  .strict();

export type OrderChange = z.infer<typeof OrderChange>;

export const ProposeOrders = z.object({
  summary: z.string().trim().min(1).max(300),
  changes: z.array(OrderChange).min(1).max(50),
});

export const NewOrder = z
  .object({
    summary: z.string().trim().min(1).max(300),
    client: orderFields.client,
    description: orderFields.description,
    location: orderFields.location,
    status: orderFields.status.default("order"),
    price: orderFields.price.optional(),
    customer_name: orderFields.customer_name.optional(),
    customer_phone: orderFields.customer_phone.optional(),
    customer_address: orderFields.customer_address.optional(),
    /** The Instagram thread the order came from, if any. */
    instagram: z
      .object({ account: z.string().trim().min(1), conversation_id: z.string().trim().min(1) })
      .strict()
      .optional(),
  })
  .strict();

export type NewOrder = z.infer<typeof NewOrder>;

const ORDER_LABEL: Record<string, string> = {
  client: "Klijent",
  description: "Opis",
  status: "Status",
  location: "Izvor",
  trackingNumber: "Broj pošiljke",
  price: "Cijena",
  customer_name: "Ime kupca",
  customer_phone: "Telefon",
  customer_address: "Adresa",
};

function showOrderValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (field === "status") return ORDER_STATUS_HR[value as keyof typeof ORDER_STATUS_HR] ?? String(value);
  if (field === "price") return km(value);
  if (field === "description" || field === "customer_address") return plainSnippet(value);
  return String(value);
}

/** An order's values under the field names PocketBase stores them as. */
export function orderSnapshot(o: Order): Record<string, unknown> {
  return {
    client: o.client,
    description: o.description,
    status: o.status,
    location: o.location,
    trackingNumber: o.trackingNumber,
    price: o.price,
    customer_name: o.customerName,
    customer_phone: o.customerPhone,
    customer_address: o.customerAddress,
  };
}

export function planOrder(current: Order, change: OrderChange): PlanItem | null {
  const was = orderSnapshot(current);
  const rows: DiffRow[] = [];
  const payload: Record<string, unknown> = {};
  const before: Record<string, unknown> = {};

  for (const [field, value] of Object.entries(change)) {
    if (field === "id" || value === undefined) continue;
    if (sameValue(field, value, was[field])) continue;
    payload[field] = value;
    before[field] = was[field];
    rows.push({
      field,
      label: ORDER_LABEL[field] ?? field,
      before: showOrderValue(field, was[field]),
      after: showOrderValue(field, value),
    });
  }

  if (rows.length === 0) return null;
  return { targetId: current.id, targetLabel: current.client || current.id, rows, payload, before };
}

export function planNewOrder(order: NewOrder): PlanItem {
  // The summary describes the card and the thread is a link kept beside the
  // order; neither is an order field.
  const fields: Partial<NewOrder> = { ...order };
  delete fields.summary;
  delete fields.instagram;
  const payload: Record<string, unknown> = {};
  const rows: DiffRow[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (value === undefined || value === "") continue;
    payload[field] = value;
    rows.push({ field, label: ORDER_LABEL[field] ?? field, before: "", after: showOrderValue(field, value) });
  }
  return { targetId: "new", targetLabel: order.client, rows, payload, before: {} };
}

/* -------------------------------------------------------- shop orders */

/**
 * Only the statuses that are bookkeeping. `refunded` is left out because
 * setting it returns no money — it would only make the shop say it had — and
 * `failed` is the payment gateway's word, not the workshop's.
 */
export const SHOP_ORDER_STATUS = {
  pending: "čeka uplatu",
  processing: "u obradi",
  "on-hold": "na čekanju",
  completed: "završeno",
  cancelled: "otkazano",
} as const;

export const ProposeShopOrders = z.object({
  summary: z.string().trim().min(1).max(300),
  changes: z
    .array(
      z
        .object({
          id: z.coerce.number().int().positive(),
          status: z.enum(["pending", "processing", "on-hold", "completed", "cancelled"]),
        })
        .strict(),
    )
    .min(1)
    .max(50),
});

export function planShopOrder(
  current: { id: number; number: string; status: string; customer: string },
  status: keyof typeof SHOP_ORDER_STATUS,
): PlanItem | null {
  if (current.status === status) return null;
  return {
    targetId: String(current.id),
    targetLabel: `Web Shop #${current.number} — ${current.customer}`,
    rows: [{
      field: "status",
      label: "Status",
      before: SHOP_ORDER_STATUS[current.status as keyof typeof SHOP_ORDER_STATUS] ?? current.status,
      after: SHOP_ORDER_STATUS[status],
    }],
    payload: { status },
    before: { status: current.status },
  };
}

/* ------------------------------------------------------------ history */

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

/**
 * The conversation as it is sent to the model.
 *
 * Tool output from earlier turns is cut down: a product search can be thirty
 * kilobytes, and resending every one of them on every turn makes a long
 * conversation slow and expensive for no gain — the model already answered
 * from them. The latest turn is sent whole.
 *
 * Notes GEMA adds (a change was applied) are user messages, and can land
 * next to the person's own; consecutive user messages are merged, because
 * some providers refuse two in a row.
 */
export function prepareHistory(messages: ChatMessage[], keepWhole = 1, toolBudget = 1_500): ChatMessage[] {
  let userTurnsSeen = 0;
  const cutBefore = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user" && ++userTurnsSeen === keepWhole) return i;
    }
    return 0;
  })();

  const out: ChatMessage[] = [];
  messages.forEach((m, i) => {
    const msg = m.role === "tool" && i < cutBefore ? { ...m, content: clip(m.content, toolBudget) } : m;
    const last = out[out.length - 1];
    if (last && last.role === "user" && msg.role === "user") {
      out[out.length - 1] = { ...last, content: `${last.content}\n\n${msg.content}` };
    } else {
      out.push(msg);
    }
  });
  return out;
}

/* ------------------------------------------------------ Instagram replies */

export const ProposeReply = z
  .object({
    summary: z.string().trim().min(1).max(300),
    account: z.string().trim().min(1),
    conversation_id: z.string().trim().min(1),
    text: z.string().trim().min(1).max(4_000),
  })
  .strict();

export type ProposeReply = z.infer<typeof ProposeReply>;

export interface ThreadMessage {
  id: string;
  createdTime: string;
  fromUs: boolean;
  fromId: string;
  fromUsername: string;
}

/**
 * A reply laid out for confirmation, against the thread as it is now.
 *
 * Refused outright when Instagram would refuse it: past the 24-hour window,
 * over the byte limit, or into a thread the customer never wrote in. `before`
 * holds the newest message, so a customer who writes again between the card
 * and the click is noticed — the reply was written to an older question.
 */
export function planReply(
  input: ProposeReply,
  messages: ThreadMessage[],
  maxBytes: number,
  now = Date.now(),
): PlanItem {
  if (utf8Bytes(input.text) > maxBytes) {
    throw new PlanError(`Poruka je preduga za Instagram (${utf8Bytes(input.text)} od najviše ${maxBytes} bajtova). Skratite je.`);
  }
  const theirs = messages.filter((m) => !m.fromUs);
  if (theirs.length === 0) throw new PlanError("Kupac nije pisao u ovaj razgovor; nema na što odgovoriti.");

  const win = replyWindow(messages, now);
  if (win.state === "closed") {
    throw new PlanError("Prošlo je više od 24 sata od kupčeve zadnje poruke; Instagram ne dopušta odgovor iz GEMA-e. Korisnik mora odgovoriti iz Instagrama.");
  }

  const them = theirs[theirs.length - 1];
  const newest = messages[messages.length - 1];
  return {
    targetId: input.conversation_id,
    targetLabel: `@${them.fromUsername || "kupac"} · s računa ${input.account}`,
    rows: [{ field: "text", label: "Poruka", before: "", after: input.text }],
    payload: { account: input.account, conversationId: input.conversation_id, recipientId: them.fromId, text: input.text },
    before: { lastMessageId: newest?.id ?? "" },
  };
}

/**
 * Whether a reply can still go at the moment of the click. Messages are the
 * thread re-read just now, oldest first.
 */
export function replyStillValid(
  item: PlanItem,
  messages: ThreadMessage[],
  now = Date.now(),
): { ok: true } | { ok: false; reason: string } {
  const newest = messages[messages.length - 1];
  if (newest && newest.id !== item.before.lastMessageId && !newest.fromUs) {
    return { ok: false, reason: "kupac je u međuvremenu napisao novu poruku — pročitajte je prije slanja" };
  }
  if (replyWindow(messages, now).state === "closed") {
    return { ok: false, reason: "prošlo je 24 sata od kupčeve zadnje poruke" };
  }
  return { ok: true };
}
