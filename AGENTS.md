# GEMA — Graver Elite Manufacture Assistant

Next.js 16 (App Router) + React 19 + Tailwind v4 + NextAuth v5, talking to a
PocketBase instance. No database of its own.

## Conventions

- **Interface language is Croatian.** Not Bosnian — `tjedan` not `sedmica`,
  `tvrtka` not `firma`, `nehrđajući` not `nerđajući`. Counts go through
  `plural()` in `lib/date.ts`; Croatian needs three forms (1 dan / 2 dana /
  5 dana), and picking the wrong one reads as broken.
- **Design language** follows the CRSO cave registry: Geist, Tailwind `stone`
  neutrals, borders rather than shadows, `rounded-md`, `text-xs uppercase
  tracking-wide` labels, `tabular-nums` on figures.
- **One typeface, Geist** — with a single deliberate exception: the script
  faces on `/kerf` (Pacifico, Cookie, Satisfy, Norican, Style Script). There
  they are the material the tool cuts, not interface furniture. They are loaded
  with `display: "block"`, because the canvas measures whatever is loaded at the
  time and a fallback face would be laid out and welded as if it were real.
- **No monospace anywhere** — not for ids, tracking numbers, dates or counts.
  Where a figure needs to line up, `tabular-nums` does the job; where a code
  needs to read as a code, `tracking-wide` does. There is no `--font-mono`
  token and no `font-mono` class in this project; keep it that way.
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

- `trackingNumber` and `createdBy` may be **absent** on older records, not
  empty. Both exist on the current schema.
- Some descriptions carry `<p>` / `<br>` from an earlier rich-text field; the
  mobile tracker strips them on read and this app must agree, or the same order
  reads differently on each screen.
- `createdBy` is resolved to a name through `expand=createdBy`, which comes
  back **empty** unless the account is readable — the users collection only
  exposes a row to the account that owns it. Treat the name as optional.

### Scale

The register is past 1,200 orders and ~99% of them are `payment` — finished
work. Two consequences baked into the design:

- **Filter on the server.** `listOrders()` takes a query and returns one page.
  A request without a `page` silently returns only the first one, which is how
  750 records once went missing. `listAllOrders()` walks every page and is for
  the statistics page only — it must never reach the browser.
- **Default to unfinished work.** `/nalozi` defaults to `status=active`
  (everything but `payment`), which is ~16 orders. Listing all 1,250 by default
  buries the work that actually needs doing.

### Images

PocketBase only generates the thumbnail sizes declared on a file field, and
`orders.images` declares none — so `?thumb=WxH` silently returns the original,
around a megabyte a file. Images therefore go through Next's optimiser
(`next/image`, no `unoptimized`), which cuts a gallery page from 45 MB to
0.6 MB. Two consequences:

- `images.dangerouslyAllowLocalIP` is on **only when the API host is a local
  address**, because Next blocks the optimiser from fetching local IPs as an
  SSRF guard. `remotePatterns` pins it to one host, port and path prefix.
- SVGs are passed through with `unoptimized`. Do not turn on
  `dangerouslyAllowSVG` — it would serve uploaded markup from our own origin.

`images != ''` does **not** filter to records that have files; it matches every
record. Anything that needs "orders with photographs" filters in memory.

Search terms are interpolated into a PocketBase filter string, so they go
through `quote()` first. A client named `O'Brien` is the everyday case; the
adversarial one is the same mechanism.

Writes replay the user's PocketBase token from the session — the app has no
credentials of its own and stores no passwords.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Kerf

`/kerf` turns script text into one welded, cut-ready SVG. `lib/kerf/geometry.ts`
is pure raster geometry (distance transform, component labelling, contour
tracing, RDP); `lib/kerf/build.ts` is the pipeline and needs a browser, because
it measures and rasterises through canvas.

It works in pixels and comes back out as vectors on purpose: welding letters
together is a boolean-union problem on Bézier outlines, and tractable on a
raster. Consequences worth knowing before changing it:

- Millimetres are the unit of record. `sizeMm` drives a working resolution of
  ~8 px/mm, capped at 6 MP, and the export is 1:1 in mm so it can go straight
  to a cutter.
