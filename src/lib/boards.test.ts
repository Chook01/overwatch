import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBoardFile, sizeCategory } from "./boards.ts";

test("reads a walnut board from its filename", () => {
  const r = parseBoardFile("daska-orah-45-21-45.webp");
  assert.ok("board" in r);
  assert.deepEqual(r.board, {
    file: "daska-orah-45-21-45.webp",
    wood: "orah",
    lengthCm: 45,
    widthCm: 21,
    priceKm: 45,
    title: "Daska za rezanje 45cm x 21cm",
    categories: ["daska-za-rezanje", "srednje-40-55-cm"],
    tags: ["daska", "orah"],
  });
});

test("epoxy and maslina get their own subcategory and a title suffix", () => {
  const r = parseBoardFile("daska-epoxy-62-26-110.webp");
  assert.ok("board" in r);
  assert.equal(r.board.title, "Daska za rezanje 62cm x 26cm - EPOXY");
  assert.deepEqual(r.board.categories, ["daska-za-rezanje", "velike-55-70-cm", "epoxy"]);
  assert.deepEqual(r.board.tags, ["daska", "epoxy"]);
});

test("size boundaries go up, as the shop files them", () => {
  assert.equal(sizeCategory(39), "male-do-40-cm");
  assert.equal(sizeCategory(40), "srednje-40-55-cm");
  assert.equal(sizeCategory(54), "srednje-40-55-cm");
  assert.equal(sizeCategory(55), "velike-55-70-cm");
  assert.equal(sizeCategory(69), "velike-55-70-cm");
  assert.equal(sizeCategory(70), "dugacke-70-cm");
});

test("any other wood is a plain board", () => {
  const r = parseBoardFile("daska-bukva-49-23-50.webp");
  assert.ok("board" in r);
  assert.equal(r.board.title, "Daska za rezanje 49cm x 23cm");
  assert.deepEqual(r.board.categories, ["daska-za-rezanje", "srednje-40-55-cm"]);
  assert.deepEqual(r.board.tags, ["daska", "bukva"]);
});

test("skips what it cannot file rather than guessing", () => {
  assert.ok("skip" in parseBoardFile("daska-37-20-35.webp"));
  assert.ok("skip" in parseBoardFile("daska-orah-45-21-0.webp"));
  assert.ok("skip" in parseBoardFile("1000262136.jpeg"));
});
