"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDateTime, timeAgo } from "@/lib/date";
import {
  listThreads, orderFromThread, readThread,
  type ThreadsState, type ThreadView,
} from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const primary =
  "rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950";
const secondary =
  "rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800";

export function MessagesScreen({ initial }: { initial: ThreadsState }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<{ thread: ThreadView; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [checks, setChecks] = useState(0);

  async function refresh() {
    setBusy("refresh");
    const next = await listThreads();
    setBusy(null);
    setState(next);
    // A check that finds nothing looks identical to one that never ran, which
    // reads as a dead button. Say when it last ran, and how many times.
    setChecks((n) => n + 1);
  }

  async function show(thread: ThreadView) {
    setBusy(thread.conversationId);
    const result = await readThread(thread.conversationId, thread.account);
    setBusy(null);
    if (result.error || result.text === undefined) {
      setNote(result.error ?? "Razgovor nije dohvaćen.");
      return;
    }
    setNote(null);
    setOpen({ thread, text: result.text });
  }

  async function create(thread: ThreadView) {
    setBusy(thread.conversationId);
    const result = await orderFromThread(thread.conversationId, thread.account);
    setBusy(null);
    if (result.error) {
      setNote(result.error);
      return;
    }
    setNote(null);
    setOpen(null);
    setState(await listThreads());
  }

  if (state.needsAccount) {
    return (
      <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
        Nije povezan nijedan Instagram račun. Otvorite Postavke → Instagram.
      </p>
    );
  }

  if (state.noAccess) {
    return (
      <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
        <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-300">
          Instagram ne vraća nijedan razgovor
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-amber-900/90 dark:text-amber-300/90">
          Veza radi, ali popis je prazan — to je uobičajeni znak da na samom
          Instagram računu nije uključen pristup porukama. U aplikaciji
          Instagram, na tom računu:{" "}
          <strong>Postavke i privatnost → Poruke i odgovori na priče →
          Povezani alati</strong>, pa uključite{" "}
          <strong>Dopusti pristup porukama</strong>.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={refresh} disabled={busy !== null} className={secondary}>
            {busy ? "Provjeravam…" : "Provjeri ponovno"}
          </button>
          {checks > 0 && state.checkedAt && (
            <span className="text-xs text-amber-900/80 dark:text-amber-300/80">
              Provjereno u {formatDateTime(state.checkedAt)} — Instagram i dalje
              ne vraća nijedan razgovor.
            </span>
          )}
        </div>
      </section>
    );
  }

  if (state.error) {
    return (
      <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        {state.error}
      </p>
    );
  }

  const threads = state.threads ?? [];
  const fresh = threads.filter((t) => !t.linked).length;

  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <div>
          <div className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
            Razgovora
          </div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{threads.length}</div>
        </div>
        <div>
          <div className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
            Bez naloga
          </div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{fresh}</div>
        </div>
        <button type="button" onClick={refresh} disabled={busy !== null} className={`${secondary} ml-auto`}>
          {busy === "refresh" ? "Osvježavam…" : "Osvježi"}
        </button>
      </section>

      {note && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {note}
        </p>
      )}

      {threads.length === 0 ? (
        <p className={`${card} text-center text-sm text-stone-500 dark:text-stone-400`}>
          Nema razgovora.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {threads.map((thread) => (
            <li key={thread.conversationId} className={`${card} flex flex-wrap items-center gap-x-3 gap-y-2`}>
              <span className="font-medium">@{thread.who}</span>
              <span className="text-xs text-stone-500 dark:text-stone-400">
                {thread.account} · {timeAgo(thread.updatedTime)}
              </span>

              {thread.linked ? (
                <span className="ml-auto flex items-center gap-3">
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    Nalog napravljen
                  </span>
                  {thread.orderId && (
                    <Link
                      href={`/nalozi/${thread.orderId}`}
                      className="text-sm text-brass-700 hover:underline dark:text-brass-300"
                    >
                      Otvori nalog
                    </Link>
                  )}
                </span>
              ) : (
                <span className="ml-auto flex gap-2">
                  <button type="button" onClick={() => show(thread)}
                    disabled={busy !== null} className={secondary}>
                    {busy === thread.conversationId ? "…" : "Pročitaj"}
                  </button>
                  <button type="button" onClick={() => create(thread)}
                    disabled={busy !== null} className={primary}>
                    Napravi nalog
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Razgovor s ${open.thread.who}`}
          onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}
          className="fixed inset-0 z-50 grid place-items-center bg-stone-950/70 p-4"
        >
          <div className="flex max-h-[90vh] w-[min(92vw,720px)] flex-col rounded-lg bg-white p-4 dark:bg-stone-900">
            <h2 className="mb-3 text-sm font-semibold">@{open.thread.who}</h2>
            <p className="min-h-0 flex-1 overflow-auto rounded-md border border-stone-200 bg-stone-50 p-3 text-sm leading-relaxed whitespace-pre-line dark:border-stone-700 dark:bg-stone-950">
              {open.text}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => create(open.thread)}
                disabled={busy !== null} className={primary}>
                {busy ? "Radim…" : "Napravi nalog"}
              </button>
              <button type="button" onClick={() => setOpen(null)} className={secondary}>
                Zatvori
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
