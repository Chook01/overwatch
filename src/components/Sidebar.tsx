"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { featureForHref } from "@/lib/features";
import { GemaMark } from "./GemaMark";
import { ThemeToggle } from "./ThemeToggle";
import { LogoutButton } from "./LogoutButton";

/**
 * Line icons drawn at the same weight as the rest of the interface (1.7 on a
 * 24 grid, rendered at 16). They take `currentColor`, so an active link tints
 * its icon brass without a second rule.
 */
const ICON = {
  nalozi: (
    <>
      <circle cx="5" cy="7" r="1" />
      <circle cx="5" cy="12" r="1" />
      <circle cx="5" cy="17" r="1" />
      <path d="M9.5 7h10M9.5 12h10M9.5 17h10" />
    </>
  ),
  novi: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M12 9v6M9 12h6" />
    </>
  ),
  statistika: (
    <>
      <path d="M4.5 19.5h15" />
      <path d="M8 19.5v-4M12 19.5v-8M16 19.5v-12" />
    </>
  ),
  galerija: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.3" />
      <path d="M4.5 16.5 9 12.5l3.5 3 2.5-2 4.5 3.5" />
    </>
  ),
  // A nib: the tool writes script, and a pen reads as that at 16px where a
  // laser or a letterform would not.
  prepoznavanje: (
    <>
      <path d="M4 7V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V7M20 17v1.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V17" />
      <path d="M8 10h8M8 14h5" />
    </>
  ),
  trgovina: (
    <>
      <path d="M4 8.5h16l-1 10.5a1.5 1.5 0 0 1-1.5 1.4H6.5A1.5 1.5 0 0 1 5 19z" />
      <path d="M8.5 8.5V6.6a3.5 3.5 0 0 1 7 0v1.9" />
    </>
  ),
  // A speech bubble: the thread, not the notification.
  poruke: (
    <>
      <path d="M20 12.5c0 3.6-3.6 6.5-8 6.5-.9 0-1.8-.12-2.6-.35L4.5 20.5l1.2-3.2C4.63 16.06 4 14.35 4 12.5 4 8.9 7.6 6 12 6s8 2.9 8 6.5Z" />
    </>
  ),
  // A price tag rather than a second bag: this makes what the shop sells,
  // while Web Shop handles what it has sold.
  artikli: (
    <>
      <path d="M4 11.4V5.5A1.5 1.5 0 0 1 5.5 4h5.9a1.5 1.5 0 0 1 1.06.44l7.1 7.1a1.5 1.5 0 0 1 0 2.12l-5.9 5.9a1.5 1.5 0 0 1-2.12 0l-7.1-7.1A1.5 1.5 0 0 1 4 11.4Z" />
      <circle cx="8.4" cy="8.4" r="1.4" />
    </>
  ),
  // A camera: this makes pictures, where Galerija only shows them.
  objave: (
    <>
      <path d="M3.5 8.5h3l1.2-2.2a1.5 1.5 0 0 1 1.32-.8h5.96a1.5 1.5 0 0 1 1.32.8L17.5 8.5h3v10.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z" />
      <circle cx="12" cy="13.6" r="3.4" />
    </>
  ),
  // A cog, not the circle-with-rays that was here before — that is the sun
  // the theme toggle uses, and two controls should not wear the same mark.
  postavke: (
    <>
      <path d="M9.5 5.4 L9.8 2.6 L14.2 2.6 L14.5 5.4 L14.9 5.6 L17.1 3.9 L20.1 6.9 L18.4 9.1 L18.6 9.5 L21.4 9.8 L21.4 14.2 L18.6 14.5 L18.4 14.9 L20.1 17.1 L17.1 20.1 L14.9 18.4 L14.5 18.6 L14.2 21.4 L9.8 21.4 L9.5 18.6 L9.1 18.4 L6.9 20.1 L3.9 17.1 L5.6 14.9 L5.4 14.5 L2.6 14.2 L2.6 9.8 L5.4 9.5 L5.6 9.1 L3.9 6.9 L6.9 3.9 L9.1 5.6 Z" />
      <circle cx="12" cy="12" r="3.1" />
    </>
  ),
  // A chat bubble with a cursor in it: you type to it, and it acts.
  asistent: (
    <>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" />
      <path d="M8.5 8.5 11 10.5 8.5 12.5M12.5 12.5h3" />
    </>
  ),
  kerf: (
    <>
      <path d="M8 20c-2.5-1-3.5-3-3.5-5C4.5 10 9 4.5 14 4c2.5-.25 4.5 1 5.5 2.5" />
      <path d="M8 20c4-1.5 8.5-5 10.5-9.5" />
    </>
  ),
};

