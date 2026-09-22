import { auth } from "@/auth";
import { listAllOrders, PbError } from "@/lib/pocketbase";
import { readClientSettings } from "@/lib/settings";
import { counts, listProposals } from "@/lib/proposals";
import { ReviewQueue } from "./ReviewQueue";

export default async function PrepoznavanjePage() {
  const session = await auth();
  const [settings, tally, pending] = await Promise.all([
    readClientSettings(),
    counts(),
    listProposals("pending"),
  ]);

  let remaining: number | null = null;
  try {
    const orders = await listAllOrders(session?.user?.pbToken);
    const withNote = orders.filter((o) => o.description.trim().length > 0).length;
    remaining = withNote - (tally.pending + tally.accepted + tally.rejected);
  } catch (error) {
    if (!(error instanceof PbError)) throw error;
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Prepoznavanje iz opisa</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Model pročita opis naloga i predloži cijenu, kupca i stavke. Ništa se ne
          upisuje dok prijedlog ne prihvatite.
        </p>
      </div>

      <ReviewQueue
        pending={pending}
        tally={tally}
        remaining={remaining}
        batchSize={settings.batchSize}
        configured={settings.hasApiKey && settings.model.length > 0}
      />
    </div>
  );
}
