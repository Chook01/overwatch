import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta's webhook deliveries for Instagram messages.
 *
 * The receiving address is public by necessity — Meta has to reach it — so
 * nothing in a delivery is trusted until its signature checks out. Meta signs
 * the raw body with the app secret (HMAC-SHA256, `X-Hub-Signature-256`); a
 * body without a valid signature is someone else's, and is dropped.
 *
 * Even a genuine delivery is used only as a nudge: "this account has news".
 * The inbox then asks Instagram itself what changed, through the same calls
 * it always makes. The payload's text never reaches the screen, so a forged
 * or malformed event can at worst cause one extra refresh.
 */

/** Whether the signature header matches the body under the app secret. */
export function verifySignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!secret || !header) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const given = Buffer.from(match[1], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Meta's one-time check that the address belongs to whoever set it up. */
export function verifyChallenge(
  params: URLSearchParams,
  token: string,
): { ok: true; challenge: string } | { ok: false } {
  if (!token) return { ok: false };
  if (params.get("hub.mode") !== "subscribe") return { ok: false };
  const given = params.get("hub.verify_token") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false };
  return { ok: true, challenge: params.get("hub.challenge") ?? "" };
}

export interface InboxNudge {
  /** The professional account the event is for — our own user id. */
  accountId: string;
  /** A message we sent (from the phone, or from here) rather than received. */
  echo: boolean;
  at: number;
}

/**
 * The accounts a delivery concerns. Meta batches: one delivery can carry
 * several entries, each with several messaging events, and also reactions
 * and read receipts, which change nothing worth refreshing for.
 */
export function nudgesFrom(body: unknown): InboxNudge[] {
  const root = (body ?? {}) as { object?: unknown; entry?: unknown };
  if (root.object !== "instagram" || !Array.isArray(root.entry)) return [];

  const out: InboxNudge[] = [];
  for (const entry of root.entry) {
    const e = (entry ?? {}) as { id?: unknown; time?: unknown; messaging?: unknown };
    const accountId = String(e.id ?? "");
    if (!accountId || !Array.isArray(e.messaging)) continue;
    for (const event of e.messaging) {
      const ev = (event ?? {}) as { message?: { is_echo?: unknown; is_deleted?: unknown }; timestamp?: unknown };
      if (!ev.message) continue;
      out.push({
        accountId,
        echo: ev.message.is_echo === true,
        at: Number(ev.timestamp) || Number(e.time) || Date.now(),
      });
    }
  }
  return out;
}
