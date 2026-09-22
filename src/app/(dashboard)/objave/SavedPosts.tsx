"use client";

import Image from "next/image";
import { useState } from "react";
import { formatDateTime } from "@/lib/date";
import { SetupPanel } from "./SetupPanel";
import {
  deleteSavedPost, listSavedPosts, type SavedListState, type SavedPostView,
} from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const secondary =
  "rounded-md border border-stone-300 px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800";

export function SavedPosts({
  initial, schemaJson,
}: {
  initial: SavedListState;
  schemaJson: string;
}) {
  const [state, setState] = useState<SavedListState>(initial);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<SavedPostView | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function load(page: number) {
    setBusy(true);
    setState(await listSavedPosts(page));
    setBusy(false);
  }

  async function remove(post: SavedPostView) {
    if (!confirm(`Obrisati objavu od ${formatDateTime(post.created)}?`)) return;
    setBusy(true);
    const result = await deleteSavedPost(post.id);
    if (result.error) {
      setNote(result.error);
      setBusy(false);
      return;
    }
    setNote(null);
    setOpen(null);
    setState(await listSavedPosts(state.page ?? 1));
    setBusy(false);
  }

  async function copy(post: SavedPostView) {
    const text = post.hashtags.length
      ? `${post.caption}\n\n${post.hashtags.join(" ")}`
      : post.caption;
    try {
      await navigator.clipboard.writeText(text);
      setNote("Opis kopiran.");
    } catch {
      setNote("Kopiranje nije uspjelo.");
    }
  }

  if (state.needsSetup) return <SetupPanel schemaJson={schemaJson} />;

  if (state.error) {
    return (
      <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        {state.error}
      </p>
    );
  }

  const posts = state.posts ?? [];

  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} flex flex-wrap items-center gap-x-6 gap-y-2`}>
        <div>
          <div className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
            Spremljeno
          </div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">
            {state.totalItems ?? posts.length}
          </div>
        </div>
        <button
          type="button"
          onClick={() => load(state.page ?? 1)}
          disabled={busy}
          className={`${secondary} ml-auto`}
        >
          {busy ? "Osvježavam…" : "Osvježi"}
        </button>
      </section>

      {note && (
        <p className="rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
          {note}
        </p>
      )}

      {posts.length === 0 ? (
        <p className={`${card} text-center text-sm text-stone-500 dark:text-stone-400`}>
          Još nema spremljenih objava.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {posts.map((post) => (
            <li key={post.id} className="overflow-hidden rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
              <button
                type="button"
                onClick={() => setOpen(post)}
                className="block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-inset"
              >
                <Image
                  src={post.thumb}
                  alt={post.altText || "Spremljena objava"}
                  width={400}
                  height={500}
                  className="h-44 w-full bg-stone-50 object-cover dark:bg-stone-950"
                  unoptimized
                />
              </button>
              <div className="p-2.5">
                <p className="line-clamp-2 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
                  {post.caption || "—"}
                </p>
                <p className="mt-1.5 text-[11px] text-stone-400 dark:text-stone-500">
                  {formatDateTime(post.created)} · {post.aspect}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {(state.totalPages ?? 1) > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button type="button" disabled={busy || (state.page ?? 1) <= 1}
            onClick={() => load((state.page ?? 1) - 1)} className={secondary}>
            Prethodna
          </button>
          <span className="tabular-nums text-stone-500 dark:text-stone-400">
            {state.page} / {state.totalPages}
          </span>
          <button type="button" disabled={busy || (state.page ?? 1) >= (state.totalPages ?? 1)}
            onClick={() => load((state.page ?? 1) + 1)} className={secondary}>
            Sljedeća
          </button>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Spremljena objava"
          onClick={(event) => { if (event.target === event.currentTarget) setOpen(null); }}
          className="fixed inset-0 z-50 grid place-items-center bg-stone-950/70 p-4"
        >
          <div className="max-h-[92vh] w-[min(92vw,900px)] overflow-auto rounded-lg bg-white p-4 dark:bg-stone-900">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <Image
                src={open.url}
                alt={open.altText || "Spremljena objava"}
                width={open.width || 900}
                height={open.height || 1125}
                className="h-auto w-full rounded-md border border-stone-200 object-contain dark:border-stone-700"
                unoptimized
              />
              <div className="flex min-w-0 flex-col gap-3">
                <p className="text-sm leading-relaxed whitespace-pre-line">{open.caption}</p>
                {open.hashtags.length > 0 && (
                  <p className="text-xs leading-relaxed text-brass-700 dark:text-brass-300">
                    {open.hashtags.join(" ")}
                  </p>
                )}
                {open.altText && (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    <span className="font-medium">Alt:</span> {open.altText}
                  </p>
                )}
                <p className="text-xs text-stone-400 dark:text-stone-500">
                  {formatDateTime(open.created)} · {open.aspect} ·{" "}
                  {open.width}×{open.height} · {open.imageModel}
                </p>

                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <button type="button" onClick={() => copy(open)} className={secondary}>
                    Kopiraj opis
                  </button>
                  <a href={open.url} download className={secondary}>
                    Preuzmi
                  </a>
                  <button type="button" onClick={() => setOpen(null)} className={secondary}>
                    Zatvori
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(open)}
                    disabled={busy}
                    className="ml-auto rounded-md border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    Obriši
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
