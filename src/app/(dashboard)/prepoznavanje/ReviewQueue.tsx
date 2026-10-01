"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { Proposal } from "@/lib/proposals";
import type { Extraction } from "@/lib/extract";
import { PhotoGrid, type PhotoRef } from "@/components/PhotoGrid";
import { acceptProposal, rejectProposal, rereadOrders, runBatch, type RunState } from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const legend =
  "text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";

const CONFIDENCE: Record<Proposal["extraction"]["confidence"], { label: string; cls: string }> = {
  high: { label: "Visoka", cls: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400" },
  medium: { label: "Srednja", cls: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400" },
  low: { label: "Niska", cls: "border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300" },
};

export function ReviewQueue({
  pending, context, tally, remaining, suspect, batchSize, configured,
}: {
  pending: Proposal[];
  /** The live order behind each proposal: its client name and photographs. */
  context: Record<string, { client: string; photos: PhotoRef[] }>;
  tally: Record<Proposal["status"], number>;
  remaining: number | null;
  /** Accepted orders recorded at a price of 0, which usually means unknown. */
  suspect: { id: string; client: string }[];
  batchSize: number;
  configured: boolean;
}) {
  const [run, setRun] = useState<RunState | null>(null);
  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function start() {
    setRunning(true);
    setRun(await runBatch());
    setRunning(false);
    startTransition(() => {});
  }

  async function reread() {
    setRunning(true);
    setRun(await rereadOrders(suspect.map((o) => o.id)));
    setRunning(false);
    startTransition(() => {});
  }

  function accept(orderId: string, edited: Extraction) {
    setBusyId(orderId);
    void acceptProposal(orderId, edited).then((r) => {
      setBusyId(null);
      if (r.error) setRun({ error: r.error });
    });
  }

  function reject(orderId: string) {
    setBusyId(orderId);
    void rejectProposal(orderId).then((r) => {
      setBusyId(null);
      if (r.error) setRun({ error: r.error });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <Stat label="Za pregled" value={tally.pending} />
        <Stat label="Prihvaćeno" value={tally.accepted} />
        <Stat label="Odbačeno" value={tally.rejected} />
        <Stat label="Još nepročitano" value={remaining ?? "—"} />

        <div className="ml-auto flex items-center gap-3">
          {!configured && (
            <Link href="/postavke?odjeljak=prepoznavanje" className="text-sm text-brass-700 hover:underline dark:text-brass-300">
              Prvo postavite ključ i model
            </Link>
          )}
          <button
            type="button"
            onClick={start}
            disabled={running || !configured}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
          >
            {running ? "Čitanje…" : `Pročitaj sljedećih ${batchSize}`}
          </button>
        </div>
      </section>

      {suspect.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-900 dark:bg-amber-950/40">
          <p className="font-medium text-amber-800 dark:text-amber-300">
            {suspect.length} prihvaćenih naloga ima cijenu 0
          </p>
          <p className="mt-1 text-amber-800/80 dark:text-amber-400/80">
            Ranije je 0 zapisivana kad cijena u opisu uopće ne postoji. Ponovno
            čitanje vraća ih u pregled s novim pravilima — {suspect.map((o) => o.client || "bez imena").slice(0, 4).join(", ")}
            {suspect.length > 4 ? ` i još ${suspect.length - 4}` : ""}.
          </p>
          <button
            type="button"
            onClick={reread}
            disabled={running || !configured}
            className="mt-3 rounded-md border border-amber-700 px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 disabled:opacity-50 dark:border-amber-600 dark:text-amber-300 dark:hover:bg-amber-950"
          >
            {running ? "Čitanje…" : `Ponovno pročitaj ${suspect.length}`}
          </button>
        </div>
      )}

      {run && (
        <p
          className={`rounded-md border px-3 py-2 text-sm ${
            run.error
              ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
              : "border-stone-200 bg-white text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
          }`}
        >
          {run.error ??
            `Pročitano ${run.ran} naloga za ${((run.ms ?? 0) / 1000).toFixed(1)} s.` +
              (run.failed ? ` Neuspjelo: ${run.failed}. ${run.firstError ?? ""}` : "")}
        </p>
      )}

      {pending.length === 0 ? (
        <p className={`${card} text-center text-sm text-stone-500 dark:text-stone-400`}>
          Nema prijedloga za pregled.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {pending.map((p) => (
            <ProposalCard
              key={p.orderId}
              proposal={p}
              client={context[p.orderId]?.client ?? ""}
              photos={context[p.orderId]?.photos ?? []}
              busy={busyId === p.orderId}
              onAccept={(edited) => accept(p.orderId, edited)}
              onReject={() => reject(p.orderId)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * No width here on purpose. `w-full` in a shared class wins over any `w-20`
 * added at the call site — they are the same specificity and Tailwind emits
 * `w-full` last — which silently collapsed the item rows. Width belongs to
 * whoever is doing the layout.
 */
const input =
  "min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";

/**
 * Numbers are read as they are typed, because a half-typed number is still a
 * number. Text is NOT: trimming during onChange means a trailing space is
 * removed and the controlled input is reset before the next character, so a
 * space can never be typed at all. Text is normalised once, on accept.
 */
const asNumber = (v: string) => {
  if (v.trim() === "") return null;
  const n = Number(v);
  // "-" and "1e" are what a number field hands back mid-typing.
  return Number.isFinite(n) ? n : null;
};

/** Empty means "no value" — applied when the edit is submitted, not while typing. */
const asText = (v: string | null) => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};

/** Tidy the draft on its way out: trim text, drop blanks, drop empty rows. */
function normalise(draft: Extraction): Extraction {
  return {
    ...draft,
    items: draft.items
      .map((i) => ({ ...i, product: (i.product ?? "").trim(), size: asText(i.size) }))
      .filter((i) => i.product !== ""),
    engraving: asText(draft.engraving),
    unparsed: asText(draft.unparsed),
    customer: {
      name: asText(draft.customer.name),
      street: asText(draft.customer.street),
      city: asText(draft.customer.city),
      postcode: asText(draft.customer.postcode),
      phone: asText(draft.customer.phone),
    },
  };
}

function ProposalCard({
  proposal, client, photos, busy, onAccept, onReject,
}: {
  proposal: Proposal;
  client: string;
  photos: PhotoRef[];
  busy: boolean;
  onAccept: (edited: Extraction) => void;
  onReject: () => void;
}) {
  // Seeded from the proposal, then owned by the reviewer. Editing here rather
  // than after accepting means a wrong reading never reaches the order at all.
  const [draft, setDraft] = useState<Extraction>(proposal.extraction);
  const conf = CONFIDENCE[proposal.extraction.confidence];

  const computed = draft.items.some((i) => i.unitPriceKm !== null)
    ? draft.items.reduce((s, i) => s + (i.unitPriceKm ?? 0) * i.quantity, 0)
    : null;
  const total = draft.totalPriceKm ?? computed;

  function setCustomer(field: keyof Extraction["customer"], value: string) {
    setDraft((d) => ({ ...d, customer: { ...d.customer, [field]: value } }));
  }

  function setItem(index: number, patch: Partial<Extraction["items"][number]>) {
    setDraft((d) => ({
      ...d,
      items: d.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  }

  return (
    <li className={card}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Link
          href={`/nalozi/${proposal.orderId}`}
          className="text-sm font-medium text-brass-700 hover:underline dark:text-brass-300"
        >
          Otvori nalog
        </Link>
        <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${conf.cls}`}>
          Pouzdanost: {conf.label}
        </span>
        {proposal.discrepancies.length > 0 && (
          <span
            className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400"
            title={proposal.discrepancies.map((d) => `${d.field}: ${d.value}`).join("\n")}
          >
            {proposal.discrepancies.length} vrijednost odbačena — nije u opisu
          </span>
        )}
        {proposal.error && (
          <span className="text-xs text-red-700 dark:text-red-400">{proposal.error}</span>
        )}

        <span className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={() => onAccept(normalise(draft))}
            disabled={busy}
            className="rounded-md bg-brass-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300"
          >
            {busy ? "…" : "Prihvati"}
          </button>
          <button
            type="button"
            onClick={onReject}
            disabled={busy}
            className="rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Odbaci
          </button>
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div>
            <p className={`${legend} mb-1`}>Klijent</p>
            <p className="mb-3 text-base font-semibold">
              {client || <span className="font-normal text-stone-400 dark:text-stone-500">Bez imena</span>}
            </p>

            <p className={`${legend} mb-1.5`}>Opis naloga</p>
            <pre className="max-h-52 overflow-auto rounded-md border border-stone-200 bg-stone-50 p-3 text-xs leading-relaxed whitespace-pre-wrap text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300">
              {proposal.note}
            </pre>
          </div>

          {photos.length > 0 && (
            <div>
              <p className={`${legend} mb-1.5`}>Fotografije naloga</p>
              <PhotoGrid photos={photos} />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <p className={legend}>Stavke</p>
              <button
                type="button"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    items: [...d.items, { product: "", size: null, quantity: 1, unitPriceKm: null }],
                  }))
                }
                className="text-xs text-brass-700 hover:underline dark:text-brass-300"
              >
                Dodaj stavku
              </button>
            </div>

            {draft.items.length === 0 ? (
              <p className="text-sm text-stone-400 dark:text-stone-500">Nijedna prepoznata.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {draft.items.map((item, i) => (
                  <li
                    key={i}
                    // Declared columns rather than four inputs negotiating in a
                    // flex row: the product name is the part worth the space.
                    className="grid grid-cols-[minmax(0,1fr)_4.5rem_3.25rem_5rem_1.5rem] items-center gap-1.5"
                  >
                    <input
                      aria-label="Proizvod"
                      value={item.product}
                      placeholder="Proizvod"
                      onChange={(e) => setItem(i, { product: e.target.value })}
                      className={input}
                    />
                    <input
                      aria-label="Veličina"
                      value={item.size ?? ""}
                      placeholder="vel."
                      onChange={(e) => setItem(i, { size: e.target.value })}
                      className={input}
                    />
                    <input
                      aria-label="Količina"
                      type="number"
                      min={1}
                      value={item.quantity}
                      onChange={(e) => setItem(i, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                      className={`${input} tabular-nums`}
                    />
                    <input
                      aria-label="Cijena po komadu"
                      type="number"
                      min={0}
                      step="0.01"
                      value={item.unitPriceKm ?? ""}
                      placeholder="KM"
                      onChange={(e) => setItem(i, { unitPriceKm: asNumber(e.target.value) })}
                      className={`${input} tabular-nums`}
                    />
                    <button
                      type="button"
                      aria-label="Ukloni stavku"
                      onClick={() =>
                        setDraft((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }))
                      }
                      className="rounded-md text-stone-400 hover:bg-stone-100 hover:text-red-700 dark:hover:bg-stone-800 dark:hover:text-red-400"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-2 border-t border-stone-200 pt-3 dark:border-stone-700">
            <Labelled label="Ukupno (KM)" hint={
              draft.totalPriceKm === null && computed !== null
                ? `Zbroj stavki: ${computed}`
                : undefined
            }>
              <input
                type="number"
                min={0}
                step="0.01"
                value={draft.totalPriceKm ?? ""}
                placeholder={computed !== null ? String(computed) : "—"}
                onChange={(e) => setDraft((d) => ({ ...d, totalPriceKm: asNumber(e.target.value) }))}
                className={`${input} w-full tabular-nums`}
              />
            </Labelled>

            <Labelled
              label="Kupac"
              hint={proposal.nameFromOrder ? "Preuzeto iz polja Klijent na nalogu." : undefined}
            >
              <input
                value={draft.customer.name ?? ""}
                onChange={(e) => setCustomer("name", e.target.value)}
                className={`${input} w-full`}
              />
            </Labelled>

            <Labelled label="Telefon">
              <input
                value={draft.customer.phone ?? ""}
                onChange={(e) => setCustomer("phone", e.target.value)}
                className={`${input} w-full`}
              />
            </Labelled>

            <Labelled label="Ulica">
              <input
                value={draft.customer.street ?? ""}
                onChange={(e) => setCustomer("street", e.target.value)}
                className={`${input} w-full`}
              />
            </Labelled>

            <div className="grid grid-cols-[6rem_1fr] gap-2">
              <Labelled label="Poštanski br.">
                <input
                  value={draft.customer.postcode ?? ""}
                  onChange={(e) => setCustomer("postcode", e.target.value)}
                  className={`${input} w-full tabular-nums`}
                />
              </Labelled>
              <Labelled label="Mjesto">
                <input
                  value={draft.customer.city ?? ""}
                  onChange={(e) => setCustomer("city", e.target.value)}
                  className={`${input} w-full`}
                />
              </Labelled>
            </div>

            <Labelled label="Gravura">
              <input
                value={draft.engraving ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, engraving: e.target.value }))}
                className={`${input} w-full`}
              />
            </Labelled>

            {draft.unparsed && (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                <span className="font-medium">Neraspoređeno:</span> {draft.unparsed}
              </p>
            )}

            <p className="pt-1 text-xs text-stone-500 dark:text-stone-400">
              Na nalog se upisuje{" "}
              <span className="font-medium tabular-nums text-stone-700 dark:text-stone-300">
                {total !== null ? `${total} KM` : "bez cijene"}
              </span>
              . Opis naloga ostaje nepromijenjen.
            </p>
          </div>
        </div>
      </div>
    </li>
  );
}

function Labelled({
  label, hint, children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-stone-500 dark:text-stone-400">{label}</span>
      {children}
      {hint && <span className="text-xs text-stone-400 dark:text-stone-500">{hint}</span>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <div className={legend}>{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

