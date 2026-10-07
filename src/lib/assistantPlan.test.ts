/**
 * The rules between a model's proposal and the live shop.
 *
 * Each of these is a way for a confirmed click to write something nobody saw:
 * a no-op that still asks for confirmation, a sale price above the price, a
 * record that changed after the card was drawn, an undo that clobbers a newer
 * edit. All silent in use, so asserted here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  drifted, NewOrder, orderSnapshot, PlanError, planNewOrder, planOrder, planProduct,
  planReply, planShopOrder, prepareHistory, productSnapshot, ProposeProducts,
  replyStillValid, type ChatMessage, type ThreadMessage,
} from "./assistantPlan.ts";
import type { Order } from "./types.ts";
import type { WooProduct } from "./woocommerce.ts";

const board: WooProduct = {
  id: 501,
  name: "Daska za rezanje 48cm x 21cm",
  status: "publish",
  permalink: "https://graver-elite.com/p/501",
  price: "60.00",
  regular_price: "60.00",
  sale_price: "",
  stock_status: "instock",
  manage_stock: false,
  stock_quantity: null,
  short_description: "<p>Hrast.</p>",
  description: "<p>Masivni hrast.</p>",
  categories: [{ id: 30, name: "Srednje" }, { id: 12, name: "Daske za rezanje" }],
  tags: [],
  total_sales: 1,
  date_modified: "2026-09-28T18:52:45",
};

const terms = {
  categories: new Map([[12, "Daske za rezanje"], [30, "Srednje"], [31, "Velike"]]),
  tags: new Map([[79, "Za stolara"]]),
};

test("a price is written as the shop stores it, and shown in KM", () => {
  const item = planProduct(board, { id: 501, regular_price: 66 }, terms)!;
  assert.deepEqual(item.payload, { regular_price: "66.00" });
  assert.deepEqual(item.before, { regular_price: "60.00" });
  assert.equal(item.rows[0].before, "60.00 KM");
  assert.equal(item.rows[0].after, "66.00 KM");
});

test("a price the model sends as text is the same price", () => {
  const parsed = ProposeProducts.parse({ summary: "x", changes: [{ id: "501", regular_price: "66,50" }] });
  assert.equal(parsed.changes[0].regular_price, 66.5);
});

test("nothing to change asks for no click", () => {
  assert.equal(planProduct(board, { id: 501, regular_price: 60, stock_status: "instock" }, terms), null);
  // Same categories in another order are the same categories.
  assert.equal(planProduct(board, { id: 501, category_ids: [12, 30] }, terms), null);
});

test("marking a board sold touches only stock", () => {
  const item = planProduct(board, { id: 501, stock_status: "outofstock" }, terms)!;
  assert.deepEqual(Object.keys(item.payload), ["stock_status"]);
  assert.equal(item.rows[0].after, "rasprodano");
});

test("a sale price at or above the price is refused", () => {
  assert.throws(() => planProduct(board, { id: 501, sale_price: 60 }, terms), PlanError);
  assert.throws(() => planProduct(board, { id: 501, regular_price: 40, sale_price: 45 }, terms), PlanError);
  assert.ok(planProduct(board, { id: 501, sale_price: 50 }, terms));
});

test("an unpriced product can still take a sale price check without reading as zero", () => {
  const unpriced = { ...board, regular_price: "", price: "" };
  assert.ok(planProduct(unpriced, { id: 501, sale_price: 50 }, terms));
});

test("a quantity without stock tracking is refused, with it allowed", () => {
  assert.throws(() => planProduct(board, { id: 501, stock_quantity: 0 }, terms), PlanError);
  const item = planProduct(board, { id: 501, manage_stock: true, stock_quantity: 1 }, terms)!;
  assert.deepEqual(item.payload, { manage_stock: true, stock_quantity: 1 });
});

test("a category that does not exist is refused, not created", () => {
  assert.throws(() => planProduct(board, { id: 501, category_ids: [999] }, terms), /999/);
});

test("unknown fields are refused rather than ignored", () => {
  const r = ProposeProducts.safeParse({ summary: "x", changes: [{ id: 501, price: 10 }] });
  assert.equal(r.success, false);
});

test("drift: a record changed since the proposal is detected, field by field", () => {
  const item = planProduct(board, { id: 501, regular_price: 66, stock_status: "outofstock" }, terms)!;
  assert.deepEqual(drifted(item.before, productSnapshot(board)), []);
  const sold = { ...board, stock_status: "outofstock" };
  assert.deepEqual(drifted(item.before, productSnapshot(sold)), ["stock_status"]);
  // "60" and "60.00" are one price, not drift.
  assert.deepEqual(drifted(item.before, productSnapshot({ ...board, regular_price: "60" })), []);
});

test("undo expects the after-values, so a newer edit blocks it", () => {
  const item = planProduct(board, { id: 501, regular_price: 66 }, terms)!;
  const applied = { ...board, regular_price: "66.00" };
  assert.deepEqual(drifted(item.payload, productSnapshot(applied)), []);
  const editedSince = { ...board, regular_price: "70.00" };
  assert.deepEqual(drifted(item.payload, productSnapshot(editedSince)), ["regular_price"]);
});

const order: Order = {
  id: "abc123", collectionId: "c", collectionName: "orders", client: "Ana",
  description: "Daska 38x18, natpis Obitelj Šimić", status: "order", location: "graver_elite",
  images: [], trackingNumber: "", createdBy: "", createdByName: "", created: "", updated: "",
  price: null, customerName: "", customerPhone: "", customerAddress: "", items: [], extractedAt: "",
};

test("an order change lists only the fields that differ, under PocketBase names", () => {
  const item = planOrder(order, { id: "abc123", status: "delivery", trackingNumber: "RR123", client: "Ana" })!;
  assert.deepEqual(item.payload, { status: "delivery", trackingNumber: "RR123" });
  assert.equal(item.rows.find((r) => r.field === "status")!.after, "Poslano");
  assert.deepEqual(drifted(item.before, orderSnapshot(order)), []);
});

test("a new order shows every field it will be created with", () => {
  const parsed = NewOrder.parse({ summary: "s", client: "Marko", description: "Daska", location: "olx" });
  const item = planNewOrder(parsed);
  assert.equal(item.targetId, "new");
  assert.equal(item.payload.status, "order");
  assert.equal("summary" in item.payload, false);
});

test("a shop order already in that status needs nothing", () => {
  const o = { id: 9, number: "1009", status: "completed", customer: "Ivo" };
  assert.equal(planShopOrder(o, "completed"), null);
  assert.deepEqual(planShopOrder(o, "cancelled")!.before, { status: "completed" });
});

test("history: old tool output is cut, the latest turn is whole, user notes merge", () => {
  const big = "x".repeat(5_000);
  const msgs: ChatMessage[] = [
    { role: "user", content: "prvo" },
    { role: "assistant", content: "", tool_calls: [{ id: "1", type: "function", function: { name: "a", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "1", content: big },
    { role: "assistant", content: "gotovo" },
    { role: "user", content: "[GEMA] executed" },
    { role: "user", content: "drugo" },
    { role: "assistant", content: "", tool_calls: [{ id: "2", type: "function", function: { name: "a", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "2", content: big },
  ];
  const out = prepareHistory(msgs);
  assert.ok(out[2].content.length < 2_000);
  assert.equal(out[out.length - 1].content.length, 5_000);
  assert.equal(out.filter((m) => m.role === "user").length, 2);
  assert.match(out[4].content, /\[GEMA\] executed\n\ndrugo/);
});

/* ------------------------------------------------------ Instagram replies */

