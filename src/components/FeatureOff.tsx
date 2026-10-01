import Link from "next/link";
import type { ReactNode } from "react";
import { featureLabel, type FeatureId } from "@/lib/features";
import { readSettings } from "@/lib/settings";

/**
 * What a switched-off tool's page shows instead of itself.
 *
 * Called at the top of the page, before any of its data is fetched: a page
 * that is off should not still spend three seconds asking Instagram for the
 * inbox. A bookmark or an old link lands here and says how to get it back,
 * rather than a bare 404 that reads as broken.
 */
export async function featureOff(id: FeatureId): Promise<ReactNode | null> {
  const settings = await readSettings();
  if (!settings.disabledFeatures.includes(id)) return null;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{featureLabel(id)}</h1>
      <p className="max-w-[65ch] rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300">
        Ovaj alat je isključen. Podaci su sačuvani i vraćaju se kad ga ponovno
        uključite u{" "}
        <Link href="/postavke?odjeljak=znacajke" className="text-brass-700 underline dark:text-brass-300">
          Postavke → Značajke
        </Link>
        .
      </p>
    </div>
  );
}
