/**
 * What may be sent as a photo, and the id that doubles as a public address.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkImage, isMediaId, MAX_IMAGE_BYTES, moveItem, renameItem } from "./media.ts";

test("JPG, PNG and GIF under 8 MB pass", () => {
  assert.equal(checkImage("image/jpeg", 1000), null);
  assert.equal(checkImage("image/png", MAX_IMAGE_BYTES), null);
  assert.equal(checkImage("image/gif", 10), null);
});

test("HEIC and WebP are refused with a reason, not Meta's 'could not fetch'", () => {
  assert.match(checkImage("image/heic", 1000)!, /HEIC/);
  assert.match(checkImage("image/webp", 1000)!, /WebP/);
  assert.match(checkImage("application/pdf", 1000)!, /JPG, PNG i GIF/);
});

test("too large or empty is refused", () => {
  assert.match(checkImage("image/jpeg", MAX_IMAGE_BYTES + 1)!, /8 MB/);
  assert.ok(checkImage("image/jpeg", 0));
});

test("only a 32-character base64url id is ours — nothing that walks the disk", () => {
  assert.equal(isMediaId("A".repeat(32)), true);
  assert.equal(isMediaId("abc_DEF-123".padEnd(32, "x")), true);
  assert.equal(isMediaId("../../data/settings.json"), false);
  assert.equal(isMediaId("index"), false);
  assert.equal(isMediaId("A".repeat(31)), false);
  assert.equal(isMediaId("A".repeat(31) + "."), false);
});

test("quick photos reorder and rename like the saved answers", () => {
  const list = ["a", "b", "c"].map((id) => ({ id, title: id }));
  assert.deepEqual(moveItem(list, "b", 1).map((p) => p.id), ["a", "c", "b"]);
  assert.deepEqual(moveItem(list, "c", 1).map((p) => p.id), ["a", "b", "c"]);
  const r = renameItem(list, "a", "  Cjenik  ");
  assert.ok(r.ok && r.list[0].title === "Cjenik");
  assert.equal(renameItem(list, "a", "   ").ok, false);
  assert.equal(renameItem(list, "zzz", "x").ok, false);
});
