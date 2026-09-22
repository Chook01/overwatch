"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import { LogoutButton } from "./LogoutButton";

const LINKS = [
  { href: "/nalozi", label: "Nalozi" },
  { href: "/nalozi/novi", label: "Novi nalog" },
  { href: "/statistika", label: "Statistika" },
];

function isActive(pathname: string, href: string) {
  // /nalozi must not light up while /nalozi/novi is open, so the list page
  // matches exactly and the rest by prefix.
  return href === "/nalozi" ? pathname === "/nalozi" : pathname.startsWith(href);
}

export function Sidebar({ name }: { name: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [shownFor, setShownFor] = useState(pathname);

  // Following a link on a phone should close the drawer behind you, and so
  // should back and forward — which an onClick on the links would miss.
  //
  // Adjusted during render rather than in an effect: React restarts the render
  // with the new state before touching the DOM, so the drawer never paints
  // open on the new page. An effect would render it open, then closed.
  if (shownFor !== pathname) {
    setShownFor(pathname);
    if (open) setOpen(false);
  }

  return (
    <>
      {/* Phone header. The sidebar proper takes over from `lg` up. */}
      <header className="flex h-14 items-center gap-3 border-b border-stone-200 bg-white px-4 lg:hidden dark:border-stone-700 dark:bg-stone-900">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Izbornik"
          aria-expanded={open}
          aria-controls="glavni-izbornik"
          className="grid size-9 place-items-center rounded-md border border-stone-300 text-stone-600 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
        <Link href="/nalozi" className="flex items-center gap-2">
          <Logo size={24} />
          <span className="font-semibold">Graver Elite</span>
        </Link>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </header>

      {/* Tapping the page behind the open drawer closes it. Hidden from the
          accessibility tree: the close button is the labelled control. */}
      {open && (
        <div
          onClick={() => setOpen(false)}
          aria-hidden
          className="fixed inset-0 z-20 bg-stone-900/30 lg:hidden"
        />
      )}

      <aside
        id="glavni-izbornik"
        className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-stone-200 bg-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 dark:border-stone-700 dark:bg-stone-900 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="hidden h-14 shrink-0 items-center gap-2 border-b border-stone-200 px-4 lg:flex dark:border-stone-700">
          <Logo size={26} />
          <span className="font-semibold">Graver Elite</span>
        </div>

        <nav className="flex flex-col gap-0.5 p-3">
          {LINKS.map((link) => {
            const active = isActive(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-md px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 ${
                  active
                    ? "bg-brass-50 font-medium text-brass-800 dark:bg-stone-800 dark:text-brass-300"
                    : "text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3 border-t border-stone-200 p-3 dark:border-stone-700">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm text-stone-500 dark:text-stone-400">
              {name}
            </span>
            <div className="hidden lg:block">
              <ThemeToggle />
            </div>
          </div>
          <LogoutButton />
        </div>
      </aside>
    </>
  );
}
