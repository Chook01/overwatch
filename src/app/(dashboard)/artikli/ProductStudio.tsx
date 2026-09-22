"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { formatDateTime } from "@/lib/date";
import type { ProductProposal } from "@/lib/product";
import type { PublishedProduct } from "@/lib/productLog";
import type { WooTerm } from "@/lib/woocommerce";
import { proposeListing, publishListing, type ProposeState } from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const field =
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const legend =
  "mb-3 text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";
const primary =
  "rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950";
const secondary =
  "rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800";

const MAX_IMAGES = 6;

/** A chosen photograph and the blob URL showing it, which has to be released. */
interface Picked {
  file: File;
  url: string;
}

export function ProductStudio({
  catalogue, catalogueError, defaultStatus, ready, published,
}: {
  catalogue: { categories: WooTerm[]; tags: WooTerm[] };
  catalogueError: string | null;
  defaultStatus: "draft" | "publish";
  /** What is missing, if anything, before this screen can do its job. */
  ready: { ok: true } | { ok: false; missing: string[] };
  published: PublishedProduct[];
}) {
  const [picked, setPicked] = useState<Picked[]>([]);
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState<"propose" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<ProductProposal | null>(null);
  const [meta, setMeta] = useState<ProposeState | null>(null);
  const [categoryId, setCategoryId] = useState(0);
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [status, setStatus] = useState<"draft" | "publish">(defaultStatus);
  const [done, setDone] = useState<{ ok: string; permalink: string } | null>(null);

  const chooser = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const room = MAX_IMAGES - picked.length;
    const next = [...list]
      .slice(0, Math.max(0, room))
      .map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPicked((prev) => [...prev, ...next]);
    setError(
      list.length > room ? `Najviše ${MAX_IMAGES} slika po artiklu.` : null,
    );
    // The input is cleared so choosing the same file twice still fires a
    // change event; the list in state is what counts, not the input's value.
    if (chooser.current) chooser.current.value = "";
  }

  function removeAt(index: number) {
    setPicked((prev) => {
      URL.revokeObjectURL(prev[index].url);
      return prev.filter((_, i) => i !== index);
    });
  }

  function startOver() {
    for (const p of picked) URL.revokeObjectURL(p.url);
    setPicked([]);
    setPrice("");
    setDraft(null);
    setMeta(null);
    setCategoryId(0);
    setTagIds([]);
    setDone(null);
    setError(null);
  }

  function filesInto(form: FormData) {
    for (const p of picked) form.append("images", p.file, p.file.name);
  }

  async function propose() {
    setBusy("propose");
    setError(null);
    setDone(null);
    const form = new FormData();
    filesInto(form);
    const result = await proposeListing(form);
    setBusy(null);

    if (result.error || !result.proposal) {
      setError(result.error ?? "Prijedlog nije uspio.");
      return;
    }
    setDraft(result.proposal);
    setMeta(result);
    setCategoryId(result.categoryId ?? 0);
    setTagIds(result.tagIds ?? []);
  }

  async function publish() {
    if (!draft) return;
    setBusy("publish");
    setError(null);

    const form = new FormData();
    filesInto(form);
    form.set("title", draft.title);
    form.set("shortDescription", draft.shortDescription);
    form.set("description", draft.description);
    form.set("material", draft.material ?? "");
    form.set("dimensions", draft.dimensions ?? "");
    if (draft.personalisable) form.set("personalisable", "on");
    form.set("priceKm", price);
    form.set("categoryId", String(categoryId));
    form.set("tagIds", tagIds.join(","));
    form.set("status", status);

    const result = await publishListing(form);
    setBusy(null);

    if (result.error || !result.ok) {
      setError(result.error ?? "Objava nije uspjela.");
      return;
    }
    setDone({ ok: result.ok, permalink: result.permalink ?? "" });
    for (const p of picked) URL.revokeObjectURL(p.url);
    setPicked([]);
    setPrice("");
    setDraft(null);
    setMeta(null);
  }

  function edit(patch: Partial<ProductProposal>) {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  const priceValue = Number(price.replace(",", "."));
  const priceOk = Number.isFinite(priceValue) && priceValue > 0;
  const blocked = !ready.ok;

  return (
    <div className="flex flex-col gap-4">
      {blocked && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Prije korištenja treba postaviti: {ready.missing.join(", ")}. Otvorite
          Postavke → Artikli.
        </p>
      )}

      {catalogueError && !blocked && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {catalogueError}
        </p>
      )}

      <section className={card}>
        <h2 className={legend}>Fotografije i cijena</h2>

        <div className="flex flex-wrap items-start gap-2">
          {picked.map((p, i) => (
            <div key={p.url} className="relative">
              <Image
                src={p.url}
                alt=""
                width={112}
                height={112}
                unoptimized
                className="size-28 rounded-md border border-stone-300 object-cover dark:border-stone-600"
              />
              <button
                type="button"
                onClick={() => removeAt(i)}
                aria-label={`Ukloni sliku ${i + 1}`}
                className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-stone-300 bg-white text-stone-600 shadow-sm hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          ))}

          {picked.length < MAX_IMAGES && (
            <button
              type="button"
              onClick={() => chooser.current?.click()}
              className="grid size-28 place-items-center rounded-md border border-dashed border-stone-300 text-stone-500 hover:border-brass-600 hover:text-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:text-stone-400 dark:hover:border-brass-400"
            >
              <span className="flex flex-col items-center gap-1">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 16.5V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1.5Z" />
                  <path d="m4 16 4.5-4.5 3.5 3.5 3-3L20 17" />
                  <circle cx="9" cy="8.5" r="1.4" />
                </svg>
                <span className="text-xs">Dodaj sliku</span>
              </span>
            </button>
          )}

          <input
            ref={chooser}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            hidden
            onChange={(event) => addFiles(event.currentTarget.files)}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-sm text-stone-700 dark:text-stone-300">
              Cijena (KM)
            </span>
            <input
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              inputMode="decimal"
              placeholder="45"
              className={`${field} w-32 tabular-nums`}
            />
          </label>
          <p className="mb-2 text-xs text-stone-500 dark:text-stone-400">
            Cijenu upisujete vi. Model je nikad ne predlaže.
          </p>

          <div className="ml-auto flex gap-2">
            {(picked.length > 0 || draft) && (
              <button type="button" onClick={startOver} className={secondary}>
                Počni ispočetka
              </button>
            )}
            <button
              type="button"
              onClick={propose}
              disabled={blocked || busy !== null || picked.length === 0}
              className={primary}
            >
              {busy === "propose" ? "Gledam sliku…" : "Predloži opis"}
            </button>
          </div>
        </div>
      </section>

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {error}
        </p>
      )}

      {done && (
        <p className="flex flex-wrap items-center gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {done.ok}
          {done.permalink && (
            <a href={done.permalink} target="_blank" rel="noreferrer" className="underline">
              Otvori u trgovini
            </a>
          )}
        </p>
      )}

      {draft && (
        <section className={card}>
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className={`${legend} mb-0`}>Prijedlog</h2>
            {meta?.model && (
              <span className="text-xs text-stone-500 dark:text-stone-400">
                {meta.model} · {meta.ms} ms · pouzdanost {confidenceLabel(draft.confidence)}
              </span>
            )}
          </div>

          {meta?.invented && meta.invented.length > 0 && (
            <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Model je predložio pojmove kojih trgovina nema i oni su izbačeni:{" "}
              {meta.invented.map((i) => `„${i.value}”`).join(", ")}. Odaberite
              postojeću kategoriju ili je prvo napravite u WooCommerceu.
            </p>
          )}

          <div className="flex flex-col gap-3">
            <label className="block">
              <span className="mb-1 block text-sm text-stone-700 dark:text-stone-300">Naslov</span>
              <input
                value={draft.title}
                onChange={(event) => edit({ title: event.target.value })}
                className={field}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm text-stone-700 dark:text-stone-300">Kratki opis</span>
              <textarea
                value={draft.shortDescription}
                onChange={(event) => edit({ shortDescription: event.target.value })}
                rows={2}
                className={field}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm text-stone-700 dark:text-stone-300">Opis</span>
              <textarea
                value={draft.description}
                onChange={(event) => edit({ description: event.target.value })}
                rows={7}
                className={`${field} leading-relaxed`}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-sm text-stone-700 dark:text-stone-300">Kategorija</span>
                <select
                  value={categoryId}
                  onChange={(event) => setCategoryId(Number(event.target.value))}
                  className={field}
                >
                  <option value={0}>— bez kategorije —</option>
                  {catalogue.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-sm text-stone-700 dark:text-stone-300">Materijal</span>
                <input
                  value={draft.material ?? ""}
                  onChange={(event) => edit({ material: event.target.value || null })}
                  placeholder="npr. hrast"
                  className={field}
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-sm text-stone-700 dark:text-stone-300">Dimenzije</span>
                <input
                  value={draft.dimensions ?? ""}
                  onChange={(event) => edit({ dimensions: event.target.value || null })}
                  placeholder="npr. 45×20 cm"
                  className={field}
                />
              </label>
            </div>

            {catalogue.tags.length > 0 && (
              <div>
                <span className="mb-1.5 block text-sm text-stone-700 dark:text-stone-300">Oznake</span>
                <div className="flex flex-wrap gap-1.5">
                  {catalogue.tags.map((t) => {
                    const on = tagIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setTagIds((prev) =>
                            prev.includes(t.id)
                              ? prev.filter((id) => id !== t.id)
                              : [...prev, t.id],
                          )
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 ${
                          on
                            ? "border-brass-600 bg-brass-600 text-white dark:border-brass-400 dark:bg-brass-400 dark:text-stone-900"
                            : "border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
                        }`}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300">
              <input
                type="checkbox"
                checked={draft.personalisable}
                onChange={(event) => edit({ personalisable: event.target.checked })}
                className="size-4 accent-brass-600 dark:accent-brass-400"
              />
              Može se personalizirati
            </label>

            {draft.notes && (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Napomena modela: {draft.notes}
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-stone-200 pt-4 dark:border-stone-700">
            <label className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-300">
              Objavi kao
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as "draft" | "publish")}
                className={`${field} w-40`}
              >
                <option value="draft">Skica</option>
                <option value="publish">Odmah u trgovinu</option>
              </select>
            </label>

            <span className="text-xs text-stone-500 dark:text-stone-400">
              {status === "draft"
                ? "Vidljivo samo u WordPressu dok ga tamo ne objavite."
                : "Odmah vidljivo kupcima."}
            </span>

            <button
              type="button"
              onClick={publish}
              disabled={busy !== null || !priceOk || picked.length === 0}
              className={`${primary} ml-auto`}
            >
              {busy === "publish" ? "Šaljem…" : "Objavi artikl"}
            </button>
          </div>

          {!priceOk && (
            <p className="mt-2 text-right text-xs text-stone-500 dark:text-stone-400">
              Upišite cijenu veću od nule.
            </p>
          )}
        </section>
      )}

      {published.length > 0 && (
        <section className={card}>
          <h2 className={legend}>Zadnje objavljeno</h2>
          <ul className="flex flex-col gap-1.5 text-sm">
            {published.map((p) => (
              <li key={p.productId} className="flex flex-wrap items-baseline gap-x-3">
                <span className="min-w-0 truncate">{p.title}</span>
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  {p.status === "draft" ? "skica" : "objavljeno"} ·{" "}
                  {formatDateTime(p.publishedAt)}
                </span>
                <span className="ml-auto shrink-0 tabular-nums">{p.priceKm} KM</span>
                {p.permalink && (
                  <a
                    href={p.permalink}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-xs text-brass-700 hover:underline dark:text-brass-300"
                  >
                    Otvori
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function confidenceLabel(value: ProductProposal["confidence"]): string {
  if (value === "high") return "visoka";
  if (value === "medium") return "srednja";
  return "niska";
}
