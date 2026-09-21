"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { StatusPill } from "@/components/StatusPill";
import { count, ORDERS, timeAgo } from "@/lib/date";
import {
  LOCATION_LABEL,
  LOCATION_ORDER,
  STATUS_BORDER,
  STATUS_LABEL,
  STATUS_ORDER,
} from "@/lib/labels";
import type { Order, OrderLocation, OrderStatus } from "@/lib/types";
import { useStoredView } from "@/lib/useStoredView";

const field =
  "rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";

export function OrdersView({ orders }: { orders: Order[] }) {
  const [view, chooseView] = useStoredView();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<OrderStatus | "">("");
  const [location, setLocation] = useState<OrderLocation | "">("");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (status && order.status !== status) return false;
      if (location && order.location !== location) return false;
      if (!needle) return true;
      return (
        order.client.toLowerCase().includes(needle) ||
        order.description.toLowerCase().includes(needle) ||
        order.trackingNumber.toLowerCase().includes(needle)
      );
    });
  }, [orders, query, status, location]);

  // Only the sources actually present are offered; a filter that can only
  // return nothing is worse than no filter.
  const usedLocations = useMemo(() => {
    const present = new Set(orders.map((o) => o.location));
    return LOCATION_ORDER.filter((l) => present.has(l));
  }, [orders]);

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="q" className="text-sm text-stone-700 dark:text-stone-300">
              Pretraga
            </label>
            <input
              id="q"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Klijent, opis ili broj pošiljke…"
              className={`${field} w-64`}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="s" className="text-sm text-stone-700 dark:text-stone-300">
              Status
            </label>
            <select
              id="s"
              value={status}
              onChange={(e) => setStatus(e.target.value as OrderStatus | "")}
              className={`${field} w-36`}
            >
              <option value="">Svi</option>
              {STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="l" className="text-sm text-stone-700 dark:text-stone-300">
              Lokacija
            </label>
            <select
              id="l"
              value={location}
              onChange={(e) => setLocation(e.target.value as OrderLocation | "")}
              className={`${field} w-44`}
            >
              <option value="">Sve</option>
              {usedLocations.map((l) => (
                <option key={l} value={l}>
                  {LOCATION_LABEL[l]}
                </option>
              ))}
            </select>
          </div>

          <div className="ml-auto flex overflow-hidden rounded-md border border-stone-300 dark:border-stone-600">
            {(["list", "board"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => chooseView(v)}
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
      </div>

      <p className="text-sm text-stone-500 dark:text-stone-400">
        Prikazano {filtered.length} od {count(orders.length, ORDERS)}
      </p>

      {filtered.length === 0 ? (
        <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
          Nijedan nalog ne odgovara filtru.
        </p>
      ) : view === "list" ? (
        <OrdersTable orders={filtered} />
      ) : (
        <OrdersBoard orders={filtered} />
      )}
    </div>
  );
}

function OrdersTable({ orders }: { orders: Order[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-stone-200 dark:border-stone-700">
            {["Klijent", "Status", "Lokacija", "Pošiljka", "Ažurirano"].map((h, i) => (
              <th
                key={h}
                className={`px-4 py-2.5 text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500 ${
                  i === 4 ? "text-right" : "text-left"
                } whitespace-nowrap`}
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
                <Link
                  href={`/nalozi/${order.id}`}
                  className="font-medium text-brass-700 hover:underline dark:text-brass-300"
                >
                  {order.client || "Bez imena"}
                </Link>
                {order.description && (
                  <span className="mt-0.5 block max-w-[44ch] truncate text-xs text-stone-500 dark:text-stone-400">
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
              <td className="px-4 py-3 align-middle font-mono text-xs whitespace-nowrap text-stone-500 dark:text-stone-400">
                {order.trackingNumber || "—"}
              </td>
              <td className="px-4 py-3 text-right align-middle tabular-nums whitespace-nowrap text-stone-500 dark:text-stone-400">
                {timeAgo(order.updated)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrdersBoard({ orders }: { orders: Order[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {STATUS_ORDER.map((status) => {
        const column = orders.filter((o) => o.status === status);
        return (
          <section key={status} className="flex min-w-0 flex-col gap-2.5">
            <header
              className={`flex items-center gap-2 border-b-2 pb-2 ${STATUS_BORDER[status]}`}
            >
              <h2 className="text-sm font-semibold">{STATUS_LABEL[status]}</h2>
              <span className="ml-auto rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 font-mono text-xs text-stone-500 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400">
                {column.length}
              </span>
            </header>

            {column.length === 0 ? (
              <p className="px-1 py-2 text-xs text-stone-400 dark:text-stone-500">
                Prazno.
              </p>
            ) : (
              column.map((order) => (
                <Link
                  key={order.id}
                  href={`/nalozi/${order.id}`}
                  className="block min-w-0 rounded-md border border-stone-200 bg-white p-3 hover:border-brass-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-700 dark:bg-stone-900 dark:hover:border-brass-400"
                >
                  <span className="block truncate text-sm font-medium">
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
                      {timeAgo(order.updated)}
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
