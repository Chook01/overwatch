/**
 * Token lifetime, which is the part of the Instagram integration that fails
 * silently.
 *
 * A long-lived token lasts 60 days and can only be refreshed while it is still
 * alive. Miss the window and the connection dies with no error anywhere —
 * messages simply stop arriving — and the only way back is generating a new
 * token by hand in the Meta dashboard. So the arithmetic deciding when to
 * refresh is worth pinning down.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { daysLeft, shouldRefresh } from "./instagram.ts";

const NOW = Date.parse("2026-09-23T12:00:00.000Z");
const inDays = (n: number) => new Date(NOW + n * 86_400_000).toISOString();
const agoDays = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

test("days left is counted from the stored expiry", () => {
  assert.equal(daysLeft(inDays(60), NOW), 60);
  assert.equal(daysLeft(inDays(0.5), NOW), 0);
  assert.equal(daysLeft(agoDays(3), NOW), -3);
});

test("an unknown or unparseable expiry counts as unknown, not as zero", () => {
  // Zero would read as "expires today" and trigger a pointless refresh storm.
  assert.equal(daysLeft(null, NOW), null);
  assert.equal(daysLeft("not a date", NOW), null);
});

test("a token with plenty of life is left alone", () => {
  assert.equal(
    shouldRefresh({ expiresAt: inDays(45), connectedAt: agoDays(15) }, NOW),
    false,
  );
});

test("a token inside the last ten days is refreshed", () => {
  assert.equal(
    shouldRefresh({ expiresAt: inDays(9), connectedAt: agoDays(51) }, NOW),
    true,
  );
});

test("a token connected in the last day is never refreshed", () => {
  // Meta refuses to refresh a token younger than 24 hours, so trying would
  // spend a call to be told no.
  assert.equal(
    shouldRefresh({ expiresAt: inDays(5), connectedAt: agoDays(0.5) }, NOW),
    false,
  );
});

test("an already-dead token is not refreshed", () => {
  // Refreshing needs a live token. Once it has lapsed the only way back is a
  // new one from the dashboard, and retrying forever would hide that.
  assert.equal(
    shouldRefresh({ expiresAt: agoDays(1), connectedAt: agoDays(61) }, NOW),
    false,
  );
});

test("an unknown expiry is retried once the token is old enough", () => {
  // This is where a token lands when Meta would not say how long it has;
  // a successful refresh is also how the expiry is finally learned.
  assert.equal(
    shouldRefresh({ expiresAt: null, connectedAt: agoDays(3) }, NOW),
    true,
  );
  assert.equal(
    shouldRefresh({ expiresAt: null, connectedAt: agoDays(0.2) }, NOW),
    false,
  );
});

test("a malformed connection date does not trigger a refresh", () => {
  assert.equal(shouldRefresh({ expiresAt: inDays(2), connectedAt: "" }, NOW), false);
});
