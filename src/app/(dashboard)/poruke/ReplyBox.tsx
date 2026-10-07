"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/lib/date";
import {
  insertQuickReply, replyWindow, timeLeftLabel, utf8Bytes, type QuickReply,
} from "@/lib/replies";

/** Mirrors MAX_MESSAGE_BYTES in lib/instagram, which is server-side. */
const MAX_BYTES = 1000;

/**
 * The reply box under an open conversation.
 *
 * Ctrl+Enter sends, Enter is a new line: a message to a customer is not a
 * search box, and an address or a price list typed over several lines should
 * not leave half-finished because a line ended.
 *
 * Saved answers go into the box rather than straight out, so "Pozdrav Ana,"
 * can go in front and the price can be changed before anything is sent.
 */
export function ReplyBox({
  messages, quickReplies, value, onChange, onSend, sending, error,
}: {
  messages: { createdTime: string; fromUs: boolean }[];
  quickReplies: QuickReply[];
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  error: string | null;
}) {
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // A menu that stays open after a click elsewhere reads as stuck.
  useEffect(() => {
    if (!picking) return;
    const close = (e: MouseEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) setPicking(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPicking(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [picking]);

  // Ticks once a minute: the inbox is left open for hours, and a window that
  // closed at 14:05 must not still offer to send at 16:00.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const win = replyWindow(messages, now);
  const bytes = utf8Bytes(value.trim());
  const tooLong = bytes > MAX_BYTES;
  const closed = win.state === "closed";
  const canSend = !closed && !sending && value.trim() !== "" && !tooLong;

  const shown = filter.trim()
    ? quickReplies.filter((r) =>
        `${r.title} ${r.text}`.toLowerCase().includes(filter.trim().toLowerCase()))
    : quickReplies;

  function choose(reply: QuickReply) {
    onChange(insertQuickReply(value, reply.text));
    setPicking(false);
    setFilter("");
    // Back to the box with the cursor at the end, ready to adjust and send.
    requestAnimationFrame(() => {
      const el = box.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }

  if (win.state === "closed") {
    return (
      <div className="border-t border-stone-200 px-3 py-3 text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
        Kupac je zadnji pisao prije više od 24 sata (prozor se zatvorio{" "}
        {formatDateTime(new Date(win.closedAt).toISOString())}). Instagram tada
        ne dopušta odgovor iz drugih aplikacija — odgovorite iz Instagrama ili
        pričekajte da kupac ponovno napiše.
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSend();
      }}
      className="flex flex-col gap-2 border-t border-stone-200 p-3 dark:border-stone-700"
    >
      <div className="relative flex items-center gap-3 text-xs text-stone-500 dark:text-stone-400">
        <div ref={menu} className="relative">
          <button
            type="button"
            onClick={() => setPicking((v) => !v)}
            aria-expanded={picking}
            aria-haspopup="listbox"
            className="rounded-md border border-stone-300 px-2.5 py-1 text-xs text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Brzi odgovori{quickReplies.length > 0 && ` (${quickReplies.length})`}
          </button>

          {picking && (
            <div className="absolute bottom-full left-0 z-20 mb-2 flex max-h-80 w-[min(22rem,80vw)] flex-col overflow-hidden rounded-lg border border-stone-200 bg-white shadow-lg dark:border-stone-700 dark:bg-stone-900">
              {quickReplies.length === 0 ? (
                <p className="p-3 text-sm text-stone-500 dark:text-stone-400">
                  Još nema spremljenih odgovora.
                </p>
              ) : (
                <>
                  {quickReplies.length > 6 && (
                    <input
                      autoFocus
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      placeholder="Traži…"
                      aria-label="Traži odgovor"
                      className="border-b border-stone-200 bg-transparent px-3 py-2 text-sm focus:outline-none dark:border-stone-700"
                    />
                  )}
                  <ul role="listbox" className="overflow-y-auto">
                    {shown.map((reply) => (
                      <li key={reply.id}>
                        <button
                          type="button"
                          onClick={() => choose(reply)}
                          className="flex w-full flex-col gap-0.5 border-b border-stone-100 px-3 py-2 text-left last:border-0 hover:bg-brass-50 focus:bg-brass-50 focus:outline-none dark:border-stone-800 dark:hover:bg-stone-800 dark:focus:bg-stone-800"
                        >
                          <span className="text-sm font-medium text-stone-900 dark:text-stone-100">{reply.title}</span>
                          <span className="line-clamp-2 text-xs text-stone-500 dark:text-stone-400">{reply.text}</span>
                        </button>
                      </li>
                    ))}
                    {shown.length === 0 && (
                      <li className="p-3 text-sm text-stone-500 dark:text-stone-400">Ništa ne odgovara.</li>
                    )}
                  </ul>
                </>
              )}
              <Link
                href="/postavke?odjeljak=poruke"
                className="border-t border-stone-200 px-3 py-2 text-xs text-brass-700 hover:underline dark:border-stone-700 dark:text-brass-300"
              >
                Uredi odgovore u Postavkama
              </Link>
            </div>
          )}
        </div>

        {win.state === "open" && win.msLeft < 6 * 3600_000 && (
          <span className="text-amber-700 dark:text-amber-400">
            Za odgovor {timeLeftLabel(win.msLeft)}
          </span>
        )}
        <span className={`ml-auto tabular-nums ${tooLong ? "text-red-700 dark:text-red-400" : bytes > MAX_BYTES * 0.8 ? "" : "invisible"}`}>
          {bytes}/{MAX_BYTES}
        </span>
      </div>

      <div className="flex items-end gap-2">
        <textarea
          ref={box}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              if (canSend) onSend();
            }
          }}
          rows={2}
          placeholder={win.state === "none" ? "Kupac još nije pisao u ovaj razgovor." : "Odgovor…"}
          disabled={win.state === "none"}
          aria-label="Odgovor"
          className="max-h-48 min-h-[2.75rem] flex-1 resize-y rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:ring-1 focus:ring-brass-600 focus:outline-none disabled:opacity-60 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
        >
          {sending ? "Šaljem…" : "Pošalji"}
        </button>
      </div>

      {error ? (
        <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
      ) : (
        <p className="text-xs text-stone-400 dark:text-stone-500">Ctrl+Enter šalje.</p>
      )}
    </form>
  );
}
