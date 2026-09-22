"use client";

import { useState } from "react";

/**
 * The one-time PocketBase setup, shown only while the collection is missing.
 *
 * Both routes are offered deliberately. The import is faster and cannot
 * mistype a field name, but its format belongs to a particular PocketBase
 * version and this one could not be tried here — creating a collection needs
 * the superuser password, which this app does not have and should not ask for.
 * So the field list is written out too, and it cannot go out of date.
 */
export function SetupPanel({ schemaJson }: { schemaJson: string }) {
  const [copied, setCopied] = useState(false);
  const [showJson, setShowJson] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(schemaJson);
      setCopied(true);
    } catch {
      setShowJson(true);
    }
  }

  return (
    <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
      <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-300">
        Zbirka „generated_posts” još ne postoji
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-amber-900/90 dark:text-amber-300/90">
        Spremanje objava traži jednu zbirku u PocketBaseu. Novu zbirku smije
        napraviti samo administrator, pa to nije nešto što ova aplikacija radi
        umjesto vas — napravite je jednom i gumb „Spremi” počinje raditi.
      </p>

      <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5 text-sm text-amber-900/90 dark:text-amber-300/90">
        <li>
          Otvorite PocketBase administraciju → <strong>Settings</strong> →{" "}
          <strong>Import collections</strong>.
        </li>
        <li>Zalijepite definiciju ispod i potvrdite. Postojeće zbirke ostaju netaknute.</li>
        <li>Vratite se ovdje i osvježite stranicu.</li>
      </ol>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={copy}
          className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-sm text-amber-900 hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 dark:border-amber-700 dark:bg-stone-900 dark:text-amber-300 dark:hover:bg-stone-800"
        >
          {copied ? "Kopirano" : "Kopiraj definiciju"}
        </button>
        <button
          type="button"
          onClick={() => setShowJson((v) => !v)}
          className="text-sm text-amber-900 underline hover:no-underline dark:text-amber-300"
        >
          {showJson ? "Sakrij" : "Prikaži"} definiciju
        </button>
      </div>

      {showJson && (
        <pre className="mt-3 max-h-80 overflow-auto rounded-md border border-amber-300 bg-white p-3 text-xs leading-relaxed whitespace-pre-wrap text-stone-700 dark:border-amber-800 dark:bg-stone-950 dark:text-stone-300">
          {schemaJson}
        </pre>
      )}

      <details className="mt-3 text-sm text-amber-900/90 dark:text-amber-300/90">
        <summary className="cursor-pointer">
          Ako uvoz ne prođe — napravite zbirku ručno
        </summary>
        <p className="mt-2 leading-relaxed">
          Nova zbirka tipa <strong>Base</strong>, imena{" "}
          <strong>generated_posts</strong>, s poljima:
        </p>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
          <li><strong>image</strong> — File, jedna datoteka, obavezno</li>
          <li><strong>caption</strong> — Plain text</li>
          <li><strong>hashtags</strong> — JSON</li>
          <li><strong>alt_text</strong> — Plain text</li>
          <li><strong>source_image</strong> — Plain text</li>
          <li><strong>aspect</strong> — Plain text</li>
          <li><strong>image_model</strong> — Plain text</li>
          <li><strong>caption_model</strong> — Plain text</li>
          <li><strong>width</strong>, <strong>height</strong> — Number</li>
        </ul>
        <p className="mt-2 leading-relaxed">
          Pravila: <strong>List</strong> i <strong>View</strong> ostavite
          otvorene, kako bi se slike mogle prikazati bez dodatnog tokena.{" "}
          <strong>Create</strong>, <strong>Update</strong> i{" "}
          <strong>Delete</strong> postavite na{" "}
          <code>@request.auth.id != &quot;&quot;</code>.
        </p>
      </details>
    </section>
  );
}
