"use server";

import { auth } from "@/auth";
import {
  AssistantError, applyChange, outcomeNote, runTurn, undoChange, type Context,
} from "@/lib/assistant";
import type { PendingChange } from "@/lib/assistantPlan";
import {
  appendLog, emptyConversation, readConversation, readLog, writeConversation,
  type ChatItem, type Conversation, type LogEntry,
} from "@/lib/assistantStore";
import { readAccounts } from "@/lib/instagramAccounts";
import { readSettings } from "@/lib/settings";

/** A change as the page sees it: the rows, not the payloads behind them. */
export interface ChangeView {
  id: string;
  kind: PendingChange["kind"];
  summary: string;
  warning?: string;
  status: PendingChange["status"];
  createdAt: string;
  resolvedAt?: string;
  outcome?: PendingChange["outcome"];
  undoOutcome?: PendingChange["undoOutcome"];
  items: { targetId: string; targetLabel: string; rows: PendingChange["items"][number]["rows"]; state?: string }[];
}

export interface ChatView {
  items: ChatItem[];
  changes: Record<string, ChangeView>;
}

export type ChatState = { view?: ChatView; log?: LogEntry[]; error?: string };

function toView(c: Conversation): ChatView {
  const changes: Record<string, ChangeView> = {};
  for (const [id, ch] of Object.entries(c.changes)) {
    changes[id] = {
      id: ch.id,
      kind: ch.kind,
      summary: ch.summary,
      warning: ch.warning,
      status: ch.status,
      createdAt: ch.createdAt,
      resolvedAt: ch.resolvedAt,
      outcome: ch.outcome,
      undoOutcome: ch.undoOutcome,
      items: ch.items.map(({ targetId, targetLabel, rows, state }) => ({ targetId, targetLabel, rows, state })),
    };
  }
  return { items: c.items, changes };
}

async function context(): Promise<{ ctx: Context; name: string } | { error: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  const settings = await readSettings();
  if (settings.disabledFeatures.includes("asistent")) return { error: "Asistent je isključen u Postavkama." };
  if (!settings.apiKey) return { error: "Nije postavljen API ključ (Postavke → AI servis)." };
  if (!settings.assistantModel) return { error: "Nije odabran model asistenta (Postavke → Asistent)." };
  // Instagram only when Poruke is on: switching the inbox off should take the
  // assistant's access to it with it.
  const igAccounts = settings.disabledFeatures.includes("poruke") ? [] : await readAccounts();
  return {
    ctx: { settings, token: session.user.pbToken, userId: session.user.id, igAccounts },
    name: session.user.name || session.user.username,
  };
}

export async function loadChat(): Promise<ChatState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  return { view: toView(await readConversation(session.user.id)), log: (await readLog()).slice(0, 30) };
}

export async function sendMessage(text: string): Promise<ChatState> {
  const message = text.trim();
  if (!message) return { error: "Poruka je prazna." };
  if (message.length > 8_000) return { error: "Poruka je preduga." };

  const c = await context();
  if ("error" in c) return { error: c.error };

  const conv = await readConversation(c.ctx.userId);
  let error: string | undefined;
  try {
    await runTurn(conv, message, c.ctx);
  } catch (e) {
    // Whatever happened before the failure — lookups, a proposal — is kept.
    error = e instanceof AssistantError ? e.message : "Asistent nije odgovorio.";
    conv.items.push({ kind: "error", text: error, at: new Date().toISOString() });
    // A turn that broke off after the model asked for tools leaves calls
    // without results, which the next request would be refused for.
    repairDanglingCalls(conv);
  }
  await writeConversation(c.ctx.userId, conv);
  return { view: toView(conv) };
}

function repairDanglingCalls(conv: Conversation) {
  const answered = new Set(conv.messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id));
  for (const m of [...conv.messages]) {
    for (const call of m.tool_calls ?? []) {
      if (!answered.has(call.id)) {
        conv.messages.push({ role: "tool", tool_call_id: call.id, content: "Error: interrupted." });
      }
    }
  }
}

export async function decideChange(id: string, decision: "apply" | "reject"): Promise<ChatState> {
  const c = await context();
  if ("error" in c) return { error: c.error };

  const conv = await readConversation(c.ctx.userId);
  const change = conv.changes[id];
  if (!change) return { error: "Prijedlog nije pronađen." };
  if (change.status !== "pending") return { error: "O ovom prijedlogu je već odlučeno.", view: toView(conv) };

  const at = new Date().toISOString();
  if (decision === "reject") {
    change.status = "rejected";
    change.resolvedAt = at;
    conv.messages.push({ role: "user", content: outcomeNote(change, "reject") });
    await writeConversation(c.ctx.userId, conv);
    return { view: toView(conv) };
  }

  // Claimed before the write starts, so a double click cannot send it twice.
  change.status = "applied";
  change.resolvedAt = at;
  await writeConversation(c.ctx.userId, conv);

  try {
    const outcome = await applyChange(change, c.ctx);
    change.outcome = outcome;
    if (outcome.done === 0) change.status = "failed";
    conv.messages.push({ role: "user", content: outcomeNote(change, "apply", outcome) });
    await appendLog({
      changeId: change.id, action: "apply", kind: change.kind, summary: change.summary, by: c.name, at,
      items: change.items.filter((i) => i.state === "done").map(({ targetId, targetLabel, rows }) => ({ targetId, targetLabel, rows })),
      done: outcome.done, skipped: outcome.skipped.length, failed: outcome.failed.length,
    });
  } catch (e) {
    change.status = "failed";
    change.outcome = { done: 0, skipped: [], failed: [{ label: "Cijeli prijedlog", reason: e instanceof Error ? e.message : "greška" }] };
    conv.messages.push({ role: "user", content: outcomeNote(change, "apply", change.outcome) });
  }
  await writeConversation(c.ctx.userId, conv);
  return { view: toView(conv), log: (await readLog()).slice(0, 30) };
}

export async function undoChangeAction(id: string): Promise<ChatState> {
  const c = await context();
  if ("error" in c) return { error: c.error };

  const conv = await readConversation(c.ctx.userId);
  const change = conv.changes[id];
  if (!change || change.status !== "applied") return { error: "Ova se promjena ne može poništiti." };
  if (change.kind === "newOrder") return { error: "Novi nalog se briše u Nalozima." };
  if (change.kind === "igReply") return { error: "Poslana poruka se ne može povući." };

  const at = new Date().toISOString();
  try {
    const outcome = await undoChange(change, c.ctx);
    change.undoOutcome = outcome;
    if (outcome.done > 0) change.status = "undone";
    conv.messages.push({ role: "user", content: outcomeNote(change, "undo", outcome) });
    await appendLog({
      changeId: change.id, action: "undo", kind: change.kind, summary: change.summary, by: c.name, at,
      items: change.items.map(({ targetId, targetLabel, rows }) => ({
        targetId, targetLabel, rows: rows.map((r) => ({ ...r, before: r.after, after: r.before })),
      })),
      done: outcome.done, skipped: outcome.skipped.length, failed: outcome.failed.length,
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Poništavanje nije uspjelo.", view: toView(conv) };
  }
  await writeConversation(c.ctx.userId, conv);
  return { view: toView(conv), log: (await readLog()).slice(0, 30) };
}

export async function clearChat(): Promise<ChatState> {
  const session = await auth();
  if (!session?.user) return { error: "Niste prijavljeni." };
  const fresh = emptyConversation();
  await writeConversation(session.user.id, fresh);
  return { view: toView(fresh) };
}
