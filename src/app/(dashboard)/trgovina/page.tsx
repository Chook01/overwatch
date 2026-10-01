import { featureOff } from "@/components/FeatureOff";
import Link from "next/link";
import { readClientSettings } from "@/lib/settings";
import { readLinks } from "@/lib/wooLinks";
import { ImportScreen } from "./ImportScreen";

export default async function TrgovinaPage() {
  const off = await featureOff("trgovina");
  if (off) return off;

  const settings = await readClientSettings();
  const links = Object.values(await readLinks());
  const configured =
    settings.wooUrl.length > 0 && settings.hasWooKey && settings.hasWooSecret;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Web Shop</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Narudžbe iz WooCommerce trgovine dolaze s kupcem, adresom, stavkama i
          cijenom — ništa se ne prepisuje rukom.
        </p>
      </div>

      {!configured ? (
        <div className="rounded-lg border border-stone-200 bg-white p-6 text-center dark:border-stone-700 dark:bg-stone-900">
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Trgovina nije postavljena.
          </p>
          <Link
            href="/postavke?odjeljak=trgovina"
            className="mt-2 inline-block text-sm text-brass-700 hover:underline dark:text-brass-300"
          >
            Postavite adresu, ključ i tajnu →
          </Link>
        </div>
      ) : (
        <ImportScreen
          imported={links.length}
          lastImport={
            links.length
              ? links.map((l) => l.importedAt).sort().at(-1) ?? null
              : null
          }
        />
      )}
    </div>
  );
}
