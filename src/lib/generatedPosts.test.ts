/**
 * Reading the `generated` collection, which predates this app.
 *
 * Its 114 records were written by an earlier pass at the same idea and carry
 * whatever the model said at the time, preamble included. Everything here runs
 * on read, so the stored rows are never rewritten — which also means a mistake
 * shows up on screen rather than in the data.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDescription, isMissingCollection } from "./generatedPosts.ts";
import { splitCaption } from "./post.ts";

test("a missing collection is recognised as a setup problem", () => {
  assert.equal(isMissingCollection(404, "Missing collection context."), true);
});

test("a missing record is not a missing collection", () => {
  assert.equal(
    isMissingCollection(404, "The requested resource wasn't found."),
    false,
  );
});

test("other failures are never read as a missing collection", () => {
  // A 403 mentioning the collection is a rules problem; telling someone to
  // create a collection that already exists would send them the wrong way.
  assert.equal(isMissingCollection(403, "Only superusers can access this collection."), false);
  assert.equal(isMissingCollection(400, "Failed to create record."), false);
  assert.equal(isMissingCollection(404, ""), false);
});

// Copied verbatim out of the collection, carriage returns and all.
const REAL_PREAMBLE =
  "Here is the professional product image for the engraved cutting board, featuring a warm, brownish daylight effect.\r\n\r\n# Planinska avantura u vašoj kuhinji! Savršen poklon za ljubitelje prirode.\r\n\r\n#poklon #daska #drvo #planine";
const REAL_HEADING =
  "Here is the professional product image for the traditional wooden canteen, styled with warm, natural daylight.\r\n\r\n**Instagram Caption:**\r\nSavršen, tradicionalan poklon za svaku prigodu.\r\n\r\n#tradicija #poklon";

test("the model's own narration is dropped from a stored caption", () => {
  const out = cleanDescription(REAL_PREAMBLE);
  assert.ok(!out.startsWith("Here is"));
  assert.ok(out.startsWith("Planinska avantura"));
});

test("an Instagram Caption heading marks where the caption starts", () => {
  const out = cleanDescription(REAL_HEADING);
  assert.ok(!/Instagram Caption/i.test(out));
  assert.ok(!out.includes("wooden canteen"));
  assert.ok(out.startsWith("Savršen, tradicionalan"));
});

test("a markdown heading marker goes but a hashtag stays", () => {
  // "# Tekst" is a heading; "#tekst" is a tag. The space is the whole
  // difference, and Instagram renders no markdown.
  assert.equal(cleanDescription("# Naslov\n\n#poklon"), "Naslov\n\n#poklon");
  assert.equal(cleanDescription("#poklon #daska"), "#poklon #daska");
});

test("a caption that is only prose is left exactly alone", () => {
  const plain = "Savršen poklon za kumu.\n\nJavite se za narudžbu.";
  assert.equal(cleanDescription(plain), plain);
});

test("a description that is entirely narration is not emptied", () => {
  // One paragraph and nothing after it: dropping it would leave a blank
  // caption, which is worse than leaving the sentence in place.
  const only = "Here is the professional product image.";
  assert.equal(cleanDescription(only), only);
});

test("a real stored record ends up as caption plus tags", () => {
  const { text, tags } = splitCaption(cleanDescription(REAL_PREAMBLE));
  assert.equal(text, "Planinska avantura u vašoj kuhinji! Savršen poklon za ljubitelje prirode.");
  assert.deepEqual(tags, ["#poklon", "#daska", "#drvo", "#planine"]);
});
