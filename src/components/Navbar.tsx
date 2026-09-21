"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import { LogoutButton } from "./LogoutButton";

const LINKS = [
  { href: "/nalozi", label: "Nalozi" },
  { href: "/nalozi/novi", label: "+ Novi nalog" },
  { href: "/statistika", label: "Statistika" },
];

export function Navbar({ name }: { name: string }) {
  const pathname = usePathname();

  return (
    <header className="border-b border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-6 px-4">
        <Link href="/nalozi" className="flex shrink-0 items-center gap-2">
          <Logo />
          <span className="font-semibold">Graver Elite</span>
        </Link>

        <nav className="flex gap-5 text-sm">
          {LINKS.map((link) => {
            // /nalozi must not light up while /nalozi/novi is open, so the
            // list page matches exactly and the rest by prefix.
            const active =
              link.href === "/nalozi"
                ? pathname === "/nalozi"
                : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={
                  active
                    ? "font-medium text-stone-900 dark:text-stone-100"
                    : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                }
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3 text-sm text-stone-500 dark:text-stone-400">
          <span className="hidden sm:inline">{name}</span>
          <ThemeToggle />
          <LogoutButton />
        </div>
      </div>
    </header>
  );
}
