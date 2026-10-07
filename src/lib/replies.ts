import { z } from "zod";

/**
 * Replying from Poruke: when Instagram allows it, and the saved answers.
 *
 * Pure, so the inbox, the settings page and the tests share one reading of
 * the rules.
 */

/** Instagram's standard messaging window. */
export const WINDOW_MS = 24 * 60 * 60 * 1000;

export type ReplyWindow =
  | { state: "open"; closesAt: number; msLeft: number }
  | { state: "closed"; closedAt: number }
  /** They have never written into this thread; there is nothing to answer. */
  | { state: "none" };

/**
 * Whether a reply can go out now.
 *
 * Counted from the customer's last message, not ours: a reply from the
 * workshop does not reopen the window, only the customer writing again does.
 * Dates come from Instagram as `2026-09-14T18:25:48+0000`, which Date.parse
 * reads as it stands.
 */
export function replyWindow(
  messages: { createdTime: string; fromUs: boolean }[],
  now = Date.now(),
): ReplyWindow {
  let last = -Infinity;
  for (const m of messages) {
    if (m.fromUs) continue;
    const t = Date.parse(m.createdTime.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
    if (Number.isFinite(t) && t > last) last = t;
  }
  if (last === -Infinity) return { state: "none" };
  const closesAt = last + WINDOW_MS;
  return closesAt > now
    ? { state: "open", closesAt, msLeft: closesAt - now }
    : { state: "closed", closedAt: closesAt };
}

/** "još 3 h" / "još 25 min", for the line above the reply box. */
export function timeLeftLabel(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `još ${minutes} min`;
  return `još ${Math.floor(minutes / 60)} h`;
}

export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/* -------------------------------------------------------- quick replies */

export const QuickReply = z.object({
  id: z.string().min(1).max(40),
  /** What the list shows: "Cijena dostave", "Hvala na narudžbi". */
  title: z.string().trim().min(1, "Upišite naziv.").max(60, "Naziv je predug."),
  text: z.string().trim().min(1, "Upišite tekst odgovora.").max(2_000, "Tekst je predug."),
});

export type QuickReply = z.infer<typeof QuickReply>;

export type QuickReplyResult = { ok: true; list: QuickReply[] } | { ok: false; error: string };

const MAX_REPLIES = 50;

/**
 * Add one, or replace the one with the same id. Checked here rather than in
 * the form, because Instagram's limit is on bytes and is easy to forget: a
 * saved answer too long to send would fail at the worst moment.
 */
export function upsertQuickReply(list: QuickReply[], input: unknown, maxBytes: number): QuickReplyResult {
  const parsed = QuickReply.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Neispravan odgovor." };
  const reply = parsed.data;
  if (utf8Bytes(reply.text) > maxBytes) {
    return { ok: false, error: `Tekst je predug za Instagram (najviše ${maxBytes} bajtova; č, ž i emoji broje se dvostruko i više).` };
  }

  const at = list.findIndex((r) => r.id === reply.id);
  if (at === -1) {
    if (list.length >= MAX_REPLIES) return { ok: false, error: `Najviše ${MAX_REPLIES} spremljenih odgovora.` };
    return { ok: true, list: [...list, reply] };
  }
  const next = [...list];
  next[at] = reply;
  return { ok: true, list: next };
}

export function removeQuickReply(list: QuickReply[], id: string): QuickReply[] {
  return list.filter((r) => r.id !== id);
}

/** Move one place up or down; the order is the order the inbox lists them in. */
export function moveQuickReply(list: QuickReply[], id: string, by: -1 | 1): QuickReply[] {
  const at = list.findIndex((r) => r.id === id);
  const to = at + by;
  if (at === -1 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

/**
 * Put a saved answer into the reply box. Into an empty box it is the whole
 * reply; after something already typed it goes on a new line, because the
 * usual case is "Pozdrav Ana," followed by the standard answer.
 */
export function insertQuickReply(current: string, text: string): string {
  const typed = current.replace(/\s+$/, "");
  return typed ? `${typed}\n${text}` : text;
}
