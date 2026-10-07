/**
 * The rules behind the reply box. Getting the window wrong either blocks a
 * reply Instagram would take, or offers one it will refuse after the customer
 * has been told "odgovaramo".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  insertQuickReply, moveQuickReply, removeQuickReply, replyWindow, timeLeftLabel,
  upsertQuickReply, utf8Bytes, WINDOW_MS,
} from "./replies.ts";

const now = Date.parse("2026-10-07T12:00:00Z");
const at = (iso: string) => iso.replace("Z", "+0000");

test("the window runs 24 hours from the customer's last message", () => {
  const w = replyWindow([{ createdTime: at("2026-10-07T02:00:00Z"), fromUs: false }], now);
  assert.equal(w.state, "open");
  assert.equal(w.state === "open" && w.msLeft, 14 * 3600_000);
});

test("our own reply does not reopen it", () => {
  const w = replyWindow([
    { createdTime: at("2026-10-05T10:00:00Z"), fromUs: false },
    { createdTime: at("2026-10-07T11:00:00Z"), fromUs: true },
  ], now);
  assert.equal(w.state, "closed");
});

test("the customer writing again does", () => {
  const w = replyWindow([
    { createdTime: at("2026-10-01T10:00:00Z"), fromUs: false },
    { createdTime: at("2026-10-07T11:59:00Z"), fromUs: false },
  ], now);
  assert.equal(w.state, "open");
});

test("Instagram's +0000 offsets are read as UTC", () => {
  const w = replyWindow([{ createdTime: "2026-10-06T12:00:01+0000", fromUs: false }], now);
  assert.equal(w.state === "open" && w.msLeft, 1000);
  assert.equal(replyWindow([{ createdTime: "2026-10-06T12:00:00+0000", fromUs: false }], now).state, "closed");
});

test("a thread only we have written in has nothing to answer", () => {
  assert.equal(replyWindow([{ createdTime: at("2026-10-07T11:00:00Z"), fromUs: true }], now).state, "none");
  assert.equal(replyWindow([], now).state, "none");
});

test("time left reads in hours, then minutes", () => {
  assert.equal(timeLeftLabel(WINDOW_MS - 1), "još 23 h");
  assert.equal(timeLeftLabel(25 * 60_000), "još 25 min");
  assert.equal(timeLeftLabel(10), "još 1 min");
});

test("bytes, not characters: Croatian letters count double", () => {
  assert.equal(utf8Bytes("abc"), 3);
  assert.equal(utf8Bytes("čžš"), 6);
});

test("saved answers: add, edit in place, refuse what Instagram would refuse", () => {
  let r = upsertQuickReply([], { id: "a", title: "Dostava", text: "Dostava je 10 KM." }, 1000);
  assert.ok(r.ok);
  const list = r.ok ? r.list : [];
  r = upsertQuickReply(list, { id: "a", title: "Dostava", text: "Dostava je 12 KM." }, 1000);
  assert.ok(r.ok && r.list.length === 1 && r.list[0].text === "Dostava je 12 KM.");

  assert.equal(upsertQuickReply(list, { id: "b", title: "", text: "x" }, 1000).ok, false);
  assert.equal(upsertQuickReply(list, { id: "b", title: "Dugo", text: "č".repeat(501) }, 1000).ok, false);
});

test("saved answers: remove and reorder", () => {
  const list = ["a", "b", "c"].map((id) => ({ id, title: id, text: id }));
  assert.deepEqual(removeQuickReply(list, "b").map((r) => r.id), ["a", "c"]);
  assert.deepEqual(moveQuickReply(list, "c", -1).map((r) => r.id), ["a", "c", "b"]);
  assert.deepEqual(moveQuickReply(list, "a", -1).map((r) => r.id), ["a", "b", "c"]);
});

test("a saved answer fills an empty box, or follows what was typed", () => {
  assert.equal(insertQuickReply("", "Hvala!"), "Hvala!");
  assert.equal(insertQuickReply("Pozdrav Ana,  \n", "Hvala!"), "Pozdrav Ana,\nHvala!");
});
