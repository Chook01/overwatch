import Link from "next/link";
import { auth } from "@/auth";
import { listOrders, PbError, type OrderQuery } from "@/lib/pocketbase";
import { count, ORDERS } from "@/lib/date";
import { LOCATION_LABEL, STATUS_ORDER } from "@/lib/labels";
import type { OrderLocation, OrderStatus } from "@/lib/types";
import { OrdersFilters } from "./OrdersFilters";
import { OrdersResults } from "./OrdersResults";

const PER_PAGE = 50;

const STATUS_VALUES = new Set<string>([...STATUS_ORDER, "active", "all"]);
const LOCATION_VALUES = new Set<string>(Object.keys(LOCATION_LABEL));

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function NaloziPage(props: PageProps<"/nalozi">) {
  const params = await props.searchParams;

  // Anything unrecognised falls back to the default rather than reaching the
  // filter string — the query is built from these values.
  const rawStatus = one(params.status);
  const status = STATUS_VALUES.has(rawStatus) ? rawStatus : "active";
  const rawLocation = one(params.lokacija);
  const location = LOCATION_VALUES.has(rawLocation) ? rawLocation : "";
  const search = one(params.q).slice(0, 200);
  const page = Math.max(1, Number.parseInt(one(params.stranica), 10) || 1);

  const session = await auth();

  const query: OrderQuery = {
    // "all" is the interface's word for no status clause at all.
    status: status === "all" ? "" : (status as OrderStatus | "active"),
    location: location as OrderLocation | "",
    search,
    page,
    perPage: PER_PAGE,
    // An account limited to its own orders is filtered by PocketBase, not
    // after the fact, so the totals and paging stay honest.
    createdBy: session?.user?.selfOnly ? session.user.id : undefined,
  };

  let result;
  try {
    result = await listOrders(query, session?.user?.pbToken);
  } catch (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        <p className="font-medium">Nalozi se ne mogu dohvatiti.</p>
        <p className="mt-1">
          {error instanceof PbError
            ? error.message
            : `PocketBase nije dostupan na ${process.env.NEXT_PUBLIC_PB_URL ?? ""}`}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Nalozi</h1>
          <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
            Zadano su prikazani nalozi koji još nisu plaćeni.
          </p>
        </div>
        <Link
          href="/nalozi/novi"
          className="rounded-md bg-brass-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
        >
          + Novi nalog
        </Link>
      </div>

      <OrdersFilters status={status} location={location} search={search} />

      <p className="text-sm text-stone-500 dark:text-stone-400">
        {result.totalItems === 0
          ? "Nijedan nalog ne odgovara filtru."
          : `Pronađeno ${count(result.totalItems, ORDERS)}` +
            (result.totalPages > 1
              ? ` · stranica ${result.page} od ${result.totalPages}`
              : "")}
      </p>

      {result.totalItems > 0 && (
        <OrdersResults
          orders={result.items}
          page={result.page}
          totalPages={result.totalPages}
          status={status}
        />
      )}
    </div>
  );
}
