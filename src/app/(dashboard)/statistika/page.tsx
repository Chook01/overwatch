import { featureOff } from "@/components/FeatureOff";
import Link from "next/link";
import { auth } from "@/auth";
import { listAllOrders, PbError } from "@/lib/pocketbase";
import { count, ORDERS, parsePb, timeAgo } from "@/lib/date";
import { LOCATION_LABEL, STATUS_LABEL, STATUS_ORDER } from "@/lib/labels";
import { StatusPill } from "@/components/StatusPill";
import type { Order } from "@/lib/types";
import { PERIODS, isPeriod, inPeriod, periodRange, type PeriodKey } from "./periods";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";

export default async function StatistikaPage(props: PageProps<"/statistika">) {
  const off = await featureOff("statistika");
  if (off) return off;

  const params = await props.searchParams;
  const raw = Array.isArray(params.period) ? params.period[0] : params.period;
  const period: PeriodKey = isPeriod(raw) ? raw : "sve";

  const session = await auth();

  let all: Order[];
  try {
    // Counting across the whole register needs every record, not a page.
    all = await listAllOrders(session?.user?.pbToken);
  } catch (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        <p className="font-medium">Statistika se ne može izračunati.</p>
        <p className="mt-1">
          {error instanceof PbError ? error.message : "PocketBase nije dostupan."}
        </p>
      </div>
    );
  }

  const scoped =
    session?.user?.selfOnly && session.user.id
      ? all.filter((o) => o.createdBy === session.user.id)
      : all;
  const orders = scoped.filter((o) => inPeriod(o.created, periodRange(period)));

  const byStatus = STATUS_ORDER.map((status) => ({
    status,
    n: orders.filter((o) => o.status === status).length,
  }));
  const open = orders.filter((o) => o.status === "order" || o.status === "done");

  // How long a finished order took, measured created -> last touch. Only
  // "Plaćeno" is counted: it is the one status that means the job is closed.
  const settled = orders.filter((o) => o.status === "payment");
  const durations = settled
    .map((o) => parsePb(o.updated).getTime() - parsePb(o.created).getTime())
    .filter((ms) => Number.isFinite(ms) && ms >= 0);
  const avgDays = durations.length
    ? durations.reduce((a, b) => a + b, 0) / durations.length / 86_400_000
    : null;

  // Revenue counts only orders that carry a price. An order nobody has priced
  // is unknown, not free, so it is excluded and said to be excluded — an
  // average over the whole register would otherwise read far too low.
  const priced = orders.filter((o) => o.price !== null);
  const revenue = priced.reduce((sum, o) => sum + (o.price ?? 0), 0);
  const paidPriced = priced.filter((o) => o.status === "payment");
  const paidRevenue = paidPriced.reduce((sum, o) => sum + (o.price ?? 0), 0);
  const average = priced.length ? revenue / priced.length : null;

  const byLocation = Object.entries(
    orders.reduce<Record<string, number>>((acc, o) => {
      acc[o.location] = (acc[o.location] ?? 0) + 1;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);

  const oldestOpen = [...open]
    .sort((a, b) => parsePb(a.created).getTime() - parsePb(b.created).getTime())
    .slice(0, 10);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Statistika</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Pregled svih naloga.
        </p>
      </div>

      <nav className={`${card} flex flex-wrap gap-1 p-2`}>
        {(Object.keys(PERIODS) as PeriodKey[]).map((key) => (
          <Link
            key={key}
            href={key === "sve" ? "/statistika" : `/statistika?period=${key}`}
            className={`rounded-md px-3 py-1.5 text-sm ${
              key === period
                ? "bg-brass-600 font-medium text-white dark:bg-brass-400 dark:text-stone-900"
                : "text-stone-600 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800"
            }`}
          >
            {PERIODS[key]}
          </Link>
        ))}
      </nav>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label="Prihod"
          value={priced.length ? `${Math.round(revenue).toLocaleString("hr-HR")} KM` : "—"}
          hint={
            priced.length
              ? `iz ${count(priced.length, ORDERS)} s cijenom · ${orders.length - priced.length} bez`
              : "nijedan nalog nema cijenu"
          }
        />
        <Tile
          label="Naplaćeno"
          value={paidPriced.length ? `${Math.round(paidRevenue).toLocaleString("hr-HR")} KM` : "—"}
          hint={`${count(paidPriced.length, ORDERS)} sa statusom Plaćeno`}
        />
        <Tile
          label="Prosječan nalog"
          value={average !== null ? `${Math.round(average).toLocaleString("hr-HR")} KM` : "—"}
          hint={average !== null ? "samo nalozi s cijenom" : "nema podataka"}
        />
        <Tile label="Naloga" value={orders.length} hint={`od ukupno ${scoped.length}`} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Tile
          label="U izradi"
          value={open.length}
          hint={`${byStatus[0].n} naručeno, ${byStatus[1].n} gotovo`}
        />
        <Tile label="Poslano" value={byStatus[2].n} hint="čeka potvrdu" />
        <Tile
          label="Prosjek do plaćenog"
          value={avgDays === null ? "—" : avgDays.toFixed(1)}
          hint={
            avgDays === null
              ? "nema zatvorenih naloga"
              : `dana, prosjek ${count(settled.length, ORDERS)}`
          }
        />
      </div>

      {orders.length === 0 ? (
        <p className={`${card} text-center text-sm text-stone-500 dark:text-stone-400`}>
          Nema naloga u odabranom razdoblju.
        </p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <section className={card}>
            <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">
              Po statusu
            </h2>
            <Bars
              rows={byStatus.map((s) => ({ key: s.status, label: STATUS_LABEL[s.status], n: s.n }))}
              total={orders.length}
            />
          </section>

          <section className={card}>
            <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">
              Po lokaciji / izvoru
            </h2>
            <Bars
              rows={byLocation.map(([loc, n]) => ({
                key: loc,
                label: LOCATION_LABEL[loc as keyof typeof LOCATION_LABEL] ?? loc,
                n,
              }))}
              total={orders.length}
            />
          </section>

          <section className={`${card} lg:col-span-2`}>
            <h2 className="mb-3 text-sm font-semibold text-stone-700 dark:text-stone-300">
              Najstariji otvoreni nalozi
            </h2>
            {oldestOpen.length === 0 ? (
              <p className="text-sm text-stone-400 dark:text-stone-500">
                Nijedan nalog nije otvoren.
              </p>
            ) : (
              <ol className="flex flex-col gap-2">
                {oldestOpen.map((order, i) => (
                  <li key={order.id} className="flex items-baseline gap-3 text-sm">
                    <span className="w-4 shrink-0 text-xs text-stone-400 dark:text-stone-500">
                      {i + 1}.
                    </span>
                    <Link
                      href={`/nalozi/${order.id}`}
                      className="truncate font-medium text-brass-700 hover:underline dark:text-brass-300"
                    >
                      {order.client || "Bez imena"}
                    </Link>
                    <StatusPill status={order.status} />
                    <span className="ml-auto shrink-0 tabular-nums text-stone-500 dark:text-stone-400">
                      {timeAgo(order.created)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className={card}>
      <div className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && (
        <div className="text-xs text-stone-500 dark:text-stone-400">{hint}</div>
      )}
    </div>
  );
}

function Bars({
  rows,
  total,
}: {
  rows: { key: string; label: string; n: number }[];
  total: number;
}) {
  // Bars are scaled to the largest row, not to the total: with one dominant
  // source every other bar would be a sliver and the comparison would be lost.
  const max = Math.max(1, ...rows.map((r) => r.n));

  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-3 text-sm">
          <span className="w-32 shrink-0 truncate text-stone-700 dark:text-stone-300">
            {row.label}
          </span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
            <span
              className="block h-full rounded-full bg-brass-500 dark:bg-brass-400"
              style={{ width: `${(row.n / max) * 100}%` }}
            />
          </span>
          <span className="w-14 shrink-0 text-right tabular-nums text-stone-500 dark:text-stone-400">
            {row.n}
            <span className="ml-1 text-xs text-stone-400 dark:text-stone-500">
              {total > 0 ? `${Math.round((row.n / total) * 100)}%` : ""}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
