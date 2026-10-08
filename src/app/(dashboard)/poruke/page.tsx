import { featureOff } from "@/components/FeatureOff";
import { Suspense } from "react";
import { listThreads } from "./actions";
import { Inbox } from "./Inbox";
import { readSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function PorukePage() {
  const off = await featureOff("poruke");
  if (off) return off;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Poruke</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Instagram pretinac. Iz razgovora se radi nalog, a opis i podaci o
          kupcu čitaju se iz same prepiske.
        </p>
      </div>

      {/* The inbox is a few seconds of Instagram round trips. Behind Suspense
          the heading paints at once and the conversations stream in, rather
          than the whole page waiting on Meta. */}
      <Suspense fallback={<InboxSkeleton />}>
        <InboxLoader />
      </Suspense>
    </div>
  );
}

async function InboxLoader() {
  // Every conversation is read here, not just the one on top: one thread costs
  // 2.1s against the real account and twelve together cost 2.9s, because the
  // cost is per-request latency that overlaps. The whole inbox arrives for
  // roughly the price of a single thread, and switching then costs nothing.
  const [initial, settings] = await Promise.all([listThreads(), readSettings()]);
  return <Inbox initial={initial} quickReplies={settings.quickReplies} quickPhotos={settings.quickPhotos} />;
}

function InboxSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-stone-500 dark:text-stone-400">
        Učitavam razgovore…
      </p>
      <div className="grid gap-3 lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]">
        <ul className="rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
          {Array.from({ length: 8 }, (_, i) => (
            <li
              key={i}
              className="flex flex-col gap-1.5 border-b border-stone-100 px-3 py-3 last:border-0 dark:border-stone-800"
            >
              <span className="h-3 w-28 rounded bg-stone-200 dark:bg-stone-800" />
              <span className="h-2.5 w-44 rounded bg-stone-100 dark:bg-stone-800/60" />
            </li>
          ))}
        </ul>
        <div className="min-h-[50vh] rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900" />
      </div>
    </div>
  );
}
