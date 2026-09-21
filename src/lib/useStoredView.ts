"use client";

import { useSyncExternalStore } from "react";

export type View = "list" | "board";

const KEY = "nalozi:view";
let listeners: (() => void)[] = [];

/**
 * Last value set in this tab. It wins over storage so the toggle still works
 * when localStorage throws (private mode, site data blocked) — there the
 * choice applies immediately but does not outlive the tab.
 */
let current: View | null = null;

/**
 * localStorage is state React does not own, so it is read through
 * useSyncExternalStore rather than copied into useState inside an effect —
 * that pattern renders once with the wrong value and again with the right one.
 *
 * The snapshot is a string, compared by value, so returning a fresh read each
 * time does not loop.
 */
function getSnapshot(): View {
  if (current) return current;
  try {
    return localStorage.getItem(KEY) === "board" ? "board" : "list";
  } catch {
    return "list";
  }
}

// The server has no localStorage; it always renders the default, and the first
// client snapshot corrects it.
const getServerSnapshot = (): View => "list";

function subscribe(onChange: () => void) {
  // The window listener is shared, so it is attached with the first subscriber
  // and detached with the last — removing it per-subscriber would tear it down
  // for everyone as soon as one component unmounted.
  if (listeners.length === 0) window.addEventListener("storage", onStorage);
  listeners.push(onChange);

  return () => {
    listeners = listeners.filter((l) => l !== onChange);
    if (listeners.length === 0) window.removeEventListener("storage", onStorage);
  };
}

function onStorage(event: StorageEvent) {
  if (event.key !== KEY) return;
  // Another tab is now the authority; drop this tab's cached choice.
  current = null;
  notify();
}

function notify() {
  for (const listener of listeners) listener();
}

export function useStoredView(): [View, (next: View) => void] {
  const view = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function setView(next: View) {
    current = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Kept in `current` for this tab; see above.
    }
    notify();
  }

  return [view, setView];
}
