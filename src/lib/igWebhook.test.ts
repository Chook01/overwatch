/**
 * The receiving address is public. These are the checks that keep it from
 * being a way in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { nudgesFrom, verifyChallenge, verifySignature } from "./igWebhook.ts";

const SECRET = "app_secret_abc";
const sign = (body: string, secret = SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

test("a body signed with the app secret is accepted", () => {
  const body = JSON.stringify({ object: "instagram", entry: [] });
  assert.equal(verifySignature(body, sign(body), SECRET), true);
});

test("a wrong secret, an altered body or no signature is refused", () => {
  const body = '{"object":"instagram"}';
  assert.equal(verifySignature(body, sign(body, "other"), SECRET), false);
  assert.equal(verifySignature(body + " ", sign(body), SECRET), false);
  assert.equal(verifySignature(body, null, SECRET), false);
  assert.equal(verifySignature(body, "sha256=zz", SECRET), false);
});

test("with no app secret saved, nothing can be verified, so nothing is accepted", () => {
  const body = "{}";
  assert.equal(verifySignature(body, sign(body, ""), ""), false);
});

test("Meta's challenge is answered only with the right token", () => {
  const ok = verifyChallenge(new URLSearchParams("hub.mode=subscribe&hub.verify_token=t0k3n&hub.challenge=42"), "t0k3n");
  assert.deepEqual(ok, { ok: true, challenge: "42" });
  assert.equal(verifyChallenge(new URLSearchParams("hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42"), "t0k3n").ok, false);
  assert.equal(verifyChallenge(new URLSearchParams("hub.mode=subscribe&hub.verify_token=&hub.challenge=42"), "").ok, false);
});

test("messages become nudges per account; read receipts and reactions do not", () => {
  const nudges = nudgesFrom({
    object: "instagram",
    entry: [{
      id: "1784",
      time: 1,
      messaging: [
        { sender: { id: "c" }, recipient: { id: "1784" }, timestamp: 100, message: { mid: "m1", text: "Pozdrav" } },
        { sender: { id: "1784" }, recipient: { id: "c" }, timestamp: 101, message: { mid: "m2", text: "Hvala", is_echo: true } },
        { sender: { id: "c" }, recipient: { id: "1784" }, timestamp: 102, read: { mid: "m2" } },
        { sender: { id: "c" }, recipient: { id: "1784" }, timestamp: 103, reaction: { mid: "m2", action: "react" } },
      ],
    }],
  });
  assert.deepEqual(nudges.map((n) => [n.accountId, n.echo, n.at]), [["1784", false, 100], ["1784", true, 101]]);
});

test("anything that is not an Instagram delivery yields nothing", () => {
  assert.deepEqual(nudgesFrom({ object: "page", entry: [{ id: "1", messaging: [{ message: {} }] }] }), []);
  assert.deepEqual(nudgesFrom(null), []);
  assert.deepEqual(nudgesFrom({ object: "instagram", entry: "x" }), []);
});
