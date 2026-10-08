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
import {
  daysLeft, isPubliclyFetchable, shouldRefresh, threadText,
} from "./instagram.ts";
import { locationForAccount } from "./igLinks.ts";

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

test("a token inside the last twenty days is refreshed", () => {
  assert.equal(
    shouldRefresh({ expiresAt: inDays(19), connectedAt: agoDays(41) }, NOW),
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

test("a thread reads as a transcript with both sides labelled", () => {
  // Our own replies are kept on purpose: half the agreement lives there. A
  // price quoted by the workshop and accepted with "moze" appears nowhere
  // else, and the extractor needs both halves to find it.
  const text = threadText(
    [
      { id: "1", createdTime: "", fromId: "them", fromUsername: "ana", text: "Pozdrav, koliko košta daska?", attachments: [], unsupported: false },
      { id: "2", createdTime: "", fromId: "us", fromUsername: "graver.elite", text: "45 KM", attachments: [], unsupported: false },
      { id: "3", createdTime: "", fromId: "them", fromUsername: "ana", text: "Moze", attachments: [], unsupported: false },
    ],
    "us",
    "ana",
  );
  assert.equal(text, "ana: Pozdrav, koliko košta daska?\nMi: 45 KM\nana: Moze");
});

test("an attachment with no caption is marked, not dropped", () => {
  // A gap changes how the rest reads: "ovako" after a photo means nothing
  // without knowing a photo was there.
  const text = threadText(
    [
      { id: "1", createdTime: "", fromId: "them", fromUsername: "ana", text: "   ", attachments: [], unsupported: false },
      { id: "2", createdTime: "", fromId: "them", fromUsername: "ana", text: "ovako", attachments: [], unsupported: false },
    ],
    "us",
    "ana",
  );
  assert.equal(text, "ana: (slika ili privitak)\nana: ovako");
});

test("a sender with no known name still gets a label", () => {
  const text = threadText(
    [{ id: "1", createdTime: "", fromId: "them", fromUsername: "", text: "bok", attachments: [], unsupported: false }],
    "us",
    "",
  );
  assert.equal(text, "Kupac: bok");
});

test("a thread knows which channel its order belongs to", () => {
  // Typed by hand until now. Both spellings appear because the handle uses a
  // dot and the tracker column uses an underscore.
  assert.equal(locationForAccount("graver.elite"), "graver_elite");
  assert.equal(locationForAccount("@Graver.Elite"), "graver_elite");
  assert.equal(locationForAccount("daske_za_rezanje"), "daske_za_rezanje");
});

test("an account the tracker has no column for is not guessed into one", () => {
  // Better an order marked unknown than one filed under the wrong channel,
  // which is the number the statistics page reports on.
  assert.equal(locationForAccount("some.other.shop"), "unknown");
  assert.equal(locationForAccount(""), "unknown");
});

test("an address Instagram could not reach is refused before a post is staged", () => {
  // Publishing hands Meta a url and Meta downloads it. A loopback or private
  // address resolves here and nowhere else, and the failure comes back as a
  // download error that says nothing about why.
  for (const bad of [
    "http://127.0.0.1:8090/api/files/x/y/z.jpg",
    "http://localhost:8090/a.jpg",
    "https://pb.local/a.jpg",
    "http://192.168.1.14/a.jpg",
    "http://10.0.0.5/a.jpg",
    "http://172.16.0.9/a.jpg",
    "http://169.254.169.254/a.jpg",
    "not a url",
    "file:///etc/passwd",
  ]) {
    assert.equal(isPubliclyFetchable(bad), false, bad);
  }
});

test("a real public address is allowed", () => {
  assert.equal(isPubliclyFetchable("https://order-api.graver-elite.com/api/files/a/b/c.webp"), true);
  assert.equal(isPubliclyFetchable("https://graver-elite.com/x.jpg"), true);
  // 172.32 is outside the private range and must not be caught by the 172. test.
  assert.equal(isPubliclyFetchable("https://172.32.0.1/a.jpg"), true);
});

test("a token refreshed in the last day is not refreshed again", () => {
  // The daily check and every inbox load both ask; one call a day is enough,
  // and an unknown expiry would otherwise be retried on every page load.
  assert.equal(
    shouldRefresh({ expiresAt: null, connectedAt: agoDays(30), refreshedAt: agoDays(0.5) }, NOW),
    false,
  );
  assert.equal(
    shouldRefresh({ expiresAt: inDays(5), connectedAt: agoDays(55), refreshedAt: agoDays(2) }, NOW),
    true,
  );
});
