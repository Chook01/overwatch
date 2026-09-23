"use client";

import { useState } from "react";
import { PostStudio } from "./PostStudio";
import { SavedPosts } from "./SavedPosts";
import { ShelfTab } from "./ShelfTab";
import type {
  DrawnPhoto, PublishTarget, SavedListState, ShelfImage, ShelfState,
} from "./actions";

export function ObjaveTabs({
  ready, aspectLabel, savedInitial, shelfInitial, targets,
}: {
  ready: { ok: true } | { ok: false; missing: string[] };
  aspectLabel: string;
  savedInitial: SavedListState;
  shelfInitial: ShelfState;
  targets: PublishTarget[];
}) {
  const [tab, setTab] = useState<"nova" | "spremljeno" | "zbirka">("nova");
  /** A photograph chosen from the shelf, instead of the random draw. */
  const [chosen, setChosen] = useState<DrawnPhoto | null>(null);

  function useFromShelf(image: ShelfImage, remaining: number, total: number) {
    setChosen({
      id: image.id,
      url: image.url,
      thumb: image.thumb,
      remaining,
      total,
      cycled: false,
    });
    setTab("nova");
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label="Objave"
        className="flex w-max overflow-hidden rounded-md border border-stone-300 dark:border-stone-600"
      >
        {([
          ["nova", "Nova objava"],
          ["spremljeno", `Spremljeno${savedInitial.totalItems ? ` (${savedInitial.totalItems})` : ""}`],
          ["zbirka", `Zbirka${shelfInitial.images?.length ? ` (${shelfInitial.images.length})` : ""}`],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-inset ${
              tab === id
                ? "bg-brass-600 font-medium text-white dark:bg-brass-400 dark:text-stone-900"
                : "bg-white text-stone-500 hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Both stay mounted: switching to the gallery and back should not throw
          away a generated post that has not been saved yet. */}
      <div hidden={tab !== "nova"}>
        {/* Keyed on the chosen photograph: a new choice remounts the
            workspace, which is what picking a different picture means, and
            saves syncing a prop into state. */}
        <PostStudio
          key={chosen?.id ?? "nasumicno"}
          ready={ready}
          aspectLabel={aspectLabel}
          initialPhoto={chosen}
          targets={targets}
        />
      </div>
      <div hidden={tab !== "spremljeno"}>
        <SavedPosts initial={savedInitial} />
      </div>
      <div hidden={tab !== "zbirka"}>
        <ShelfTab initial={shelfInitial} onUse={useFromShelf} />
      </div>
    </div>
  );
}
