"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { formatDate } from "@/lib/date";
import { listShelf, removeFromShelf, uploadToShelf, type ShelfImage, type ShelfState } from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const primary =
  "rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950";

export function ShelfTab({
  initial, onUse,
}: {
  initial: ShelfState;
  /** Take this photograph over to the post workspace. */
  onUse: (image: ShelfImage, remaining: number, total: number) => void;
}) {
  const [state, setState] = useState<ShelfState>(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [readOnly, setReadOnly] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    setNote(null);
    setFailed([]);

    const form = new FormData();
    for (const file of files) form.append("images", file, file.name);
    const result = await uploadToShelf(form);
    if (chooser.current) chooser.current.value = "";

    if (result.readOnly) {
      setReadOnly(true);
      setBusy(false);
      return;
    }
    if (result.error) {
      setNote(result.error);
      setBusy(false);
      return;
    }
    setFailed(result.failed ?? []);
    setNote(`Dodano ${result.added ?? 0} fotografija.`);
    setState(await listShelf());
    setBusy(false);
  }

  async function remove(image: ShelfImage) {
    if (!confirm("Ukloniti ovu fotografiju sa zbirke?")) return;
    setBusy(true);
    const result = await removeFromShelf(image.id);
    if (result.readOnly) {
      setReadOnly(true);
      setBusy(false);
      return;
    }
    if (result.error) {
      setNote(result.error);
      setBusy(false);
      return;
    }
    setState(await listShelf());
    setBusy(false);
  }

  if (state.error) {
    return (
      <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        {state.error}
      </p>
    );
  }

  const images = state.images ?? [];
  const unused = images.filter((i) => !i.used).length;

  return (
    <div className="flex flex-col gap-4">
      {readOnly && (
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-300">
            PocketBase ne dopušta dodavanje iz aplikacije
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-amber-900/90 dark:text-amber-300/90">
            Zbirka <strong>raw_images</strong> nema pravilo za stvaranje, a to u
            PocketBaseu znači „samo administrator”. Dvije mogućnosti:
          </p>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm text-amber-900/90 dark:text-amber-300/90">
            <li>
              Dodajte fotografije u PocketBase administraciji:{" "}
              <strong>Collections → raw_images → New record</strong>.
            </li>
            <li>
              Ili u administraciji otvorite <strong>raw_images → API Rules</strong> i
              postavite <strong>Create</strong> i <strong>Delete</strong> na{" "}
              <span className="tracking-wide">@request.auth.id != &quot;&quot;</span>. Nakon toga ovaj gumb radi,
              a zbirka ostaje zatvorena za neprijavljene.
            </li>
          </ul>
        </section>
      )}

      <section className={`${card} flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <div>
          <div className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
            Na zbirci
          </div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{images.length}</div>
        </div>
        <div>
          <div className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
            Neiskorišteno
          </div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{unused}</div>
        </div>

        <button
          type="button"
          onClick={() => chooser.current?.click()}
          disabled={busy}
          className={`${primary} ml-auto`}
        >
          {busy ? "Šaljem…" : "Dodaj fotografije"}
        </button>
        <input
          ref={chooser}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(event) => upload(event.currentTarget.files)}
        />
      </section>

      {note && (
        <p className="rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
          {note}
        </p>
      )}

      {failed.length > 0 && (
        <ul className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {failed.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}

      <p className="text-xs text-stone-500 dark:text-stone-400">
        Kliknite fotografiju da od nje napravite objavu.
      </p>

      {images.length === 0 ? (
        <p className={`${card} text-center text-sm text-stone-500 dark:text-stone-400`}>
          Zbirka je prazna.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {images.map((image) => (
            <li
              key={image.id}
              className="group relative overflow-hidden rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900"
            >
              <button
                type="button"
                onClick={() => onUse(image, unused, images.length)}
                title="Napravi objavu od ove fotografije"
                className="block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-inset"
              >
                <Image
                  src={image.thumb}
                  alt=""
                  width={400}
                  height={400}
                  // Tells the optimiser which width to build; without it every
                  // tile pulls a full-size copy, and some of these are 3060px.
                  sizes="(min-width:1024px) 16vw, (min-width:640px) 25vw, 50vw"
                  className="h-32 w-full bg-stone-50 object-cover dark:bg-stone-950"
                />
                <span className="sr-only">Napravi objavu od ove fotografije</span>
              </button>
              <div className="flex items-center gap-2 p-2">
                <span className="text-[11px] whitespace-nowrap text-stone-400 dark:text-stone-500">
                  {formatDate(image.created)}
                </span>
                {image.used && (
                  <span
                    title="Već iskorišteno za objavu"
                    className="ml-auto rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500 dark:bg-stone-800 dark:text-stone-400"
                  >
                    objavljeno
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(image)}
                disabled={busy}
                aria-label="Ukloni fotografiju"
                className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full border border-stone-300 bg-white/90 text-stone-600 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:bg-stone-800/90 dark:text-stone-300"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
