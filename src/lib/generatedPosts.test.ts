/**
 * Telling a missing collection apart from a missing record.
 *
 * PocketBase answers 404 to both, so this rests on the message text. If it
 * ever stops matching, saving a post would report a plain error instead of
 * the setup instructions — and the operator would have no idea what to do.
 * The strings below are the real replies from PocketBase, copied verbatim.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isMissingCollection } from "./generatedPosts.ts";

test("a missing collection is recognised as a setup step", () => {
  assert.equal(isMissingCollection(404, "Missing collection context."), true);
});

test("a missing record is not a setup step", () => {
  assert.equal(
    isMissingCollection(404, "The requested resource wasn't found."),
    false,
  );
});

test("other failures are never read as a missing collection", () => {
  // A 403 mentioning the collection is a rules problem, and telling the
  // operator to create a collection that exists would send them the wrong way.
  assert.equal(isMissingCollection(403, "Only superusers can access this collection."), false);
  assert.equal(isMissingCollection(400, "Failed to create record."), false);
  assert.equal(isMissingCollection(404, ""), false);
});
