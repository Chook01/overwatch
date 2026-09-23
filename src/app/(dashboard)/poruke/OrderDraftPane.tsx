"use client";

import type { OrderDraft } from "./actions";

const field =
  "w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const label = "mb-1 block text-xs text-stone-500 dark:text-stone-400";

const CONFIDENCE: Record<OrderDraft["confidence"], string> = {
  high: "visoka",
  medium: "srednja",
  low: "niska",
};

/**
 * A new order, beside the conversation it belongs to.
 *
 * Opens empty and instantly, filled only from what the browser already holds:
 * most threads are quicker to type than to explain to a model, and waiting two
 * seconds to be handed empty fields is worse than starting with them.
 *
 * "Popuni iz razgovora" is the extractor, on request. It reads a conversation
 * rather than a form — a price agreed three messages apart, an address typed
 * without a postcode — so it is wrong often enough that its answer belongs in
 * a draft someone checks, never straight in a record.
 */
export function OrderDraftPane({
  draft, onChange, onSave, onCancel, onReadWithAi, saving,
}: {
  draft: OrderDraft;
  onChange: (next: OrderDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  /** Fill the fields from the conversation, on request rather than by default. */
  onReadWithAi: () => void;
  saving: boolean;
}) {
  const set = (patch: Partial<OrderDraft>) => onChange({ ...draft, ...patch });
  // Whether anything has been read into the fields yet, so an untouched form
  // does not advertise a confidence it never had.
  const filled =
    Boolean(draft.customerName || draft.customerPhone || draft.customerAddress) ||
    draft.items.length > 0 ||
    draft.priceKm !== null;

  function setItem(index: number, patch: Partial<OrderDraft["items"][number]>) {
    set({
      items: draft.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  }

  return (
    <aside className="flex max-h-[70vh] flex-col overflow-y-auto rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-700 dark:bg-stone-900">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
        <h2 className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
          Novi nalog
        </h2>
        {filled && !draft.unread && (
          <span className="text-xs text-stone-500 dark:text-stone-400">
            pouzdanost {CONFIDENCE[draft.confidence]}
          </span>
        )}
        <button
          type="button"
          onClick={onReadWithAi}
          disabled={saving}
          className="ml-auto text-xs text-brass-700 hover:underline disabled:opacity-50 dark:text-brass-300"
        >
          {saving ? "Čitam…" : "Popuni iz razgovora"}
        </button>
      </div>

      {draft.unread && (
        <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Prepoznavanje nije uspjelo, pa su polja ostala prazna. Nalog se
          svejedno može napraviti.
        </p>
      )}

      {draft.discrepancies.length > 0 && (
        <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Izbačeno jer ne postoji u razgovoru: {draft.discrepancies.join(", ")}.
        </p>
      )}

      <div className="flex flex-col gap-2.5">
        <label className="block">
          <span className={label}>Klijent</span>
          <input value={draft.client} onChange={(e) => set({ client: e.target.value })}
            className={field} />
        </label>

        <label className="block">
          <span className={label}>Ime kupca</span>
          <input value={draft.customerName}
            onChange={(e) => set({ customerName: e.target.value })}
            placeholder="ime i prezime" className={field} />
        </label>

        <label className="block">
          <span className={label}>Telefon</span>
          <input value={draft.customerPhone}
            onChange={(e) => set({ customerPhone: e.target.value })}
            placeholder="broj telefona" className={field} />
        </label>

        <label className="block">
          <span className={label}>Adresa</span>
          <textarea value={draft.customerAddress} rows={3}
            onChange={(e) => set({ customerAddress: e.target.value })}
            placeholder="ulica, poštanski broj i mjesto" className={`${field} resize-y`} />
        </label>

        <div>
          <span className={label}>Stavke</span>
          {draft.items.length === 0 ? (
            <p className="text-xs text-stone-400 dark:text-stone-500">Nema stavki.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {draft.items.map((item, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_3rem_4.5rem] gap-1.5">
                  <input value={item.product}
                    onChange={(e) => setItem(i, { product: e.target.value })}
                    className={field} />
                  <input value={item.quantity} inputMode="numeric"
                    onChange={(e) => setItem(i, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                    className={`${field} tabular-nums`} />
                  <input
                    value={item.unitPriceKm ?? ""}
                    inputMode="decimal"
                    placeholder="KM"
                    onChange={(e) =>
                      setItem(i, {
                        unitPriceKm: e.target.value.trim() === "" ? null : Number(e.target.value.replace(",", ".")),
                      })
                    }
                    className={`${field} tabular-nums`}
                  />
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() =>
              set({ items: [...draft.items, { product: "", size: null, quantity: 1, unitPriceKm: null }] })
            }
            className="mt-1.5 text-xs text-brass-700 hover:underline dark:text-brass-300"
          >
            Dodaj stavku
          </button>
        </div>

        <label className="block">
          <span className={label}>Opis naloga</span>
          <textarea
            value={draft.note}
            rows={6}
            onChange={(e) => set({ note: e.target.value })}
            className={`${field} resize-y leading-relaxed`}
          />
        </label>

        <label className="block">
          <span className={label}>Ukupno (KM)</span>
          <input
            value={draft.priceKm ?? ""}
            inputMode="decimal"
            placeholder="0"
            onChange={(e) =>
              set({
                priceKm: e.target.value.trim() === "" ? null : Number(e.target.value.replace(",", ".")),
              })
            }
            className={`${field} w-32 tabular-nums`}
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-200 pt-3 dark:border-stone-700">
        <button type="button" onClick={onSave} disabled={saving}
          className="rounded-md bg-brass-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
          {saving ? "Spremam…" : "Spremi nalog"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving}
          className="rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
          Odustani
        </button>
      </div>

      <p className="mt-2 text-xs text-stone-400 dark:text-stone-500">
        Opis je cijeli razgovor; slobodno ga skratite prije spremanja.
      </p>
    </aside>
  );
}
