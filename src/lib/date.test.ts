/**
 * The "this one moved" mark on the order list.
 *
 * Both halves of the rule are easy to get wrong in a way nobody notices: too
 * loose and every new order arrives already flagged, at which point the mark
 * means nothing and stops being read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePb, recentlyChanged, plural, timeAgo } from "./date.ts";

/** PocketBase's own format: a space where ISO wants a T. */
const pb = (iso: string) => iso.replace("T", " ");

const NOW = Date.parse("2026-09-23T12:00:00.000Z");
const at = (ms: number) => pb(new Date(NOW - ms).toISOString());

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

test("an order edited today is marked", () => {
  assert.equal(recentlyChanged(at(5 * DAY), at(2 * HOUR), NOW), true);
});

test("a brand new order is not marked", () => {
  // created and updated are the same write; nothing has changed yet.
  const born = at(30_000);
  assert.equal(recentlyChanged(born, born, NOW), false);
});

test("an order created seconds apart from its update is not marked", () => {
  assert.equal(recentlyChanged(at(40_000), at(10_000), NOW), false);
});

test("an old edit is not marked", () => {
  assert.equal(recentlyChanged(at(90 * DAY), at(3 * DAY), NOW), false);
});

test("the window edge falls the way it reads", () => {
  assert.equal(recentlyChanged(at(30 * DAY), at(23 * HOUR), NOW), true);
  assert.equal(recentlyChanged(at(30 * DAY), at(25 * HOUR), NOW), false);
});

test("a timestamp from the future still counts as recent", () => {
  // The phone and the server need not agree on the clock, and an order that
  // appears to be edited a minute from now must not read as stale.
  const future = pb(new Date(NOW + MINUTE).toISOString());
  assert.equal(recentlyChanged(at(5 * DAY), future, NOW), true);
});

test("an unparseable timestamp is not marked rather than throwing", () => {
  assert.equal(recentlyChanged("", "", NOW), false);
  assert.equal(recentlyChanged(at(DAY), "not a date", NOW), false);
});

test("Croatian keeps its three plural forms", () => {
  // Guarding the rule the whole interface depends on, not just this feature.
  const DAYS: [string, string, string] = ["dan", "dana", "dana"];
  assert.equal(plural(1, DAYS), "dan");
  assert.equal(plural(3, DAYS), "dana");
  assert.equal(plural(5, DAYS), "dana");
  assert.equal(plural(11, DAYS), "dana");
  assert.equal(plural(21, DAYS), "dan");
  assert.equal(plural(22, DAYS), "dana");
  assert.equal(plural(112, DAYS), "dana");
});

test("timeAgo refuses a broken timestamp instead of printing NaN", () => {
  assert.equal(timeAgo("not a date"), "—");
});

test("an Instagram timestamp parses, colon in the offset or not", () => {
  // The real form, copied from a conversation payload. Several engines refuse
  // an offset without a colon, and the symptom is "—" where a time should be.
  const withoutColon = parsePb("2026-09-23T08:05:35+0000");
  assert.equal(withoutColon.toISOString(), "2026-09-23T08:05:35.000Z");
  assert.equal(
    parsePb("2026-09-23T08:05:35+02:00").toISOString(),
    "2026-09-23T06:05:35.000Z",
  );
  // A negative offset, and PocketBase's own space-separated form, still work.
  assert.equal(parsePb("2026-09-23T08:05:35-0300").toISOString(), "2026-09-23T11:05:35.000Z");
  assert.equal(parsePb("2026-09-23 08:05:35.123Z").toISOString(), "2026-09-23T08:05:35.123Z");
});
