/**
 * Grounding a listing proposal in the shop's real taxonomy.
 *
 * This is the check that keeps a model from growing a second category tree
 * beside the real one. It runs on every proposal and nobody sees it work, so
 * it is worth testing properly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attributesFor, descriptionHtml, groundProposal,
  ProductProposal, type GroundedProposal,
} from "./product.ts";
import { safeFilename } from "./wordpress.ts";
import type { WooTerm } from "./woocommerce.ts";

const categories: WooTerm[] = [
  { id: 12, name: "Daske za rezanje", slug: "daske-za-rezanje", count: 31 },
  { id: 14, name: "Pljoske", slug: "pljoske", count: 18 },
  { id: 19, name: "Kutije", slug: "kutije", count: 4 },
];

const tags: WooTerm[] = [
  { id: 40, name: "grb", slug: "grb", count: 22 },
  { id: 41, name: "obiteljski poklon", slug: "obiteljski-poklon", count: 17 },
  { id: 42, name: "vjenčanje", slug: "vjencanje", count: 9 },
];

function proposal(over: Partial<ProductProposal> = {}): ProductProposal {
  return ProductProposal.parse({
    title: "Daska za rezanje s obiteljskim grbom",
    shortDescription: "Hrastova daska s ugraviranim grbom.",
    description: "Prvi odlomak.\n\nDrugi odlomak.",
    category: "Daske za rezanje",
    tags: ["grb"],
    ...over,
  });
}

function ground(over: Partial<ProductProposal> = {}): GroundedProposal {
  return groundProposal(proposal(over), categories, tags);
}

test("a category the shop has is matched to its id", () => {
  const out = ground();
  assert.equal(out.category?.id, 12);
  assert.deepEqual(out.invented, []);
});

test("case, accents and hyphens do not stop a match", () => {
  // Three spellings of one category; the model picks whichever it likes.
  for (const written of ["daske za rezanje", "DASKE-ZA-REZANJE", "Daske  za rezanje"]) {
    const out = ground({ category: written });
    assert.equal(out.category?.id, 12, `failed on ${written}`);
  }
  assert.equal(ground({ tags: ["VJENCANJE"] }).tags[0]?.id, 42);
});

test("a slug is accepted where a name was asked for", () => {
  assert.equal(ground({ category: "daske-za-rezanje" }).category?.id, 12);
});

test("an invented category is stripped and reported, not created", () => {
  const out = ground({ category: "Personalized Gifts" });
  assert.equal(out.category, null);
  assert.equal(out.proposal.category, null);
  assert.deepEqual(out.invented, [
    { field: "category", value: "Personalized Gifts" },
  ]);
});

test("invented tags are dropped while real ones survive", () => {
  const out = ground({ tags: ["grb", "laser engraving", "vjenčanje"] });
  assert.deepEqual(out.tags.map((t) => t.id), [40, 42]);
  assert.deepEqual(out.invented, [{ field: "tags", value: "laser engraving" }]);
});

test("two spellings of one tag become one tag", () => {
  const out = ground({ tags: ["grb", "GRB"] });
  assert.equal(out.tags.length, 1);
  assert.deepEqual(out.invented, []);
});

test("an empty catalogue grounds nothing and invents nothing", () => {
  // The state of a shop with no products yet: everything is reported as
  // unmatched, and the screen is what decides whether to create the terms.
  const out = groundProposal(proposal(), [], []);
  assert.equal(out.category, null);
  assert.equal(out.tags.length, 0);
  assert.equal(out.invented.length, 2);
});

test("the model is never the source of a price", () => {
  // Nothing in the schema carries one. If this ever starts passing a price
  // through, the zero-price failure from order extraction returns.
  assert.ok(!("price" in ProductProposal.shape));
  assert.ok(!("regularPrice" in ProductProposal.shape));
});

test("paragraphs become paragraphs and markup is escaped", () => {
  const html = descriptionHtml(proposal());
  assert.equal(html, "<p>Prvi odlomak.</p>\n<p>Drugi odlomak.</p>");

  const risky = descriptionHtml(
    proposal({ description: "Daska <script>alert(1)</script> & drvo" }),
  );
  assert.ok(!risky.includes("<script>"));
  assert.ok(risky.includes("&lt;script&gt;"));
  assert.ok(risky.includes("&amp;"));
});

test("a single newline stays inside its paragraph", () => {
  const html = descriptionHtml(proposal({ description: "Prvi red\ndrugi red" }));
  assert.equal(html, "<p>Prvi red<br />drugi red</p>");
});

test("attributes skip what the photograph could not show", () => {
  assert.deepEqual(attributesFor(proposal({ material: null, dimensions: null })), []);
  assert.deepEqual(
    attributesFor(proposal({ material: "Hrast", dimensions: "45×20 cm", personalisable: true })),
    [
      { name: "Materijal", value: "Hrast" },
      { name: "Dimenzije", value: "45×20 cm" },
      { name: "Personalizacija", value: "Po narudžbi" },
    ],
  );
});

test("a filename survives Croatian letters and loses everything else", () => {
  assert.equal(safeFilename("Daska za rezanje — šćžđ.JPG"), "daska-za-rezanje-sczd.jpg");
  assert.equal(safeFilename("1000092323.jpg"), "1000092323.jpg");
  // A name that folds away entirely still has to produce a usable filename.
  assert.equal(safeFilename("…..png"), "slika.png");
  assert.equal(safeFilename("bez-nastavka"), "bez-nastavka.jpg");
});

test("a filename cannot climb out of the upload directory", () => {
  // WordPress takes the name from the header we send, so a path separator
  // reaching it would be our fault, not its.
  const out = safeFilename("../../wp-config.php");
  assert.ok(!out.includes("/"));
  assert.ok(!out.includes(".."));
  assert.equal(out, "wp-config.php");
});