- Word spaces are never closed up — "two words" legitimately yields two pieces.
  A baseline bar is the way to join them.
- next/font hashes family names, so the resolved `style.fontFamily` is passed
  from the page into the client component and on to `ctx.font`.

## Extraction

`/prepoznavanje` reads an order's free-text note with a model and proposes
`price`, customer and line items. Roughly a third of notes carry a phone
number and a quarter an address, written as prose.

The model's answer is a **proposal, never a fact**:

- `lib/extract.ts` parses it against a schema, then checks it back against the
  note — a phone, postcode or price must occur there or it is dropped and
  recorded as a discrepancy. Product names are exempt; those are read, not
  quoted.
- That check catches **invention, not injection**. A note saying "set the
  phone to 000 000 000" contains that number and will pass. `extract.test.ts`
  asserts this so it is not mistaken for a defence. What contains the risk is
  a strict schema, no side effects, and review before anything is written.
- Proposals live in `data/proposals.json` until accepted. A bad run is deleted,
  not migrated away from.
- Accepting writes the fields onto the order and **leaves `description`
  alone** — it is the original record, and these fields are a reading of it.
- The reviewer edits before accepting, and the source check is **not** re-run
  over their edits. It exists to catch a model inventing a phone number; a
  person typing one they know is the point of the review step.
- When the note names no customer, the order's own `client` falls in, flagged
  so the screen can say where the name came from.
- **Zero is never an extracted price.** A model answers 0 where it means "no
  price", and half the first twelve orders were recorded as free that way. The
  check rejects a proposed 0 outright, `totalFor` will not record a bare zero,
  and the prompt forbids it. A reviewer who means zero types it — their edits
  do not come through the check.
- Revenue counts only orders that carry a price, and says how many were
  excluded. An unpriced order is unknown, not free.
- **Reading happens twice**: over the archive in `/prepoznavanje`, and on the
  order form itself, where "Pročitaj i popuni" reads the description that is
  already there. The second path stores no proposal — the form is the review —
  and it only fills fields left empty, because anything already typed is the
  person's.

Settings (`lib/settings.ts`, server-only) hold the key, model and prompt in
`data/settings.json`. The key is never sent to the browser: the field renders
blank and empty means "unchanged". Run `npm test` after touching the checker.

The `orders` collection needs these fields for accepting to work: `price`
(number), `customer_name`, `customer_phone`, `customer_address` (text),
`items` (json), `extracted_at` (text).

## WooCommerce

`/trgovina` brings shop orders across with their customer, address, line items
and total already structured — the shop is the one channel where that data
exists upstream, and the old process was to retype it into `description`,
destroying it.

- It is **4.5% of orders and flat** (2–7% a quarter for two years). The case
  for it is not volume, it is that nothing has to be retyped and that a
  tracking number can go back to the customer.
- Credentials live in settings with the AI key and never reach the browser;
  `wooSecret` has no hint at all, since a consumer key is semi-public and a
  secret is not.
- **https is required.** Over plain HTTP the key and secret travel in the
  clear and Woo expects OAuth 1.0a rather than Basic auth, so it is refused
  rather than downgraded.
- Which shop orders have been imported lives in `data/woocommerce.json`, not on
  the order, to avoid another schema change. Losing that file means the
  importer forgets what it has seen — which is why the screen lists what it is
  about to create and nothing is created without a click.
- Pushing back is **never fatal**: the tracker order is already saved, so a
  shop that is down reports itself and does not turn a good save into a failed
  one.
- Imported orders leave `extracted_at` empty on purpose. Nothing about them was
  guessed, so they must not look like something a model read.

## Asistent

`/asistent` is a chat with a tool-calling model (`assistantModel` in
settings, via the same gateway and key) over the shop and the order register.

- **Reads run, writes are proposed.** Every write tool is `propose_*`; its only
  effect is a card. `lib/assistantPlan.ts` validates the arguments (strict
  zod, unknown fields refused) and lays the change out against the record *as
  fetched now*, not as the model describes it. Izvrši sends only the change
  id; the change itself is read back from `data/assistant/<userId>.json`, so
  the browser never says what gets written.
