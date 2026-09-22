"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { StatusPill } from "@/components/StatusPill";
import { recentlyChanged, timeAgo } from "@/lib/date";
import { LOCATION_LABEL, STATUS_BORDER, STATUS_LABEL, statusesFor } from "@/lib/labels";
import type { Order } from "@/lib/types";
import { useStoredView } from "@/lib/useStoredView";

export function OrdersResults(props: {
  orders: Order[];
  page: number;
  totalPages: number;
  /** The active status filter, so the board only draws columns it can fill. */
  status: string;
}) {
  return (
    <Suspense fallback={null}>
      <Results {...props} />
    </Suspense>
  );
}

function Results({
  orders,
  page,
  totalPages,
  status,
}: {
  orders: Order[];
  page: number;
  totalPages: number;
  status: string;
}) {
  const [view, setView] = useStoredView();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <div className="flex overflow-hidden rounded-md border border-stone-300 dark:border-stone-600">
          {(["list", "board"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={`px-4 py-2 text-sm ${
                view === v
                  ? "bg-brass-600 font-medium text-white dark:bg-brass-400 dark:text-stone-900"
                  : "bg-white text-stone-500 hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
              }`}
            >
              {v === "list" ? "Lista" : "Ploča"}
            </button>
          ))}
        </div>
      </div>

      {view === "list" ? (
        <Table orders={orders} />
      ) : (
        <>
          {totalPages > 1 && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400">
              Ploča prikazuje samo ovu stranicu ({orders.length} od{" "}
              {totalPages} stranica). Suzite filter da vidite cijelu sliku.
            </p>
          )}
          <Board orders={orders} status={status} />
        </>
      )}

      {totalPages > 1 && <Pager page={page} totalPages={totalPages} />}
    </div>
  );
}

/** Paging links carry the active filters, or page 2 would reset them. */
function Pager({ page, totalPages }: { page: number; totalPages: number }) {
  const params = useSearchParams();

  function href(target: number) {
    const next = new URLSearchParams(params);
    next.set("stranica", String(target));
    return `/nalozi?${next}`;
  }

  const link =
    "rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800";
  const disabled =
    "rounded-md border border-stone-200 px-3 py-1.5 text-sm text-stone-300 dark:border-stone-800 dark:text-stone-700";

  return (
    <nav className="flex items-center justify-center gap-3">
      {page > 1 ? (
        <Link href={href(page - 1)} className={link}>
          ← Prethodna
        </Link>
      ) : (
        <span className={disabled}>← Prethodna</span>
      )}
      <span className="text-sm tabular-nums text-stone-500 dark:text-stone-400">
        {page} / {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={href(page + 1)} className={link}>
          Sljedeća →
        </Link>
      ) : (
        <span className={disabled}>Sljedeća →</span>
      )}
    </nav>
  );
}

