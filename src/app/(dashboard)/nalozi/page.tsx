import Link from "next/link";
import { auth } from "@/auth";
import { listOrders } from "@/lib/pocketbase";
import { PbError } from "@/lib/pocketbase";
import { count, ORDERS } from "@/lib/date";
import { OrdersView } from "./OrdersView";

export default async function NaloziPage() {
  const session = await auth();

  let orders;
  try {
    orders = await listOrders(session?.user?.pbToken);
  } catch (error) {
    const message =
      error instanceof PbError
        ? error.message
        : "PocketBase nije dostupan na " + (process.env.NEXT_PUBLIC_PB_URL ?? "");
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        <p className="font-medium">Nalozi se ne mogu dohvatiti.</p>
        <p className="mt-1">{message}</p>
      </div>
    );
  }

  // Orders the signed-in account may not see are dropped here rather than in
  // the view, so the count under the filters matches what is listed.
  const visible =
    session?.user?.selfOnly && session.user.id
      ? orders.filter((order) => order.createdBy === session.user.id)
      : orders;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Nalozi</h1>
          <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
            Svi aktivni nalozi i arhiva. Klik na klijenta otvara detalj.
          </p>
        </div>
        <Link
          href="/nalozi/novi"
          className="rounded-md bg-brass-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
        >
          + Novi nalog
        </Link>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
          Nema naloga. {count(0, ORDERS)} u registru.
        </p>
      ) : (
        <OrdersView orders={visible} />
      )}
    </div>
  );
}
