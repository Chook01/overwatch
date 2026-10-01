import { promises as fs } from "node:fs";
import path from "node:path";
import type { ChatMessage, PendingChange, PlanItem } from "./assistantPlan";

/**
 * Where the assistant keeps its conversations and its record of changes.
 *
 * Files next to the app, like the settings: a conversation holds customer
 * names and addresses read out of orders, and PocketBase is shared with the
 * phone app. One conversation per account, so two people using GEMA at once
 * do not answer each other's questions.
 *
 * Proposed changes live inside the conversation that made them. Izvrši sends
 * only an id, and the change it names is read back from here — the browser
 * never gets to say what is written.
 */

/** What the page draws. Kept apart from the model's messages, which carry tool plumbing. */
export type ChatItem =
  | { kind: "user"; text: string; at: string }
  | { kind: "assistant"; text: string; at: string }
  | { kind: "activity"; text: string; at: string }
  | { kind: "change"; changeId: string; at: string }
  | { kind: "error"; text: string; at: string };

export interface Conversation {
  messages: ChatMessage[];
  items: ChatItem[];
  changes: Record<string, PendingChange>;
  updatedAt: string;
}

const DIR = path.join(process.cwd(), "data", "assistant");

function fileFor(userId: string): string {
  // The id is PocketBase's, but it still names a file: nothing but letters and digits.
  return path.join(DIR, `${userId.replace(/[^a-zA-Z0-9]/g, "") || "anon"}.json`);
}

export function emptyConversation(): Conversation {
  return { messages: [], items: [], changes: {}, updatedAt: new Date().toISOString() };
}

export async function readConversation(userId: string): Promise<Conversation> {
  try {
    const raw = JSON.parse(await fs.readFile(fileFor(userId), "utf8"));
    return {
      messages: Array.isArray(raw.messages) ? raw.messages : [],
      items: Array.isArray(raw.items) ? raw.items : [],
      changes: raw.changes && typeof raw.changes === "object" ? raw.changes : {},
      updatedAt: String(raw.updatedAt ?? ""),
    };
  } catch {
    return emptyConversation();
  }
}

async function writeAtomic(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  // 0600: customer names, phones and addresses pass through here.
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await fs.rename(tmp, file);
}

export async function writeConversation(userId: string, c: Conversation): Promise<void> {
  await writeAtomic(fileFor(userId), { ...c, updatedAt: new Date().toISOString() });
}

/* ---------------------------------------------------------------- log */

export interface LogEntry {
  changeId: string;
  /** "apply" or "undo". */
  action: "apply" | "undo";
  kind: PendingChange["kind"];
  summary: string;
  by: string;
  at: string;
  items: Pick<PlanItem, "targetId" | "targetLabel" | "rows">[];
  done: number;
  skipped: number;
  failed: number;
}

const LOG = path.join(DIR, "log.json");

export async function readLog(): Promise<LogEntry[]> {
  try {
    const raw = JSON.parse(await fs.readFile(LOG, "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * Every executed change, newest first. The conversation can be cleared; this
 * cannot from the screen, because it is the answer to "what changed the
 * price of that board last week".
 */
export async function appendLog(entry: LogEntry): Promise<void> {
  const all = await readLog();
  all.unshift(entry);
  await writeAtomic(LOG, all.slice(0, 2_000));
}
