# Overwatch — Graver Elite order manager

Next.js 16 (App Router) + React 19 + Tailwind v4 + NextAuth v5, talking to a
PocketBase instance. No database of its own.

## Conventions

- **Interface language is Croatian.** Not Bosnian — `tjedan` not `sedmica`,
  `tvrtka` not `firma`, `nehrđajući` not `nerđajući`. Counts go through
  `plural()` in `lib/date.ts`; Croatian needs three forms (1 dan / 2 dana /
  5 dana), and picking the wrong one reads as broken.
- **Design language** follows the CRSO cave registry: Geist + Geist Mono,
  Tailwind `stone` neutrals, borders rather than shadows, `rounded-md`,
  `text-xs uppercase tracking-wide` labels, `tabular-nums` on figures.
- **One accent — brass** (`--color-brass-*` in `globals.css`), taken from the
  logo. Brass marks what you can *do*. Status colour is semantic and separate:
  it marks what something *is*. Never use brass for status.
- Dark mode is class-based (`.dark` on `<html>`), applied before first paint by
  the inline script in `app/layout.tsx`, so the toggle beats the OS preference.

## Next.js 16 notes

This version differs from older training data. Read `node_modules/next/dist/docs/`
before writing framework code. In particular:

- `params` / `searchParams` / `cookies()` / `headers()` are **async only**.
  Use the generated `PageProps<'/route'>` and `LayoutProps<'/route'>` helpers;
  run `npx next typegen` if they are missing.
- `middleware.ts` is now **`proxy.ts`**, exporting `proxy` (or a default).
  The `edge` runtime is not supported there.
- Turbopack is the default for both `dev` and `build`.

## PocketBase

`lib/pocketbase.ts` is the only module that talks to it. Everything it returns
goes through `normalise()` first, because the restored backup predates two
fields the live collection has:

- `trackingNumber` and `createdBy` are **absent** on older records, not empty.
- Some descriptions carry `<p>` / `<br>` from an earlier rich-text field; the
  mobile tracker strips them on read and this app must agree, or the same order
  reads differently on each screen.

Writes replay the user's PocketBase token from the session — the app has no
credentials of its own and stores no passwords.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
