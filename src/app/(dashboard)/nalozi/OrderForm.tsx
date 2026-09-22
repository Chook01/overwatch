"use client";

import Link from "next/link";
import { PhotoGrid, type PhotoRef } from "@/components/PhotoGrid";
import { Toast } from "@/components/Toast";
import { useActionState, useMemo, useState } from "react";
import { extractDraft, saveOrder, removeOrder, trackParcel, type ActionState } from "./actions";
import { StatusPill } from "@/components/StatusPill";
import { formatDateTime } from "@/lib/date";
import { LOCATION_LABEL, LOCATION_ORDER, STATUS_ORDER } from "@/lib/labels";
import type { Order, OrderItem, OrderLocation, OrderStatus, TrackingEvent } from "@/lib/types";

const field =
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const label = "text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";
const itemInput =
  "min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const card = "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";

export function OrderForm({
  order,
  photos,
}: {
  /** Null when creating; the form is the same either way. */
  order: Order | null;
  /** Pre-built file URLs — the component never talks to PocketBase. */
  photos: PhotoRef[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    saveOrder.bind(null, order?.id ?? null),
    {},
  );

  const [status, setStatus] = useState<OrderStatus>(order?.status ?? "order");
  const [tracking, setTracking] = useState(order?.trackingNumber ?? "");

  // Controlled so a reading of a pasted message can fill them. Seeded from the
  // order when editing, empty when writing a new one.
  const [client, setClient] = useState(order?.client ?? "");
  const [description, setDescription] = useState(order?.description ?? "");
  const [price, setPrice] = useState(order?.price != null ? String(order.price) : "");
  const [customerName, setCustomerName] = useState(order?.customerName ?? "");
  const [customerPhone, setCustomerPhone] = useState(order?.customerPhone ?? "");
  const [customerAddress, setCustomerAddress] = useState(order?.customerAddress ?? "");
  const [items, setItems] = useState<OrderItem[]>(order?.items ?? []);
  const [location, setLocation] = useState<OrderLocation>(order?.location ?? "unknown");
  /** Files are write-only in the DOM, so choosing one is tracked separately. */
  const [hasNewPhotos, setHasNewPhotos] = useState(false);

  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);

  /**
   * Whether anything differs from the order as loaded.
   *
   * Compared against the props rather than tracked as a flag, so saving — which
   * revalidates and hands down the saved order — makes this false again on its
   * own. A flag would have to be reset by hand and would drift.
   */
  const dirty = useMemo(() => {
    const itemsNow = JSON.stringify(items);
    if (!order) {
      // Nothing to differ from; a new order is savable once it has a client.
      return client.trim().length > 0;
    }
    return (
      client !== order.client ||
      description !== order.description ||
      status !== order.status ||
      location !== order.location ||
      tracking !== order.trackingNumber ||
      price !== (order.price != null ? String(order.price) : "") ||
      customerName !== order.customerName ||
      customerPhone !== order.customerPhone ||
      customerAddress !== order.customerAddress ||
      itemsNow !== JSON.stringify(order.items) ||
      hasNewPhotos
    );
  }, [
    order, client, description, status, location, tracking, price,
    customerName, customerPhone, customerAddress, items, hasNewPhotos,
  ]);

  /**
   * Read the description that is already in the box. A pasted message is the
   * description — there is no separate field to paste into, and asking for one
   * would mean typing the same text twice.
   */
  async function readDescription() {
    setReading(true);
    setReadNote(null);
    const result = await extractDraft(description);
    setReading(false);

    if (result.error || !result.extraction) {
      setReadNote(result.error ?? "Čitanje nije uspjelo.");
      return;
    }

    const e = result.extraction;
    // Only empty fields are filled. Anything already typed is the person's and
    // a reading does not get to overwrite it.
    if (e.customer.name && !client.trim()) setClient(e.customer.name);
    if (e.customer.name && !customerName.trim()) setCustomerName(e.customer.name);
    if (e.customer.phone && !customerPhone.trim()) setCustomerPhone(e.customer.phone);

    const address = [
      e.customer.street,
      [e.customer.postcode, e.customer.city].filter(Boolean).join(" "),
    ].filter((l) => l && l.trim()).join("\n");
    if (address && !customerAddress.trim()) setCustomerAddress(address);

    const priced = e.items.filter((i) => i.unitPriceKm !== null);
    const total =
      e.totalPriceKm !== null && e.totalPriceKm !== 0
        ? e.totalPriceKm
        : priced.length
          ? priced.reduce((sum, i) => sum + (i.unitPriceKm ?? 0) * i.quantity, 0)
          : null;
    if (total !== null && !price.trim()) setPrice(String(total));

    if (e.items.length && items.length === 0) setItems(e.items);

    const found = [
      e.customer.name && "kupac",
      e.customer.phone && "telefon",
      address && "adresa",
      total !== null && "cijena",
      e.items.length ? `${e.items.length} stavki` : null,
    ].filter(Boolean);

    setReadNote(
      found.length
        ? `Prepoznato: ${found.join(", ")}.${result.discrepancies ? ` ${result.discrepancies} vrijednost odbačena jer nije u tekstu.` : ""} Provjerite prije spremanja.`
        : "Ništa nije prepoznato u ovom tekstu.",
    );
  }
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
            disabled={pending || !dirty}
            title={dirty ? undefined : "Nema promjena za spremanje"}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
          >
            {pending ? "Spremanje…" : dirty ? "Spremi" : "Spremljeno"}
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

      <Toast token={state.savedAt ?? 0} message="Nalog je spremljen." />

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
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                  className={field}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="location" className={label}>Lokacija / izvor</label>
                <select
                  id="location"
                  name="location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value as OrderLocation)}
                  className={field}
                >
                  {LOCATION_ORDER.map((l: OrderLocation) => (
                    <option key={l} value={l}>{LOCATION_LABEL[l]}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="description" className={label}>Opis narudžbe</label>
                <button
                  type="button"
                  onClick={readDescription}
                  disabled={reading || !description.trim()}
                  className="rounded-md border border-stone-300 px-2.5 py-1 text-xs text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
                >
                  {reading ? "Čitam…" : "Pročitaj i popuni"}
                </button>
              </div>
              <textarea
                id="description"
                name="description"
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={`${field} resize-y leading-relaxed`}
              />
              {readNote && (
                <p className="text-xs text-stone-500 dark:text-stone-400">{readNote}</p>
              )}
            </div>
          </div>

          <div className={card}>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-stone-700 dark:text-stone-300">
                Cijena i kupac
              </h2>
              <span className="text-xs text-stone-400 dark:text-stone-500">
                {order?.extractedAt
                  ? `Prepoznato iz opisa ${formatDateTime(order.extractedAt)}`
                  : "Nije prepoznato iz opisa"}
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="price" className={label}>Cijena (KM)</label>
                <input
                  id="price"
                  name="price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className={`${field} tabular-nums`}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="customerName" className={label}>Kupac</label>
                <input
                  id="customerName"
                  name="customerName"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className={field}
                />
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="customerPhone" className={label}>Telefon</label>
                <input
                  id="customerPhone"
                  name="customerPhone"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className={field}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="customerAddress" className={label}>Adresa</label>
                <textarea
                  id="customerAddress"
                  name="customerAddress"
                  rows={3}
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  className={`${field} resize-y leading-relaxed`}
                />
              </div>
            </div>

            <input type="hidden" name="items" value={JSON.stringify(items)} />

            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <p className={label}>Stavke</p>
                <button
                  type="button"
                  onClick={() =>
                    setItems((list) => [
                      ...list,
                      { product: "", size: null, quantity: 1, unitPriceKm: null },
                    ])
                  }
                  className="text-xs text-brass-700 hover:underline dark:text-brass-300"
                >
                  Dodaj stavku
                </button>
              </div>

              {items.length === 0 ? (
                <p className="text-sm text-stone-400 dark:text-stone-500">
                  Nijedna stavka. Pročitajte opis ili je dodajte ručno.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {items.map((item, i) => {
                    const patch = (p: Partial<OrderItem>) =>
                      setItems((list) => list.map((it, j) => (j === i ? { ...it, ...p } : it)));
                    return (
                      <li
                        key={i}
                        className="grid grid-cols-[minmax(0,1fr)_4.5rem_3.25rem_5rem_1.5rem] items-center gap-1.5"
                      >
                        <input
                          aria-label="Proizvod"
                          placeholder="Proizvod"
                          value={item.product}
                          onChange={(e) => patch({ product: e.target.value })}
                          className={itemInput}
                        />
                        <input
                          aria-label="Veličina"
                          placeholder="vel."
                          value={item.size ?? ""}
                          onChange={(e) => patch({ size: e.target.value || null })}
                          className={itemInput}
                        />
                        <input
                          aria-label="Količina"
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) => patch({ quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className={`${itemInput} tabular-nums`}
                        />
                        <input
                          aria-label="Cijena po komadu"
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder="KM"
                          value={item.unitPriceKm ?? ""}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            patch({
                              unitPriceKm:
                                e.target.value.trim() === "" || !Number.isFinite(n) ? null : n,
                            });
                          }}
                          className={`${itemInput} tabular-nums`}
                        />
                        <button
                          type="button"
                          aria-label="Ukloni stavku"
                          onClick={() => setItems((list) => list.filter((_, j) => j !== i))}
                          className="rounded-md text-stone-400 hover:text-red-700 dark:hover:text-red-400"
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                            <path d="M6 6l12 12M18 6L6 18" />
                          </svg>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

          </div>

          <div className={card}>
            <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">
              Fotografije {photos.length > 0 && `(${photos.length})`}
            </h2>
            <PhotoGrid photos={photos} />
            <div className="mt-3 flex flex-col gap-1.5">
              <label htmlFor="photos" className={label}>Dodaj fotografije</label>
              <input
                id="photos"
                name="photos"
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => setHasNewPhotos((e.target.files?.length ?? 0) > 0)}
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
                {order.price !== null && (
                  <Row term="Cijena" value={`${order.price} KM`} />
                )}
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