const NOW = Date.parse("2026-10-07T12:00:00Z");
const msg = (id: string, iso: string, fromUs: boolean): ThreadMessage => ({
  id, createdTime: iso.replace("Z", "+0000"), fromUs,
  fromId: fromUs ? "me" : "cust1", fromUsername: fromUs ? "graver.elite" : "amela",
});
const reply = { summary: "s", account: "graver.elite", conversation_id: "c1", text: "Pozdrav, šaljemo sutra." };

test("a reply is addressed to the customer and remembers the newest message", () => {
  const thread = [msg("m1", "2026-10-07T09:00:00Z", false), msg("m2", "2026-10-07T10:00:00Z", true)];
  const item = planReply(reply, thread, 1000, NOW);
  assert.equal(item.payload.recipientId, "cust1");
  assert.equal(item.before.lastMessageId, "m2");
  assert.match(item.targetLabel, /@amela/);
});

test("a reply outside the 24-hour window is refused before the card", () => {
  const thread = [msg("m1", "2026-10-05T09:00:00Z", false)];
  assert.throws(() => planReply(reply, thread, 1000, NOW), /24 sata/);
});

test("a reply into a thread the customer never wrote in is refused", () => {
  assert.throws(() => planReply(reply, [msg("m1", "2026-10-07T09:00:00Z", true)], 1000, NOW), PlanError);
});

test("a reply over Instagram's byte limit is refused", () => {
  assert.throws(() => planReply({ ...reply, text: "ž".repeat(600) }, [msg("m1", "2026-10-07T09:00:00Z", false)], 1000, NOW), /preduga/);
});

test("at the click: a new customer message stops the send, our own does not", () => {
  const thread = [msg("m1", "2026-10-07T09:00:00Z", false)];
  const item = planReply(reply, thread, 1000, NOW);
  assert.deepEqual(replyStillValid(item, thread, NOW), { ok: true });
  assert.equal(replyStillValid(item, [...thread, msg("m2", "2026-10-07T11:00:00Z", true)], NOW).ok, true);
  const r = replyStillValid(item, [...thread, msg("m3", "2026-10-07T11:30:00Z", false)], NOW);
  assert.equal(r.ok, false);
});

test("at the click: a window that closed while the card waited stops the send", () => {
  const thread = [msg("m1", "2026-10-06T12:30:00Z", false)];
  const item = planReply(reply, thread, 1000, NOW);
  assert.equal(replyStillValid(item, thread, NOW + 3600_000).ok, false);
});

test("an order from a thread keeps the link off the order's own fields", () => {
  const parsed = NewOrder.parse({
    summary: "s", client: "Amela", description: "Daska", location: "daske_za_rezanje",
    instagram: { account: "daske_za_rezanje", conversation_id: "c1" },
  });
  const item = planNewOrder(parsed);
  assert.equal("instagram" in item.payload, false);
  assert.equal(item.payload.location, "daske_za_rezanje");
});
