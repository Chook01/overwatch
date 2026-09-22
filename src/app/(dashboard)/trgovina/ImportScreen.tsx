"use client";

import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/date";
import { importWooOrders, listPending, type PendingWooOrder } from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const legend =
  "text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";

export function ImportScreen({
  imported, lastImport,
}: {
  imported: number;
  lastImport: string | null;
}) {
  const [pending, setPending] = useState<PendingWooOrder[] | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [, startTransition] = useTransition();

  async function refresh() {
    setBusy(true);
    setNote(null);
    const result = await listPending();
    setBusy(false);
    if (result.error) {
      setIsError(true);
      setNote(result.error);
      setPending(null);
      return;
    }
    setIsError(false);
    setPending(result.pending ?? []);
    // Everything new is worth bringing across; unticking is the exception.
    setChosen(new Set((result.pending ?? []).map((o) => o.wooId)));
  }

  async function doImport() {
    setBusy(true);
    const result = await importWooOrders([...chosen]);
    setBusy(false);
    if (result.error) {
      setIsError(true);
      setNote(result.error);
      return;
    }
    setIsError(false);
    setNote(
      `Preneseno ${result.created} narudžbi.` +
        (result.failed ? ` Neuspjelo: ${result.failed}.` : ""),
    );
    setPending(null);
    setChosen(new Set());
    startTransition(() => {});
  }

  function toggle(wooId: number) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(wooId)) next.delete(wooId);
      else next.add(wooId);
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <div>
          <div className={legend}>Preneseno dosad</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{imported}</div>
        </div>
        <div>
          <div className={legend}>Zadnji prijenos</div>
          <div className="mt-0.5 text-sm text-stone-600 dark:text-stone-400">
            {lastImport ? formatDateTime(lastImport) : "—"}
          </div>
        </div>

        <div className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={busy}
            className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            {busy && pending === null ? "Provjera…" : "Provjeri trgovinu"}
          </button>
          {pending && pending.length > 0 && (
            <button
              type="button"
              onClick={doImport}
              disabled={busy || chosen.size === 0}
              className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
            >
              {busy ? "Prijenos…" : `Prenesi ${chosen.size}`}
            </button>
          )}
        </div>
      </section>

      {note && (
        <p
          className={`rounded-md border px-3 py-2 text-sm ${
            isError
              ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
              : "border-stone-200 bg-white text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
          }`}
        >
          {note}
        </p>
      )}

      {pending?.length === 0 && (
        <p className={`${card} text-center text-sm text-stone-500 dark:text-stone-400`}>
          Nema novih narudžbi u trgovini.
        </p>
      )}

      {pending && pending.length > 0 && (
        <ul className="flex flex-col gap-3">
          {pending.map((o) => (
            <li key={o.wooId} className={card}>
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={chosen.has(o.wooId)}
                  onChange={() => toggle(o.wooId)}
                  className="mt-1 size-4 shrink-0 accent-brass-600 dark:accent-brass-400"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-medium">{o.client}</span>
                    <span className="text-xs text-stone-500 dark:text-stone-400">
                      #{o.number} · {o.status} · {formatDateTime(o.createdAt)}
                    </span>
                    <span className="ml-auto shrink-0 font-medium tabular-nums">
                      {o.total} {o.currency}
                    </span>
                  </div>

                  <ul className="mt-2 flex flex-col gap-0.5 text-sm">
                    {o.items.map((item, i) => (
                      <li key={i} className="flex items-baseline gap-2">
                        <span className="tabular-nums text-stone-500 dark:text-stone-400">
                          {item.quantity}×
                        </span>
                        <span className="min-w-0 truncate">{item.product}</span>
                        <span className="ml-auto shrink-0 tabular-nums text-stone-500 dark:text-stone-400">
                          {item.unitPriceKm !== null ? `${item.unitPriceKm} ${o.currency}` : "—"}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {(o.address || o.phone) && (
                    <p className="mt-2 text-xs leading-relaxed whitespace-pre-line text-stone-500 dark:text-stone-400">
                      {[o.address, o.phone].filter(Boolean).join("\n")}
                    </p>
                  )}
                  {o.note && (
                    <p className="mt-2 text-xs text-stone-600 dark:text-stone-300">
                      <span className="font-medium">Napomena kupca:</span> {o.note}
                    </p>
                  )}
                </div>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
