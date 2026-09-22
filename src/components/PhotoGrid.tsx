"use client";

import Image from "next/image";
import { useRef, useState } from "react";

export interface PhotoRef {
  thumb: string;
  full: string;
  /** SVGs are served as-is; Next will not optimise them. */
  isVector: boolean;
}

/**
 * The order's photographs, opening in a viewer over the page.
 *
 * Built on the native <dialog> rather than a div with a high z-index: it
 * renders in the browser's top layer, so nothing in the form can overlap it,
 * and it brings focus containment, Escape and inertness for the page behind.
 * Every control is type="button" — this sits inside the edit form, and a bare
 * <button> there would submit it.
 */
export function PhotoGrid({ photos }: { photos: PhotoRef[] }) {
  const [index, setIndex] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  // Opening and closing are done here rather than from an effect keyed on
  // `index`. An effect would make the DOM a mirror of the state, and the two
  // can fall out of step: Escape closes a <dialog> natively, and if the
  // browser's `close` event does not reach React, `index` stays set and
  // clicking the same thumbnail again would change nothing. Driving the
  // element directly means a click always opens it, whatever the state says.
  function open(at: number, from: HTMLButtonElement) {
    opener.current = from;
    setIndex(at);
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }

  function close() {
    setIndex(null);
    const el = dialog.current;
    if (el?.open) el.close();
    // Send focus back to the thumbnail that opened the viewer, or a keyboard
    // user lands at the top of the document.
    opener.current?.focus();
  }

  function step(delta: number) {
    setIndex((i) =>
      i === null ? i : (i + delta + photos.length) % photos.length,
    );
  }

  if (photos.length === 0) return null;
  const current = index === null ? null : photos[index];

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {photos.map((photo, i) => (
          <button
            key={photo.thumb}
            type="button"
            onClick={(event) => open(i, event.currentTarget)}
            aria-label={`Otvori fotografiju ${i + 1} od ${photos.length}`}
            className="block overflow-hidden rounded-md border border-stone-300 hover:border-brass-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:hover:border-brass-400"
          >
            <Image
              src={photo.thumb}
              alt=""
              width={84}
              height={64}
              className="h-16 w-21 object-cover"
              sizes="84px"
              unoptimized={photo.isVector}
            />
          </button>
        ))}
      </div>

      <dialog
        ref={dialog}
        // Escape closes a modal dialog natively; this keeps React in step in
        // browsers that fire the event. Correctness does not depend on it.
        onClose={() => setIndex(null)}
        onClick={(event) => {
          // A modal dialog's backdrop is painted by the dialog itself, so a
          // click outside the content still targets this element.
          if (event.target === dialog.current) close();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") { event.preventDefault(); step(1); }
          if (event.key === "ArrowLeft") { event.preventDefault(); step(-1); }
        }}
        aria-label="Pregled fotografije"
        className="m-auto max-h-[92vh] w-[min(92vw,1100px)] rounded-lg bg-white p-0 backdrop:bg-stone-950/70 dark:bg-stone-900"
      >
        {current && (
          <div className="flex max-h-[92vh] flex-col">
            <div className="flex items-center gap-3 border-b border-stone-200 px-3 py-2 dark:border-stone-700">
              <span className="text-sm tabular-nums text-stone-500 dark:text-stone-400">
                {index! + 1} / {photos.length}
              </span>

              {photos.length > 1 && (
                <span className="flex gap-1">
                  <Arrow onClick={() => step(-1)} label="Prethodna fotografija" d="M14.5 5.5 8 12l6.5 6.5" />
                  <Arrow onClick={() => step(1)} label="Sljedeća fotografija" d="M9.5 5.5 16 12l-6.5 6.5" />
                </span>
              )}

              <a
                href={current.full}
                target="_blank"
                rel="noreferrer"
                className="ml-auto text-sm text-brass-700 hover:underline dark:text-brass-300"
              >
                Original
              </a>

              <button
                type="button"
                onClick={close}
                aria-label="Zatvori"
                className="grid size-8 place-items-center rounded-md text-stone-500 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:text-stone-400 dark:hover:bg-stone-800"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            {/* min-h-0 lets this shrink inside the flex column; without it the
                image pushes the header off the top of a short window. */}
            <div className="relative min-h-0 flex-1 bg-stone-100 dark:bg-stone-950">
              <Image
                key={current.full}
                src={current.full}
                alt={`Fotografija ${index! + 1} od ${photos.length}`}
                width={1600}
                height={1200}
                sizes="(min-width:1100px) 1100px, 92vw"
                className="max-h-[80vh] w-full object-contain"
                unoptimized={current.isVector}
                priority
              />
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}

function Arrow({
  onClick,
  label,
  d,
}: {
  onClick: () => void;
  label: string;
  d: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="grid size-8 place-items-center rounded-md border border-stone-300 text-stone-600 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={d} />
      </svg>
    </button>
  );
}
