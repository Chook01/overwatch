import { LOCATION_LABEL, LOCATION_ORDER, STATUS_LABEL, STATUS_ORDER } from "@/lib/labels";

const field =
  "rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";

/**
 * A plain GET form. The filters live in the URL, so a filtered view can be
 * bookmarked and shared, the back button steps through it, and the server can
 * do the filtering — none of which works when the state is held in the client.
 */
export function OrdersFilters({
  status,
  location,
  search,
}: {
  status: string;
  location: string;
  search: string;
}) {
  return (
    <form
      method="get"
      action="/nalozi"
      className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="q" className="text-sm text-stone-700 dark:text-stone-300">
            Pretraga
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={search}
            placeholder="Klijent, opis ili broj pošiljke…"
            className={`${field} w-64`}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="status" className="text-sm text-stone-700 dark:text-stone-300">
            Status
          </label>
          <select id="status" name="status" defaultValue={status} className={`${field} w-40`}>
            <option value="active">Aktivni</option>
            <option value="all">Svi</option>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="lokacija" className="text-sm text-stone-700 dark:text-stone-300">
            Lokacija
          </label>
          <select id="lokacija" name="lokacija" defaultValue={location} className={`${field} w-44`}>
            <option value="">Sve</option>
            {LOCATION_ORDER.map((l) => (
              <option key={l} value={l}>
                {LOCATION_LABEL[l]}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          Primijeni
        </button>
      </div>
    </form>
  );
}