function Table({ orders }: { orders: Order[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-stone-200 dark:border-stone-700">
            {["Klijent", "Status", "Lokacija", "Cijena", "Pošiljka", "Kreirano"].map((h, i) => (
              <th
                key={h}
                className={`px-4 py-2.5 text-xs font-medium tracking-wide whitespace-nowrap text-stone-400 uppercase dark:text-stone-500 ${
                  i >= 3 && i !== 4 ? "text-right" : "text-left"
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr
              key={order.id}
              className="border-b border-stone-200 last:border-0 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800/50"
            >
              <td className="px-4 py-3 align-middle">
                <ChangedMark order={order} />
                <Link
                  href={`/nalozi/${order.id}`}
                  className="font-medium text-brass-700 hover:underline dark:text-brass-300"
                >
                  {order.client || "Bez imena"}
                </Link>
                {order.createdByName && (
                  <span className="ml-2 text-xs text-stone-400 dark:text-stone-500">
                    {order.createdByName}
                  </span>
                )}
                {order.description && (
                  <span className="mt-0.5 block max-w-[52ch] truncate text-xs text-stone-500 dark:text-stone-400">
                    {order.description}
                  </span>
                )}
              </td>
              <td className="px-4 py-3 align-middle">
                <StatusPill status={order.status} />
              </td>
              <td className="px-4 py-3 align-middle whitespace-nowrap text-stone-500 dark:text-stone-400">
                {LOCATION_LABEL[order.location]}
              </td>
              <td className="px-4 py-3 text-right align-middle whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">
                {order.price !== null ? `${order.price} KM` : "—"}
              </td>
              <td className="px-4 py-3 align-middle text-xs tracking-wide whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">
                {order.trackingNumber || "—"}
              </td>
              <td className="px-4 py-3 text-right align-middle tabular-nums whitespace-nowrap text-stone-500 dark:text-stone-400">
                {timeAgo(order.created)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Column counts a filter can produce, as literal classes. */
const GRID: Record<number, string> = {
  1: "md:grid-cols-1",
  2: "md:grid-cols-2",
  3: "md:grid-cols-2 xl:grid-cols-3",
  4: "md:grid-cols-2 xl:grid-cols-4",
};

function Board({ orders, status }: { orders: Order[]; status: string }) {
  // Columns come from the filter, not from every status that exists: under
  // "Aktivni" a Plaćeno column could never hold anything, and an always-empty
  // column reads as "nothing is paid" rather than "you filtered it out".
  const columns = statusesFor(status);

  return (
    // Written out as whole class names rather than built from the count:
    // Tailwind scans the source for literals and generates nothing for a
    // class assembled at runtime.
    <div className={`grid gap-4 ${GRID[columns.length] ?? GRID[4]}`}>
      {columns.map((status) => {
        const column = orders.filter((o) => o.status === status);
        return (
          <section key={status} className="flex min-w-0 flex-col gap-2.5">
            <header className={`flex items-center gap-2 border-b-2 pb-2 ${STATUS_BORDER[status]}`}>
              <h2 className="text-sm font-semibold">{STATUS_LABEL[status]}</h2>
              <span className="ml-auto rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-xs tabular-nums text-stone-500 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400">
                {column.length}
              </span>
            </header>

            {column.length === 0 ? (
              <p className="px-1 py-2 text-xs text-stone-400 dark:text-stone-500">Prazno.</p>
            ) : (
              column.map((order) => (
                <Link
                  key={order.id}
                  href={`/nalozi/${order.id}`}
                  className="block min-w-0 rounded-md border border-stone-200 bg-white p-3 hover:border-brass-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-700 dark:bg-stone-900 dark:hover:border-brass-400"
                >
                  <span className="block truncate text-sm font-medium">
                    <ChangedMark order={order} />
                    {order.client || "Bez imena"}
                  </span>
                  {order.description && (
                    <span className="mt-1 line-clamp-2 block text-xs text-stone-500 dark:text-stone-400">
                      {order.description}
                    </span>
                  )}
                  <span className="mt-2.5 flex items-center gap-2 text-xs text-stone-400 dark:text-stone-500">
                    <span className="truncate">{LOCATION_LABEL[order.location]}</span>
                    <span className="ml-auto whitespace-nowrap tabular-nums">
                      {timeAgo(order.created)}
                    </span>
                  </span>
                </Link>
              ))
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * A dot on an order that has been edited since it was written.
 *
 * The list is ordered by last touch but dated by creation, so a months-old
 * order can sit at the top with nothing explaining why. This says why without
 * putting a second date on the row.
 *
 * The dot carries a label rather than meaning by colour alone: it is three
 * pixels of brass, and that is not something everyone can see.
 */
function ChangedMark({ order }: { order: Order }) {
  if (!recentlyChanged(order.created, order.updated)) return null;
  return (
    <span className="mr-1.5 inline-flex items-baseline" title="Nedavno izmijenjeno">
      <span
        aria-hidden="true"
        className="inline-block size-1.5 rounded-full bg-brass-600 align-middle dark:bg-brass-400"
      />
      <span className="sr-only">Nedavno izmijenjeno.</span>
    </span>
  );
}
