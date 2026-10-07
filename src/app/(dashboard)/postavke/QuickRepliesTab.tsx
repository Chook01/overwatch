"use client";

import { useState, useTransition } from "react";
import { utf8Bytes, type QuickReply } from "@/lib/replies";
import {
  deleteQuickReply, reorderQuickReply, saveQuickReply, type QuickRepliesState,
} from "./actions";

const MAX_BYTES = 1000;

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const field =
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const small =
  "rounded px-1.5 py-0.5 text-xs text-stone-500 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-30 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100";

const EXAMPLES: Omit<QuickReply, "id">[] = [
  { title: "Hvala na upitu", text: "Pozdrav, hvala na upitu! Javit ćemo se s cijenom i rokom izrade." },
  { title: "Podaci za dostavu", text: "Za slanje nam trebaju ime i prezime, adresa, poštanski broj, grad i broj telefona." },
  { title: "Paket poslan", text: "Vaš paket je poslan. Broj pošiljke: " },
];

/**
 * Saved answers: a list edited in place, one change saved at a time.
 *
 * Not a form with a Save button at the bottom like the other sections —
 * each add, edit, removal or move is written immediately, so leaving the
 * page halfway through never loses the three answers already typed.
 */
export function QuickRepliesTab({ initial }: { initial: QuickReply[] }) {
  const [list, setList] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const bytes = utf8Bytes(text.trim());

  function take(result: QuickRepliesState) {
    if (result.list) setList(result.list);
    setMessage({ ok: result.ok, error: result.error });
  }

  function save() {
    start(async () => {
      const result = await saveQuickReply({ id: editing ?? undefined, title, text });
      take(result);
      if (!result.error) {
        setEditing(null);
        setTitle("");
        setText("");
      }
    });
  }

  function edit(reply: QuickReply) {
    setEditing(reply.id);
    setTitle(reply.title);
    setText(reply.text);
    setMessage({});
  }

  function cancel() {
    setEditing(null);
    setTitle("");
    setText("");
    setMessage({});
  }

  return (
    <div className="flex flex-col gap-4">
      <section className={card}>
        <h3 className="mb-3 text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
          Spremljeni odgovori{list.length > 0 && ` · ${list.length}`}
        </h3>

        {list.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Još nema nijednog. Primjeri za početak — klik ih stavlja u obrazac ispod:
            </p>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((e) => (
                <button key={e.title} type="button"
                  onClick={() => { setEditing(null); setTitle(e.title); setText(e.text); }}
                  className="rounded-md border border-dashed border-stone-300 px-2.5 py-1 text-xs text-stone-600 hover:border-brass-500 hover:text-stone-900 dark:border-stone-600 dark:text-stone-300 dark:hover:text-stone-100">
                  {e.title}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="flex flex-col divide-y divide-stone-100 dark:divide-stone-800">
            {list.map((reply, i) => (
              <li key={reply.id}
                className={`flex items-start gap-3 py-2.5 first:pt-0 last:pb-0 ${editing === reply.id ? "opacity-50" : ""}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-stone-900 dark:text-stone-100">{reply.title}</p>
                  <p className="mt-0.5 text-xs whitespace-pre-line text-stone-500 dark:text-stone-400">{reply.text}</p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" className={small} disabled={busy || i === 0}
                    onClick={() => start(async () => take(await reorderQuickReply(reply.id, -1)))}
                    aria-label={`Pomakni „${reply.title}” gore`}>↑</button>
                  <button type="button" className={small} disabled={busy || i === list.length - 1}
                    onClick={() => start(async () => take(await reorderQuickReply(reply.id, 1)))}
                    aria-label={`Pomakni „${reply.title}” dolje`}>↓</button>
                  <button type="button" className={small} disabled={busy} onClick={() => edit(reply)}>Uredi</button>
                  {confirmDelete === reply.id ? (
                    <>
                      <button type="button" disabled={busy}
                        onClick={() => { setConfirmDelete(null); start(async () => take(await deleteQuickReply(reply.id))); }}
                        className="rounded px-1.5 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40">
                        Ukloni
                      </button>
                      <button type="button" className={small} onClick={() => setConfirmDelete(null)}>Ne</button>
                    </>
                  ) : (
                    <button type="button" className={small} disabled={busy} onClick={() => setConfirmDelete(reply.id)}>
                      Ukloni…
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <form
        onSubmit={(e) => { e.preventDefault(); save(); }}
        className={`${card} flex flex-col gap-3 ${editing ? "border-brass-400 dark:border-brass-600" : ""}`}
      >
        <h3 className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
          {editing ? "Uredi odgovor" : "Novi odgovor"}
        </h3>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="qrTitle" className="text-sm text-stone-700 dark:text-stone-300">Naziv</label>
          <input id="qrTitle" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60}
            placeholder="npr. Cijena dostave" className={`${field} sm:max-w-sm`} />
          <p className="text-xs text-stone-500 dark:text-stone-400">Vidi ga samo vi, u popisu brzih odgovora.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="qrText" className="text-sm text-stone-700 dark:text-stone-300">Tekst odgovora</label>
          <textarea id="qrText" value={text} onChange={(e) => setText(e.target.value)} rows={4}
            placeholder="Ovo kupac dobije." className={`${field} resize-y leading-relaxed`} />
          <p className={`text-xs tabular-nums ${bytes > MAX_BYTES ? "text-red-700 dark:text-red-400" : "text-stone-500 dark:text-stone-400"}`}>
            {bytes}/{MAX_BYTES} bajtova — Instagramova granica za jednu poruku.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || !title.trim() || !text.trim() || bytes > MAX_BYTES}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
            {busy ? "Spremanje…" : editing ? "Spremi izmjene" : "Dodaj odgovor"}
          </button>
          {(editing || title || text) && (
            <button type="button" onClick={cancel}
              className="text-sm text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100">
              Odustani
            </button>
          )}
          {message.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{message.ok}</span>}
          {message.error && <span className="text-sm text-red-700 dark:text-red-400">{message.error}</span>}
        </div>
      </form>
    </div>
  );
}
