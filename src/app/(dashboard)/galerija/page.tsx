import { featureOff } from "@/components/FeatureOff";
import Image from "next/image";
import Link from "next/link";
import { auth } from "@/auth";
import { listAllOrders, PbError } from "@/lib/pocketbase";
import { photosFrom } from "@/lib/gallery";
import { count, formatDate, PHOTOS } from "@/lib/date";
import { STATUS_LABEL } from "@/lib/labels";

const PER_PAGE = 60;

export default async function GalerijaPage(props: PageProps<"/galerija">) {
  const off = await featureOff("galerija");
  if (off) return off;

  const params = await props.searchParams;
  const raw = Array.isArray(params.stranica) ? params.stranica[0] : params.stranica;
  const requested = Math.max(1, Number.parseInt(raw ?? "", 10) || 1);

  const session = await auth();

  let orders;
  try {
    orders = await listAllOrders(session?.user?.pbToken);
  } catch (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        <p className="font-medium">Galerija se ne može učitati.</p>
        <p className="mt-1">
          {error instanceof PbError ? error.message : "PocketBase nije dostupan."}
        </p>
      </div>
    );
  }

  const visible =
    session?.user?.selfOnly && session.user.id
      ? orders.filter((order) => order.createdBy === session.user.id)
      : orders;

  const photos = photosFrom(visible);
  const totalPages = Math.max(1, Math.ceil(photos.length / PER_PAGE));
  // A stale ?stranica= from a larger register would otherwise render nothing.
  const page = Math.min(requested, totalPages);
  const slice = photos.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Galerija</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Sve fotografije priložene nalozima, od najnovijeg. Klik otvara nalog.
        </p>
      </div>

      {photos.length === 0 ? (
        <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
          Nijedan nalog još nema fotografiju.
        </p>
      ) : (
        <>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            {count(photos.length, PHOTOS)} uz {count(
              new Set(photos.map((p) => p.orderId)).size,
              ["nalog", "naloga", "naloga"],
            )}
            {totalPages > 1 && ` · stranica ${page} od ${totalPages}`}
          </p>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {slice.map((photo) => (
              <li key={photo.key}>
                <Link
                  href={`/nalozi/${photo.orderId}`}
                  className="group block focus:outline-none"
                  title={`${photo.client || "Bez imena"} · ${STATUS_LABEL[photo.status]}`}
                >
                  <span className="block overflow-hidden rounded-md border border-stone-200 bg-stone-100 group-hover:border-brass-600 group-focus-visible:ring-2 group-focus-visible:ring-brass-600 dark:border-stone-700 dark:bg-stone-800 dark:group-hover:border-brass-400">
                    <span className="relative block aspect-square">
                      <Image
                        src={photo.thumb}
                        alt={`Fotografija naloga — ${photo.client || "bez imena"}`}
                        fill
                        // Tells the optimiser which width to actually build;
                        // without it every tile downloads a full-width copy.
                        sizes="(min-width:1280px) 16vw, (min-width:1024px) 20vw, (min-width:768px) 25vw, (min-width:640px) 33vw, 50vw"
                        className="object-cover"
                        unoptimized={photo.isVector}
                      />
                    </span>
                  </span>
                  <span className="mt-1.5 block truncate text-xs font-medium text-stone-700 dark:text-stone-300">
                    {photo.client || "Bez imena"}
                  </span>
                  <span className="block text-xs tabular-nums text-stone-400 dark:text-stone-500">
                    {formatDate(photo.created)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {totalPages > 1 && <Pager page={page} totalPages={totalPages} />}
        </>
      )}
    </div>
  );
}

function Pager({ page, totalPages }: { page: number; totalPages: number }) {
  const link =
    "rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800";
  const off =
    "rounded-md border border-stone-200 px-3 py-1.5 text-sm text-stone-300 dark:border-stone-800 dark:text-stone-700";

  return (
    <nav className="flex items-center justify-center gap-3">
      {page > 1 ? (
        <Link href={`/galerija?stranica=${page - 1}`} className={link}>
          ← Prethodna
        </Link>
      ) : (
        <span className={off}>← Prethodna</span>
      )}
      <span className="text-sm tabular-nums text-stone-500 dark:text-stone-400">
        {page} / {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={`/galerija?stranica=${page + 1}`} className={link}>
          Sljedeća →
        </Link>
      ) : (
        <span className={off}>Sljedeća →</span>
      )}
    </nav>
  );
}
