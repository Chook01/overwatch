"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useTransition } from "react";
import { checkImage, IMAGE_TYPES, MAX_QUICK_PHOTOS, type QuickPhoto } from "@/lib/media";
import {
  addQuickPhoto, moveQuickPhoto, removeQuickPhoto, renameQuickPhoto, type QuickPhotosState,
} from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const field =
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const small =
  "rounded px-1.5 py-0.5 text-xs text-stone-500 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-30 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100";

/**
 * Saved photos for the reply box: the price list, the size chart, the board
 * that is always asked about. Each change is saved as it is made, like the
 * saved answers above.
 */
export function QuickPhotosCard({ initial }: { initial: QuickPhoto[] }) {
  const [list, setList] = useState(initial);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});
  const [busy, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  // The preview is a blob URL held by the browser; release it when replaced.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function take(result: QuickPhotosState) {
    if (result.list) setList(result.list);
    setMessage({ ok: result.ok, error: result.error });
  }

  function choose(picked: File | undefined) {
    setMessage({});
    if (!picked) return;
    const problem = checkImage(picked.type, picked.size);
    if (problem) {
      setMessage({ error: problem });
      return;
    }
    setFile(picked);
    setPreview(URL.createObjectURL(picked));
    // The file name is usually a fair first guess at a title.
    if (!title.trim()) setTitle(picked.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 60));
  }

  function add() {
    if (!file) return;
    const form = new FormData();
    form.set("title", title);
    form.set("photo", file);
    start(async () => {
      const result = await addQuickPhoto(form);
      take(result);
      if (!result.error) {
        setTitle("");
        setFile(null);
        setPreview(null);
        if (input.current) input.current.value = "";
      }
    });
  }

  return (
    <section className={`${card} flex flex-col gap-4`}>
      <h3 className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
        Brze slike{list.length > 0 && ` · ${list.length}`}
      </h3>
      <p className="-mt-2 max-w-[65ch] text-xs text-stone-500 dark:text-stone-400">
        Slike koje se često šalju — cjenik, tablica veličina, primjer gravure.
        U Porukama se biraju gumbom „Brze slike”. Instagram ih dohvaća s
        GEMA-e, pa slanje radi samo s objavljene instalacije.
      </p>

      {list.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {list.map((photo, i) => (
            <li key={photo.id} className="flex flex-col gap-1.5">
              <Image
                src={`/api/media/${photo.mediaId}`}
                alt={photo.title}
                width={240}
                height={240}
                sizes="(min-width: 1024px) 200px, 45vw"
                className="aspect-square w-full rounded-md border border-stone-200 object-cover dark:border-stone-700"
              />
              {renaming?.id === photo.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    start(async () => {
                      const result = await renameQuickPhoto(photo.id, renaming.title);
                      take(result);
                      if (!result.error) setRenaming(null);
                    });
                  }}
                  className="flex gap-1"
                >
                  <input
                    autoFocus
                    value={renaming.title}
                    onChange={(e) => setRenaming({ id: photo.id, title: e.target.value })}
                    onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                    maxLength={60}
                    aria-label="Novi naziv"
                    className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-1.5 py-0.5 text-xs dark:border-stone-600 dark:bg-stone-900"
                  />
                  <button type="submit" className={small} disabled={busy}>OK</button>
                </form>
              ) : (
                <span className="truncate text-sm text-stone-800 dark:text-stone-200" title={photo.title}>{photo.title}</span>
              )}
              <div className="flex flex-wrap items-center gap-0.5">
                <button type="button" className={small} disabled={busy || i === 0}
                  onClick={() => start(async () => take(await moveQuickPhoto(photo.id, -1)))}
                  aria-label={`Pomakni „${photo.title}” naprijed`}>←</button>
                <button type="button" className={small} disabled={busy || i === list.length - 1}
                  onClick={() => start(async () => take(await moveQuickPhoto(photo.id, 1)))}
                  aria-label={`Pomakni „${photo.title}” natrag`}>→</button>
                <button type="button" className={small} disabled={busy}
                  onClick={() => setRenaming({ id: photo.id, title: photo.title })}>Preimenuj</button>
                {confirmDelete === photo.id ? (
                  <>
                    <button type="button" disabled={busy}
                      onClick={() => { setConfirmDelete(null); start(async () => take(await removeQuickPhoto(photo.id))); }}
                      className="rounded px-1.5 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40">
                      Ukloni
                    </button>
                    <button type="button" className={small} onClick={() => setConfirmDelete(null)}>Ne</button>
                  </>
                ) : (
                  <button type="button" className={small} disabled={busy} onClick={() => setConfirmDelete(photo.id)}>Ukloni…</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {list.length < MAX_QUICK_PHOTOS && (
        <form
          onSubmit={(e) => { e.preventDefault(); add(); }}
          className="flex flex-col gap-3 border-t border-stone-200 pt-4 sm:flex-row sm:items-end dark:border-stone-700"
        >
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-md border border-dashed border-stone-300 text-xs text-stone-500 hover:border-brass-500 dark:border-stone-600 dark:text-stone-400"
            aria-label="Odaberi sliku"
          >
            {preview ? (
              <Image src={preview} alt="Odabrana slika" width={80} height={80} unoptimized className="size-full object-cover" />
            ) : (
              "Odaberi…"
            )}
          </button>
          <input
            ref={input}
            type="file"
            accept={Object.keys(IMAGE_TYPES).join(",")}
            hidden
            onChange={(e) => choose(e.target.files?.[0])}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <label htmlFor="qpTitle" className="text-sm text-stone-700 dark:text-stone-300">Naziv</label>
            <input id="qpTitle" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60}
              placeholder="npr. Cjenik dasaka" className={field} />
          </div>
          <button type="submit" disabled={busy || !file || !title.trim()}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
            {busy ? "Spremanje…" : "Dodaj sliku"}
          </button>
        </form>
      )}

      {(message.ok || message.error) && (
        <p className={`text-sm ${message.error ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {message.error ?? message.ok}
        </p>
      )}
      <p className="text-xs text-stone-500 dark:text-stone-400">JPG, PNG ili GIF, najviše 8 MB.</p>
    </section>
  );
}
