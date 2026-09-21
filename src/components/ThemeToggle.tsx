"use client";

/**
 * Which theme is active lives in one place — the `dark` class on <html>, set
 * before first paint by the inline script in the root layout. Mirroring it
 * into React state would mean reading the DOM in an effect and re-rendering,
 * so the two icons are both rendered and CSS picks one.
 */
export function ThemeToggle() {
  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {
      // Private mode: the choice simply does not outlive the tab.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Promijeni temu"
      className="grid size-8 place-items-center rounded-md text-stone-500 hover:bg-stone-100 hover:text-stone-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
    >
      <svg
        width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
        className="dark:hidden"
      >
        <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />
      </svg>
      <svg
        width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round"
        className="hidden dark:block"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M21.5 12h-2M4.5 12h-2M18.4 5.6l-1.4 1.4M7 17l-1.4 1.4M18.4 18.4 17 17M7 7 5.6 5.6" />
      </svg>
    </button>
  );
}