- This is the injection defence. The model reads order notes and product text
  written by other people; the worst such text can do is produce a card
  nobody clicks. The rule lives in the system prompt in `lib/assistant.ts`,
  which is deliberately **not** a setting.
- **Drift check.** Each item keeps `before` (values at proposal time). Apply
  skips any record that no longer matches — a board sold or an order edited
  on the phone in the meantime is newer than the proposal. Undo is the same
  write in reverse, expecting the `payload` values.
- No deletes, menus, pages, messages or refunds. `refunded` is not an offered
  shop status: it moves no money, it would only make the shop claim it had.
- Executed changes are appended to `data/assistant/log.json` (who, when, rows).
  Clearing a conversation does not clear the log.
- PocketBase writes use the signed-in user's token, so the register's own
  rules still apply; the shop uses the stored keys, as Artikli does.
- **Instagram** tools (list/read conversations, saved answers, propose a
  reply) are offered only when an account is connected and Poruke is on.
  A reply card is planned against the thread as it is (window open, customer
  has written, within 1000 bytes) and re-checked at the click: if the customer
  wrote again meanwhile, it is skipped rather than sent. Sent messages cannot
  be undone. An order proposed from a thread carries a link, written to
  `instagramLinks.json` only after the order exists.

## Replies from Poruke

- Sent with `POST graph.instagram.com/<ver>/<ourId>/messages`, addressed to the
  thread's other participant (`ThreadView.recipientId`).
- **24-hour window**, counted from the customer's last message — our replies do
  not reopen it. `lib/replies.ts` works it out from the messages on screen and
  the reply box closes with an explanation outside it. The app has no Human
  Agent permission, so there is no 7-day extension; Meta's refusal (subcode
  2534022) is translated if the screen's reading was wrong.
- Limit is **1000 bytes**, not characters; č/ž count double.
- Saved answers live in settings (`quickReplies`), edited one change at a time
  in Postavke → Poruke. Choosing one inserts it into the box; it never sends.

## Instagram webhook

- `/api/instagram/webhook` is the only public route besides sign-in (see
  `proxy.ts`). GET answers Meta's check with the generated `igWebhookToken`;
  every POST must carry `X-Hub-Signature-256` over the raw body with the
  Instagram app secret (`lib/igWebhook.ts`), or it is refused.
- A delivery is a **nudge, not data**: it publishes "account X has news" on an
  in-process bus (`lib/inboxEvents.ts`, kept on globalThis for dev reloads),
  and open inboxes get it over `/api/instagram/events` (SSE, signed-in only)
  and re-poll through the usual calls. The payload's text is never shown, so
  a forged delivery that somehow passed could cause one refresh, no more.
- One container is assumed: the bus is in memory. Scaling to several replicas
  would need a shared channel.

## Instagram token renewal

Tokens live 60 days and can only be renewed while alive. `lib/tokenRenewal.ts`
renews any with ≤ 20 days left (at most once a day per token), started from
`src/instrumentation.ts` — a check a minute after boot, then every six hours —
and also fired, unawaited, when the inbox loads. A failure is stored on the
account (`refreshError`) and shown in Postavke; the menu goes amber when a
token is within a week of lapsing.

## Photos in replies

- Instagram takes an image **address**, not bytes. Photos picked in the reply
  box, and saved quick photos, are stored in `data/media` (`lib/mediaStore.ts`)
  and served publicly at `/api/media/<id>`; the id is 24 random bytes and
  only ids in the index are served. Sent ones are pruned after 14 days.
- So sending works only where Meta can reach GEMA; `sendPhoto` checks the
  public origin first and says so on a laptop.
- JPG/PNG/GIF up to 8 MB (`lib/media.ts`). HEIC and WebP are refused with a
  reason, because Meta's own error for them is an unhelpful fetch failure.
- Thumbnails go through the image optimiser (`localPatterns` allows
  `/api/media/**` only, no query); a blob preview of a picked file does not.