/**
 * The menu, grouped by what a thing is for.
 *
 * It used to be flat and in the order the pages were built, which put Poruke
 * ninth — the source of 61% of the last six months' orders (graver.elite 39%,
 * daske_za_rezanje 19%, Messenger 3%) — three places below Web Shop, which is
 * 4%. Prepoznavanje sat above both and is a backlog tool: extraction now runs
 * when an order is created and when a thread becomes one.
 *
 * Headings only where a group needs naming. The first and last groups are
 * obvious from their contents, and a label on every one would be four extra
 * words of furniture.
 */
const GROUPS: { heading?: string; links: { href: string; label: string; icon: ReactNode }[] }[] = [
  {
    links: [
      { href: "/nalozi", label: "Nalozi", icon: ICON.nalozi },
      { href: "/nalozi/novi", label: "Novi nalog", icon: ICON.novi },
      { href: "/poruke", label: "Poruke", icon: ICON.poruke },
      { href: "/trgovina", label: "Web Shop", icon: ICON.trgovina },
    ],
  },
  {
    heading: "Sadržaj",
    links: [
      { href: "/objave", label: "Objave", icon: ICON.objave },
      { href: "/artikli", label: "Artikli", icon: ICON.artikli },
      { href: "/galerija", label: "Galerija", icon: ICON.galerija },
    ],
  },
  {
    heading: "Alati",
    links: [
      { href: "/asistent", label: "Asistent", icon: ICON.asistent },
      { href: "/kerf", label: "Kerf", icon: ICON.kerf },
      { href: "/prepoznavanje", label: "Prepoznavanje", icon: ICON.prepoznavanje },
    ],
  },
  {
    links: [
      { href: "/statistika", label: "Statistika", icon: ICON.statistika },
      { href: "/postavke", label: "Postavke", icon: ICON.postavke },
    ],
  },
];

function isActive(pathname: string, href: string) {
  // /nalozi must not light up while /nalozi/novi is open, so the list page
  // matches exactly and the rest by prefix.
  return href === "/nalozi" ? pathname === "/nalozi" : pathname.startsWith(href);
}

export function Sidebar({ name, disabled }: { name: string; disabled: string[] }) {
  const pathname = usePathname();

  // Switched-off tools leave the menu, and a group left with nothing in it
  // goes too, heading and all.
  const groups = GROUPS
    .map((g) => ({
      ...g,
      links: g.links.filter((l) => {
        const feature = featureForHref(l.href);
        return !feature || !disabled.includes(feature);
      }),
    }))
    .filter((g) => g.links.length > 0);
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
          <GemaMark size={22} />
          <span className="font-semibold">GEMA</span>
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
          <GemaMark size={24} />
          <span className="font-semibold">GEMA</span>
        </div>

        <nav className="flex flex-col gap-4 p-3">
          {groups.map((group, index) => (
            <div key={group.heading ?? `group-${index}`} className="flex flex-col gap-0.5">
              {group.heading && (
                <h2 className="px-3 pb-1 text-[11px] font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
                  {group.heading}
                </h2>
              )}
              {group.links.map((link) => {
                const active = isActive(pathname, link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 ${
                      active
                        ? "bg-brass-50 font-medium text-brass-800 dark:bg-stone-800 dark:text-brass-300"
                        : "text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
                    }`}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                      aria-hidden
                    >
                      {link.icon}
                    </svg>
                    {link.label}
                  </Link>
                );
              })}
            </div>
          ))}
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
