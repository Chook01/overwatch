"use client";

import { Fragment, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { LogEntry } from "@/lib/assistantStore";
import { formatDateTime } from "@/lib/date";
import {
  clearChat, decideChange, sendMessage, undoChangeAction,
  type ChangeView, type ChatState, type ChatView,
} from "./actions";

const EXAMPLES = [
  "Koliko dasaka za rezanje je trenutno na zalihi?",
  "Koji artikli nemaju cijenu?",
  "Pokaži naloge koji još nisu poslani",
  "Koji razgovori na Instagramu još nemaju nalog?",
  "Daske koje su prodane u trgovini, a još piše da su na zalihi",
];

const KIND_LABEL: Record<ChangeView["kind"], string> = {
  products: "Artikli u trgovini",
  orders: "Nalozi",
  newOrder: "Novi nalog",
  shopOrders: "Narudžbe u trgovini",
  igReply: "Odgovor na Instagramu",
};

export function Chat({
  initialView, initialLog, model,
}: {
  initialView: ChatView;
  initialLog: LogEntry[];
  model: string;
}) {
  const [view, setView] = useState(initialView);
  const [log, setLog] = useState(initialLog);
  const [draft, setDraft] = useState("");
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const [seconds, setSeconds] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  // A turn can take half a minute of lookups; a counting clock says it is working.
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view.items.length, pendingText]);

  function take(state: ChatState) {
    if (state.view) setView(state.view);
    if (state.log) setLog(state.log);
    setError(state.error ?? null);
  }

  function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setDraft("");
    setPendingText(message);
    setSeconds(0);
    startBusy(async () => {
      const state = await sendMessage(message);
      take(state);
      if (state.error && !state.view) setDraft(message);
      setPendingText(null);
    });
  }

  function act(work: () => Promise<ChatState>) {
    if (busy) return;
    setSeconds(0);
    startBusy(async () => take(await work()));
  }

  const empty = view.items.length === 0 && !pendingText;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <section className="flex h-[calc(100dvh-11rem)] min-h-[28rem] flex-col rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-2.5 dark:border-stone-700">
          <span className="truncate text-xs text-stone-400 dark:text-stone-500">
            {model ? `Model: ${model}` : "Model nije odabran"}
          </span>
          {view.items.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act(clearChat)}
              className="shrink-0 text-xs text-stone-500 hover:text-stone-900 disabled:opacity-50 dark:text-stone-400 dark:hover:text-stone-100"
            >
              Novi razgovor
            </button>
          )}
        </div>

        <div ref={scroller} className="flex-1 overflow-y-auto px-4 py-4">
          {empty ? (
            <div className="mx-auto flex max-w-lg flex-col gap-3 pt-6">
              <p className="text-sm text-stone-500 dark:text-stone-400">
                Asistent čita trgovinu i registar naloga. Kad nešto treba
                promijeniti, pokaže točno što i kako — i ne radi ništa dok ne
                kliknete <strong className="font-medium text-stone-700 dark:text-stone-200">Izvrši</strong>.
              </p>
              <div className="flex flex-col gap-1.5">
                {EXAMPLES.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => send(e)}
                    className="rounded-md border border-stone-200 px-3 py-2 text-left text-sm text-stone-700 hover:border-brass-400 hover:bg-brass-50 dark:border-stone-700 dark:text-stone-300 dark:hover:border-brass-600 dark:hover:bg-stone-800"
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ol className="flex flex-col gap-3">
              {view.items.map((item, i) => (
                <li key={i}>
                  {item.kind === "user" && <UserBubble text={item.text} />}
                  {item.kind === "assistant" && <AssistantText text={item.text} />}
                  {item.kind === "activity" && <Activity text={item.text} />}
                  {item.kind === "error" && (
                    <p className="text-sm text-red-700 dark:text-red-400">{item.text}</p>
                  )}
                  {item.kind === "change" && view.changes[item.changeId] && (
                    <ChangeCard
                      change={view.changes[item.changeId]}
                      busy={busy}
                      onApply={() => act(() => decideChange(item.changeId, "apply"))}
                      onReject={() => act(() => decideChange(item.changeId, "reject"))}
                      onUndo={() => act(() => undoChangeAction(item.changeId))}
                    />
                  )}
                </li>
              ))}
              {pendingText && (
                <li><UserBubble text={pendingText} /></li>
              )}
              {busy && (
                <li className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
                  <span className="size-1.5 animate-pulse rounded-full bg-brass-500" />
                  Radim… {seconds > 2 ? `${seconds} s` : ""}
                </li>
              )}
            </ol>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
          className="flex flex-col gap-2 border-t border-stone-200 p-3 dark:border-stone-700"
        >
          {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(draft);
                }
              }}
              rows={2}
              placeholder="npr. Označi dasku 48×21 kao prodanu"
              aria-label="Poruka asistentu"
              className="max-h-48 min-h-[2.75rem] flex-1 resize-y rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:ring-1 focus:ring-brass-600 focus:outline-none dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100"
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
            >
              Pošalji
            </button>
          </div>
          <p className="text-xs text-stone-400 dark:text-stone-500">
            Enter šalje, Shift+Enter novi red.
          </p>
        </form>
      </section>

      <ChangeLog log={log} />
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-lg bg-stone-100 px-3 py-2 text-sm whitespace-pre-wrap text-stone-900 dark:bg-stone-800 dark:text-stone-100">
        {text}
      </p>
    </div>
  );
}

