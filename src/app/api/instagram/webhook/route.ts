import { nudgesFrom, verifyChallenge, verifySignature } from "@/lib/igWebhook";
import { noteWebhook, publishInbox } from "@/lib/inboxEvents";
import { readAccounts } from "@/lib/instagramAccounts";
import { readSettings } from "@/lib/settings";

/**
 * Where Meta delivers Instagram message events.
 *
 * Public — Meta has no session — so the GET answers only the verify token
 * GEMA generated, and every POST must carry Meta's signature made with the
 * app secret. A delivery that passes is turned into a nudge for the open
 * inboxes; its content is not used.
 */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const settings = await readSettings();
  const result = verifyChallenge(new URL(request.url).searchParams, settings.igWebhookToken);
  if (!result.ok) return new Response("Forbidden", { status: 403 });
  return new Response(result.challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: Request) {
  // Read as text, not JSON: the signature is over the exact bytes Meta sent,
  // and a parse-and-reserialise would change them.
  const raw = await request.text();
  const settings = await readSettings();

  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), settings.igAppSecret)) {
    await noteWebhook("rejected").catch(() => {});
    return new Response("Invalid signature", { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const nudges = nudgesFrom(body);
  if (nudges.length > 0) {
    const accounts = await readAccounts();
    const byId = new Map(accounts.map((a) => [a.userId, a.username]));
    const names = [...new Set(nudges.map((n) => byId.get(n.accountId)).filter((n): n is string => Boolean(n)))];
    if (names.length > 0) publishInbox({ accounts: names, at: new Date().toISOString() });
  }
  await noteWebhook("accepted").catch(() => {});

  // Answered quickly and always 200 once genuine: Meta retries anything else
  // and, after enough failures, switches the subscription off.
  return new Response("OK", { status: 200 });
}
