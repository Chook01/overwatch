"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { Proposal } from "@/lib/proposals";
import { acceptProposal, rejectProposal, runBatch, type RunState } from "./actions";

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
  pending, tally, remaining, batchSize, configured,
}: {
  pending: Proposal[];
  tally: Record<Proposal["status"], number>;
  remaining: number | null;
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

  function decide(orderId: string, accept: boolean) {
    setBusyId(orderId);
    void (accept ? acceptProposal(orderId) : rejectProposal(orderId)).then((r) => {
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
            <Link href="/postavke" className="text-sm text-brass-700 hover:underline dark:text-brass-300">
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
              busy={busyId === p.orderId}
              onAccept={() => decide(p.orderId, true)}
              onReject={() => decide(p.orderId, false)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ProposalCard({
  proposal, busy, onAccept, onReject,
}: {
  proposal: Proposal;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
}) {
  const e = proposal.extraction;
  const conf = CONFIDENCE[e.confidence];
  const total =
    e.totalPriceKm ??
    (e.items.some((i) => i.unitPriceKm !== null)
      ? e.items.reduce((s, i) => s + (i.unitPriceKm ?? 0) * i.quantity, 0)
      : null);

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
            onClick={onAccept}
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

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className={`${legend} mb-1.5`}>Opis naloga</p>
          <pre className="max-h-52 overflow-auto rounded-md border border-stone-200 bg-stone-50 p-3 text-xs leading-relaxed whitespace-pre-wrap text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300">
            {proposal.note}
          </pre>
        </div>

        <div className="flex flex-col gap-3">
          <div>
            <p className={`${legend} mb-1.5`}>Stavke</p>
            {e.items.length === 0 ? (
              <p className="text-sm text-stone-400 dark:text-stone-500">Nijedna prepoznata.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {e.items.map((item, i) => (
                  <li key={i} className="flex items-baseline gap-2">
                    <span className="tabular-nums text-stone-500 dark:text-stone-400">
                      {item.quantity}×
                    </span>
                    <span className="min-w-0 truncate">{item.product}</span>
                    {item.size && (
                      <span className="text-xs text-stone-500 dark:text-stone-400">({item.size})</span>
                    )}
                    <span className="ml-auto shrink-0 tabular-nums text-stone-500 dark:text-stone-400">
                      {item.unitPriceKm !== null ? `${item.unitPriceKm} KM` : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <dl className="flex flex-col gap-1.5 border-t border-stone-200 pt-3 text-sm dark:border-stone-700">
            <Row term="Ukupno" value={total !== null ? `${total} KM` : "—"} strong />
            <Row term="Kupac" value={e.customer.name ?? "—"} />
            <Row term="Telefon" value={e.customer.phone ?? "—"} />
            <Row
              term="Adresa"
              value={
                [e.customer.street, e.customer.postcode, e.customer.city]
                  .filter(Boolean)
                  .join(", ") || "—"
              }
            />
            {e.engraving && <Row term="Gravura" value={e.engraving} />}
            {e.unparsed && <Row term="Neraspoređeno" value={e.unparsed} />}
          </dl>
        </div>
      </div>
    </li>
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

function Row({ term, value, strong }: { term: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-stone-400 dark:text-stone-500">{term}</dt>
      <dd
        className={`m-0 min-w-0 text-right ${
          strong ? "font-medium tabular-nums" : "text-stone-700 dark:text-stone-300"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