function Activity({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-xs text-stone-400 dark:text-stone-500">
      <span className="size-1 shrink-0 rounded-full bg-stone-300 dark:bg-stone-600" />
      {text}
    </p>
  );
}

/** Bold and bullet lists — the two bits of Markdown models use constantly. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4
      ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
      : <Fragment key={i}>{part}</Fragment>,
  );
}

function AssistantText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) {
      blocks.push(
        <ul key={blocks.length} className="ml-4 list-disc space-y-0.5">
          {list.map((l, i) => <li key={i}>{inline(l)}</li>)}
        </ul>,
      );
      list = [];
    }
  };
  let table: string[][] = [];
  const flushTable = () => {
    if (!table.length) return;
    const [head, ...body] = table;
    blocks.push(
      <div key={blocks.length} className="overflow-x-auto">
        <table className="text-sm tabular-nums">
          <thead>
            <tr>
              {head.map((c, i) => (
                <th key={i} className="border-b border-stone-200 py-1 pr-4 text-left text-xs font-medium text-stone-500 dark:border-stone-700 dark:text-stone-400">
                  {inline(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, r) => (
              <tr key={r} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                {row.map((c, i) => <td key={i} className="py-1 pr-4 align-top">{inline(c)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
    table = [];
  };
  for (const line of text.split("\n")) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush();
      // The |---|---| line under the header carries no content.
      if (!/^\s*\|[\s:|-]+\|\s*$/.test(line)) {
        table.push(line.trim().slice(1, -1).split("|").map((c) => c.trim()));
      }
      continue;
    }
    flushTable();
    const bullet = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
    if (bullet) {
      list.push(bullet[1]);
      continue;
    }
    flush();
    if (line.trim()) {
      const heading = line.match(/^#{1,4}\s+(.*)$/);
      blocks.push(
        <p key={blocks.length} className={heading ? "font-semibold" : undefined}>
          {inline(heading ? heading[1] : line)}
        </p>,
      );
    }
  }
  flush();
  flushTable();
  return (
    <div className="flex max-w-[85%] flex-col gap-2 text-sm leading-relaxed text-stone-800 dark:text-stone-200">
      {blocks}
    </div>
  );
}

const STATUS_PILL: Record<ChangeView["status"], [string, string]> = {
  pending: ["Čeka potvrdu", "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"],
  applied: ["Izvršeno", "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"],
  rejected: ["Odbijeno", "border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300"],
  failed: ["Nije izvršeno", "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"],
  undone: ["Poništeno", "border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300"],
};

const COLLAPSED = 6;

function ChangeCard({
  change, busy, onApply, onReject, onUndo,
}: {
  change: ChangeView;
  busy: boolean;
  onApply: () => void;
  onReject: () => void;
  onUndo: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [label, pill] = STATUS_PILL[change.status];
  const items = showAll ? change.items : change.items.slice(0, COLLAPSED);
  const pending = change.status === "pending";
  const o = change.outcome;
  const u = change.undoOutcome;

  return (
    <article className={`rounded-lg border bg-white dark:bg-stone-900 ${pending ? "border-brass-400 dark:border-brass-600" : "border-stone-200 dark:border-stone-700"}`}>
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-200 px-4 py-3 dark:border-stone-700">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
            {KIND_LABEL[change.kind]} · {change.items.length} {change.items.length === 1 ? "stavka" : change.items.length < 5 ? "stavke" : "stavki"}
          </p>
          <h3 className="mt-0.5 text-sm font-medium text-balance text-stone-900 dark:text-stone-100">{change.summary}</h3>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${pill}`}>{label}</span>
      </header>

      {change.warning && pending && (
        <p className="border-b border-stone-200 bg-amber-50/60 px-4 py-2 text-xs text-amber-800 dark:border-stone-700 dark:bg-amber-950/20 dark:text-amber-300">
          {change.warning}
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <tbody>
            {items.map((item) => (
              <Fragment key={item.targetId + item.targetLabel}>
                <tr className="border-t border-stone-100 first:border-t-0 dark:border-stone-800">
                  <th colSpan={3} scope="rowgroup" className="px-4 pt-2.5 pb-1 text-left font-medium text-stone-800 dark:text-stone-200">
                    {item.targetLabel}
                    {item.state && item.state !== "done" && (
                      <span className="ml-2 text-xs font-normal text-red-700 dark:text-red-400">
                        {item.state === "skipped" ? "preskočeno" : "neuspjelo"}
                      </span>
                    )}
                  </th>
                </tr>
                {item.rows.map((row) => row.before === "" ? (
                  // Something new rather than a change — a message, a new
                  // order's field — has no before to strike through.
                  <tr key={row.field} className="align-top">
                    <td className="w-32 py-0.5 pl-4 text-xs text-stone-400 dark:text-stone-500">{row.label}</td>
                    <td colSpan={2} className="py-0.5 pr-4 whitespace-pre-wrap text-stone-900 dark:text-stone-100">{row.after}</td>
                  </tr>
                ) : (
                  <tr key={row.field} className="align-top">
                    <td className="w-32 py-0.5 pl-4 text-xs text-stone-400 dark:text-stone-500">{row.label}</td>
                    <td className="py-0.5 pr-2 text-stone-400 tabular-nums line-through decoration-stone-300 dark:text-stone-500 dark:decoration-stone-600">
                      {row.before}
                    </td>
                    <td className="py-0.5 pr-4 text-stone-900 tabular-nums dark:text-stone-100">
                      <span className="mr-1.5 text-stone-300 dark:text-stone-600" aria-hidden>→</span>
                      {row.after}
                    </td>
                  </tr>
                ))}
                <tr aria-hidden><td colSpan={3} className="h-1.5" /></tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {change.items.length > COLLAPSED && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="w-full border-t border-stone-100 px-4 py-2 text-left text-xs text-brass-700 hover:underline dark:border-stone-800 dark:text-brass-300"
        >
          {showAll ? "Prikaži manje" : `Prikaži sve (${change.items.length})`}
        </button>
      )}

      <footer className="flex flex-wrap items-center gap-3 border-t border-stone-200 px-4 py-3 dark:border-stone-700">
        {pending ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={onApply}
              className="rounded-md bg-brass-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
            >
              Izvrši
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onReject}
              className="rounded-md border border-stone-300 px-4 py-1.5 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              Odustani
            </button>
            <span className="text-xs text-stone-400 dark:text-stone-500">Ništa nije promijenjeno.</span>
          </>
        ) : (
          <div className="flex w-full flex-col gap-1.5 text-xs text-stone-500 dark:text-stone-400">
            {o && (
              <p>
                {change.resolvedAt && `${formatDateTime(change.resolvedAt)} · `}
                Upisano: {o.done}
                {o.skipped.length > 0 && ` · preskočeno: ${o.skipped.length}`}
                {o.failed.length > 0 && ` · neuspjelo: ${o.failed.length}`}
              </p>
            )}
            {[...(o?.skipped ?? []), ...(o?.failed ?? [])].map((s, i) => (
              <p key={i} className="text-red-700 dark:text-red-400">{s.label}: {s.reason}</p>
            ))}
            {u && (
              <p>
                Poništeno: {u.done}
                {u.skipped.length > 0 && ` · nije vraćeno (promijenjeno u međuvremenu): ${u.skipped.map((s) => s.label).join(", ")}`}
                {u.failed.length > 0 && ` · neuspjelo: ${u.failed.map((s) => s.label).join(", ")}`}
              </p>
            )}
            {change.status === "applied" && change.kind !== "newOrder" && change.kind !== "igReply" && (o?.done ?? 0) > 0 && (
              <div className="flex items-center gap-2 pt-1">
                {confirmUndo ? (
                  <>
                    <span>Vratiti prijašnje vrijednosti?</span>
                    <button type="button" disabled={busy} onClick={() => { setConfirmUndo(false); onUndo(); }}
                      className="font-medium text-red-700 hover:underline disabled:opacity-50 dark:text-red-400">
                      Da, poništi
                    </button>
                    <button type="button" onClick={() => setConfirmUndo(false)} className="hover:underline">Ne</button>
                  </>
                ) : (
                  <button type="button" disabled={busy} onClick={() => setConfirmUndo(true)}
                    className="text-brass-700 hover:underline disabled:opacity-50 dark:text-brass-300">
                    Poništi
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </footer>
    </article>
  );
}

function ChangeLog({ log }: { log: LogEntry[] }) {
  return (
    <aside className="flex flex-col gap-2 self-start rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900">
      <h2 className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
        Zadnje promjene
      </h2>
      {log.length === 0 ? (
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Ovdje će stajati svaka izvršena promjena — što, kada i tko.
        </p>
      ) : (
        <ol className="flex flex-col divide-y divide-stone-100 dark:divide-stone-800">
          {log.map((e, i) => (
            <li key={i} className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0">
              <span className="text-sm text-stone-800 dark:text-stone-200">
                {e.action === "undo" && <span className="text-stone-400 dark:text-stone-500">Poništeno: </span>}
                {e.summary}
              </span>
              <span className="text-xs text-stone-400 tabular-nums dark:text-stone-500">
                {formatDateTime(e.at)} · {e.by} · {e.done} upisano
                {e.skipped > 0 && `, ${e.skipped} preskočeno`}
                {e.failed > 0 && `, ${e.failed} neuspjelo`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
