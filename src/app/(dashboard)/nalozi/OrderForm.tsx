"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState, useState } from "react";
import { saveOrder, removeOrder, trackParcel, type ActionState } from "./actions";
import { StatusPill } from "@/components/StatusPill";
import { formatDateTime } from "@/lib/date";
import { LOCATION_LABEL, LOCATION_ORDER, STATUS_ORDER } from "@/lib/labels";
import type { Order, OrderLocation, OrderStatus, TrackingEvent } from "@/lib/types";

const field =
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const label = "text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";
const card = "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";

export function OrderForm({
  order,
  photos,
}: {
  /** Null when creating; the form is the same either way. */
  order: Order | null;
  /** Pre-built thumbnail URLs — the component never talks to PocketBase. */
  photos: { thumb: string; full: string }[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    saveOrder.bind(null, order?.id ?? null),
    {},
  );

  const [status, setStatus] = useState<OrderStatus>(order?.status ?? "order");
  const [tracking, setTracking] = useState(order?.trackingNumber ?? "");
  const [events, setEvents] = useState<TrackingEvent[] | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [tracking_, setTracking_] = useState(false);

  async function lookUp() {
    setTracking_(true);
    setTrackError(null);
    const result = await trackParcel(tracking);
    setTracking_(false);
    if (result.error) {
      setTrackError(result.error);
      setEvents(null);
      return;
    }
    setEvents(result.events ?? []);
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">
            {order ? order.client || "Bez imena" : "Novi nalog"}
          </h1>
          <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
            {order ? (
              <>
                <span className="text-xs tracking-wide">{order.id}</span>
                {" · "}
                {formatDateTime(order.created)}
              </>
            ) : (
              "Popunite podatke i spremite."
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
          >
            {pending ? "Spremanje…" : "Spremi"}
          </button>
          <Link
            href="/nalozi"
            className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Otkaži
          </Link>
          {order && <DeleteButton id={order.id} client={order.client} />}
        </div>
      </div>

      {state.error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {state.error}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <div className={card}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="client" className={label}>Ime klijenta</label>
                <input
                  id="client"
                  name="client"
                  required
                  defaultValue={order?.client ?? ""}
                  className={field}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="location" className={label}>Lokacija / izvor</label>
                <select
                  id="location"
                  name="location"
                  defaultValue={order?.location ?? "unknown"}
                  className={field}
                >
                  {LOCATION_ORDER.map((l: OrderLocation) => (
                    <option key={l} value={l}>{LOCATION_LABEL[l]}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-1.5">
              <label htmlFor="description" className={label}>Opis narudžbe</label>
              <textarea
                id="description"
                name="description"
                rows={5}
                defaultValue={order?.description ?? ""}
                className={`${field} resize-y leading-relaxed`}
              />
            </div>
          </div>

          <div className={card}>
            <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">
              Fotografije {photos.length > 0 && `(${photos.length})`}
            </h2>
            <div className="flex flex-wrap gap-2">
              {photos.map((photo) => (
                <a
                  key={photo.thumb}
                  href={photo.full}
                  target="_blank"
                  rel="noreferrer"
                  className="block overflow-hidden rounded-md border border-stone-300 hover:border-brass-600 dark:border-stone-600 dark:hover:border-brass-400"
                >
                  <Image
                    src={photo.thumb}
                    alt=""
                    width={84}
                    height={64}
                    className="h-16 w-21 object-cover"
                    unoptimized
                  />
                </a>
              ))}
            </div>
            <div className="mt-3 flex flex-col gap-1.5">
              <label htmlFor="photos" className={label}>Dodaj fotografije</label>
              <input
                id="photos"
                name="photos"
                type="file"
                accept="image/*"
                multiple
                className="text-sm text-stone-600 file:mr-3 file:rounded-md file:border file:border-stone-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:text-stone-700 dark:text-stone-400 dark:file:border-stone-600 dark:file:bg-stone-900 dark:file:text-stone-300"
              />
            </div>
          </div>

          <div className={card}>
            <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">
              Praćenje pošiljke
            </h2>
            <div className="flex gap-2">
              <input
                name="trackingNumber"
                value={tracking}
                onChange={(e) => setTracking(e.target.value)}
                placeholder="BH…"
                className={`${field} tracking-wide tabular-nums`}
              />
              <button
                type="button"
                onClick={lookUp}
                disabled={tracking_ || !tracking.trim()}
                className="shrink-0 rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
              >
                {tracking_ ? "Provjera…" : "Prati"}
              </button>
            </div>

            {trackError && (
              <p className="mt-3 text-sm text-red-700 dark:text-red-400">{trackError}</p>
            )}

            {events && events.length === 0 && (
              <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
                Nema zabilježenih događaja za ovaj broj.
              </p>
            )}

            {events && events.length > 0 && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-700">
                      {["Lokacija", "Status", "Vrijeme"].map((h, i) => (
                        <th
                          key={h}
                          className={`px-2 py-2 text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500 ${i === 2 ? "text-right" : "text-left"}`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event, i) => (
                      <tr key={i} className="border-b border-stone-200 last:border-0 dark:border-stone-700">
                        <td className="px-2 py-2">{event.location}</td>
                        <td className="px-2 py-2 text-stone-500 dark:text-stone-400">{event.statusName}</td>
                        <td className="px-2 py-2 text-right text-xs whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">
                          {formatDateTime(event.statusTime)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className={card}>
            <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">Status</h2>
            <input type="hidden" name="status" value={status} />
            <div className="flex flex-col gap-1.5">
              {STATUS_ORDER.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  aria-pressed={status === s}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 ${
                    status === s
                      ? "border-brass-600 bg-brass-50 dark:border-brass-400 dark:bg-stone-800"
                      : "border-transparent hover:bg-stone-50 dark:hover:bg-stone-800/60"
                  }`}
                >
                  <StatusPill status={s} />
                </button>
              ))}
            </div>
          </div>

          {order && (
            <div className={card}>
              <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">Podaci</h2>
              <dl className="flex flex-col gap-2 text-sm">
                <Row term="Kreirano" value={formatDateTime(order.created)} />
                <Row term="Ažurirano" value={formatDateTime(order.updated)} />
                {order.createdByName && (
                  <Row term="Kreirao" value={order.createdByName} />
                )}
                <Row term="Fotografije" value={String(order.images.length)} />
              </dl>
            </div>
          )}
        </div>
      </div>
    </form>
  );
}

function Row({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-stone-400 dark:text-stone-500">{term}</dt>
      <dd className="m-0 text-xs tabular-nums text-stone-600 dark:text-stone-400">{value}</dd>
    </div>
  );
}

function DeleteButton({ id, client }: { id: string; client: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        // Deleting is not undoable in PocketBase, so it asks — and names the
        // order, because "Jeste li sigurni?" alone is easy to click past.
        if (confirm(`Obrisati nalog "${client || "Bez imena"}"? Ovo se ne može poništiti.`)) {
          void removeOrder(id);
        }
      }}
      className="rounded-md border border-red-300 px-3 py-2 text-sm text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
    >
      Obriši
    </button>
  );
}
