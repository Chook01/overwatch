"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  drawPhoto, makePost, publishToInstagram, publishTargets, savePostToPocketBase,
  type DrawnPhoto, type MadePost, type PublishTarget,
} from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const field =
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const legend =
  "text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";
const primary =
  "rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950";
const secondary =
  "rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800";

const RATIO: Record<string, number> = { "1:1": 1, "4:5": 4 / 5, "9:16": 9 / 16 };

/**
 * Both pictures get the same box and are fitted inside it.
 *
 * Not `h-auto`: the original is whatever shape the phone took and the result
 * is 4:5, so letting each size itself puts them at different heights, and the
 * one thing this screen exists for is comparing the engraving on one against
 * the engraving on the other.
 */
const frame =
  "h-72 w-full rounded-md border border-stone-200 bg-stone-50 object-contain sm:h-[26rem] dark:border-stone-700 dark:bg-stone-950";

export function PostStudio({
  ready, aspectLabel, initialPhoto,
}: {
  ready: { ok: true } | { ok: false; missing: string[] };
  aspectLabel: string;
  /**
   * A photograph chosen from the shelf rather than drawn at random.
   *
   * Arrives as the starting value and not as something to sync: the parent
   * remounts this on a new choice, so there is no prop-to-state copying and no
   * way for the screen to show one photograph while holding another.
   */
  initialPhoto?: DrawnPhoto | null;
}) {
  const [photo, setPhoto] = useState<DrawnPhoto | null>(initialPhoto ?? null);
  const [post, setPost] = useState<MadePost | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<"draw" | "make" | "save" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [targets, setTargets] = useState<PublishTarget[] | null>(null);
  const [target, setTarget] = useState("");
  const [published, setPublished] = useState<{ ok: string; permalink: string } | null>(null);
  const skipped = useRef<string[]>([]);

  /**
   * Read the connected accounts and their remaining quota.
   *
   * Deferred until a photograph is chosen rather than done with the page. It
   * is two calls to Instagram — 387ms measured — and it was being spent on
   * every visit to Objave, including the Spremljeno and Zbirka tabs where
   * nothing can be published.
   */
  useEffect(() => {
    if (!photo || targets !== null) return;
    let cancelled = false;
    publishTargets().then((result) => {
      if (cancelled) return;
      const list = result.targets ?? [];
      setTargets(list);
      setTarget((current) => current || list[0]?.username || "");
    });
    return () => { cancelled = true; };
  }, [photo, targets]);

  async function draw(skipCurrent: boolean) {
    setBusy("draw");
    setError(null);
    setCopied(false);
    if (skipCurrent && photo) skipped.current.push(photo.id);

    const result = await drawPhoto(skipped.current);
    setBusy(null);
    if (result.error || !result.photo) {
      setError(result.error ?? "Odabir nije uspio.");
      return;
    }
    setPhoto(result.photo);
    setPost(null);
    setCaption("");
  }

  async function make() {
    if (!photo) return;
    setBusy("make");
    setError(null);
    const result = await makePost(photo.id);
    setBusy(null);
    if (result.error || !result.post) {
      setError(result.error ?? "Izrada nije uspjela.");
      return;
    }
    setPost(result.post);
    setCaption(fullCaption(result.post));
    setSaved(null);
    setPublished(null);
  }

  /**
   * Save the post as it stands on screen.
   *
   * The caption goes up as edited, not as proposed: what is kept should be
   * what was approved.
   */
  async function save() {
    if (!post) return;
    setBusy("save");
    setError(null);

    // Saved exactly as it reads on screen: the collection keeps caption and
    // hashtags in one field, and that is also what gets pasted into Instagram.
    const result = await savePostToPocketBase({
      dataUrl: post.image.dataUrl,
      description: caption,
    });
    setBusy(null);

    if (result.missingCollection) {
      setError("Zbirka „generated” nije dostupna u PocketBaseu.");
      return;
    }
    if (result.error || !result.ok) {
      setError(result.error ?? "Spremanje nije uspjelo.");
      return;
    }
    setSaved(result.ok);
  }

  /**
   * Publish what is on screen.
   *
   * Confirmed first, and never anything but a deliberate press: a post is
   * public the moment it lands and cannot be taken back quietly. The generated
   * image is used when there is one, otherwise the chosen photograph as it is.
   */
  async function publish() {
    if (!photo || !target) return;
    const what = post ? "izrađenu sliku" : "izvornu fotografiju";
    if (!confirm(`Objaviti ${what} na @${target}? Objava je odmah vidljiva.`)) return;

    setBusy("publish");
    setError(null);
    const result = await publishToInstagram({
      accountUsername: target,
      caption,
      ...(post ? { dataUrl: post.image.dataUrl } : { imageUrl: photo.url }),
    });
    setBusy(null);

    if (result.error || !result.ok) {
      setError(result.error ?? "Objava nije uspjela.");
      return;
    }
    setPublished({ ok: result.ok, permalink: result.permalink ?? "" });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
    } catch {
      setError("Kopiranje nije uspjelo. Označite tekst i kopirajte ručno.");
    }
  }

  /**
   * Download the image cropped to exactly the chosen ratio.
   *
   * The generator lands close to what was asked for but rarely exact — 928x1152
   * where 4:5 wants 0.800 — so the crop is done here, in the browser, against
   * the picture on screen. A centre crop of a few pixels cannot move the
   * subject, and it means the file is the shape it claims to be.
   */
  function download() {
    if (!post) return;
    const want = RATIO[post.aspect] ?? 0.8;
    const img = new window.Image();
    img.onload = () => {
      const have = img.width / img.height;
      let w = img.width;
      let h = img.height;
      if (have > want) w = Math.round(img.height * want);
      else h = Math.round(img.width / want);

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, Math.round((img.width - w) / 2), Math.round((img.height - h) / 2), w, h, 0, 0, w, h);

      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `objava-${post.aspect.replace(":", "x")}-${Date.now()}.jpg`;
        a.click();
        // Released on the next tick; revoking immediately can cancel the save
        // in browsers that read the blob asynchronously.
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }, "image/jpeg", 0.92);
    };
    img.src = post.image.dataUrl;
  }

  const blocked = !ready.ok;

  return (
    <div className="flex flex-col gap-4">
      {blocked && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Prije korištenja treba postaviti: {ready.missing.join(", ")}. Otvorite
          Postavke → Objave.
        </p>
      )}

      <section className={`${card} flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <div>
          <div className={legend}>Format</div>
          <div className="mt-0.5 text-sm text-stone-600 dark:text-stone-400">{aspectLabel}</div>
        </div>
        {photo && (
          <div>
            <div className={legend}>Neiskorišteno</div>
            <div className="mt-0.5 text-sm tabular-nums text-stone-600 dark:text-stone-400">
              {photo.remaining} / {photo.total}
            </div>
          </div>
        )}

        <div className="ml-auto flex flex-wrap gap-2">
          {photo && (
            <button type="button" onClick={() => draw(true)} disabled={busy !== null} className={secondary}>
              Druga fotografija
            </button>
          )}
          <button
            type="button"
            onClick={() => draw(false)}
            disabled={blocked || busy !== null}
            className={photo ? secondary : primary}
          >
            {busy === "draw" ? "Biram…" : photo ? "Nova nasumična" : "Uzmi fotografiju"}
          </button>
          {photo && (
            <button type="button" onClick={make} disabled={busy !== null} className={primary}>
              {busy === "make" ? "Izrađujem…" : post ? "Ponovi izradu" : "Napravi objavu"}
            </button>
          )}
        </div>
      </section>

      {photo?.cycled && (
        <p className="rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
          Sve fotografije sa zbirke su već iskorištene, pa kreće novi krug.
        </p>
      )}

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {error}
        </p>
      )}

      {published && (
        <p className="flex flex-wrap items-center gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {published.ok}
          {published.permalink && (
            <a href={published.permalink} target="_blank" rel="noreferrer" className="underline">
              Otvori na Instagramu
            </a>
          )}
        </p>
      )}

      {photo && targets !== null && targets.length > 0 && (
        <section className={`${card} flex flex-wrap items-center gap-x-4 gap-y-3`}>
          <div>
            <div className={legend}>Objavi na</div>
            <select
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              className={`${field} mt-1 w-56`}
            >
              {targets.map((t) => (
                <option key={t.username} value={t.username}>
                  @{t.username}
                  {t.limit > 0 ? ` — ${t.limit - t.used} objava danas` : ""}
                </option>
              ))}
            </select>
          </div>

          <p className="max-w-md text-xs leading-relaxed text-stone-500 dark:text-stone-400">
            {post
              ? "Objavljuje se izrađena slika s opisom ispod. Prije objave usporedite gravuru s izvornikom."
              : "Bez izrađene slike objavljuje se izvorna fotografija, onakva kakva jest."}
          </p>

          <button
            type="button"
            onClick={publish}
            disabled={busy !== null || published !== null || !target}
            className={`${primary} ml-auto`}
          >
            {busy === "publish"
              ? "Objavljujem…"
              : published
                ? "Objavljeno"
                : "Objavi na Instagram"}
          </button>
        </section>
      )}

      {photo && (
        <section className={card}>
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
            <h2 className={legend}>{post ? "Izvornik i objava" : "Odabrana fotografija"}</h2>
            {post && (
              <span className="text-xs text-stone-500 dark:text-stone-400">
                {post.image.model} · {post.image.width}×{post.image.height} ·{" "}
                {Math.round(post.image.bytes / 1024)} kB · {(post.image.ms / 1000).toFixed(1)} s
              </span>
            )}
          </div>

          {post && (
            <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Usporedite gravuru na obje slike prije objave. Model ponovno crta
              ono što vidi, pa zna promijeniti broj polja na šahovnici, oblik
              grba ili slova u imenu — a to bi bila fotografija proizvoda koji
              ne postoji.
            </p>
          )}

          <div className={post ? "grid gap-3 sm:grid-cols-2" : ""}>
            <figure className="m-0">
              <figcaption className="mb-1.5 text-xs text-stone-500 dark:text-stone-400">
                Izvornik
              </figcaption>
              <Image
                src={photo.thumb}
                alt="Izvorna fotografija"
                width={700}
                height={700}
                sizes="(min-width:640px) 45vw, 92vw"
                className={frame}
              />
            </figure>

            {post && (
              <figure className="m-0">
                <figcaption className="mb-1.5 text-xs text-stone-500 dark:text-stone-400">
                  Za objavu
                </figcaption>
                <Image
                  src={post.image.dataUrl}
                  alt="Izrađena fotografija za objavu"
                  width={post.image.width || 700}
                  height={post.image.height || 700}
                  className={frame}
                  unoptimized
                />
              </figure>
            )}
          </div>

          {post && (post.wouldCrop || post.drift > 3) && (
            <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
              {post.wouldCrop
                ? `Instagram bi ovu sliku obrezao. Preuzimanje je izreže na točan ${post.aspect}.`
                : `Odstupanje od ${post.aspect} je ${post.drift.toFixed(1)}%. Preuzimanje je izreže na točno.`}
            </p>
          )}
        </section>
      )}

      {post && (
        <section className={card}>
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
            <h2 className={legend}>Prijedlog opisa</h2>
            <span className="text-xs text-stone-500 dark:text-stone-400">
              {post.captionModel} · pisan iz izvorne fotografije
            </span>
          </div>

          <textarea
            value={caption}
            onChange={(event) => { setCaption(event.target.value); setCopied(false); }}
            rows={8}
            className={`${field} resize-y leading-relaxed`}
          />

          {post.altText && (
            <p className="mt-2 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
              <span className="font-medium">Opis slike (alt):</span> {post.altText}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={copy} className={secondary}>
              {copied ? "Kopirano" : "Kopiraj opis"}
            </button>
            <button type="button" onClick={download} className={secondary}>
              Preuzmi sliku
            </button>
            <button
              type="button"
              onClick={save}
              disabled={busy !== null || saved !== null}
              className={primary}
            >
              {busy === "save" ? "Spremam…" : saved ? "Spremljeno" : "Spremi u PocketBase"}
            </button>
            {saved && (
              <span className="text-xs text-emerald-700 dark:text-emerald-400">
                Vidljivo pod „Spremljeno”.
              </span>
            )}
            <span className="w-full text-xs text-stone-500 dark:text-stone-400">
              Objavu i dalje postavljate sami — aplikacija ništa ne šalje na Instagram.
            </span>
          </div>
        </section>
      )}
    </div>
  );
}

/** The caption as it goes into the post: text, a blank line, then the tags. */
function fullCaption(post: MadePost): string {
  return post.hashtags.length > 0
    ? `${post.caption}\n\n${post.hashtags.join(" ")}`
    : post.caption;
}

