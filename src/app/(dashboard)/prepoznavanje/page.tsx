import { auth } from "@/auth";
import { fileUrl, listAllOrders, PbError } from "@/lib/pocketbase";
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
  // Photographs are looked up here rather than copied into the proposal: they
  // belong to the order and can change after a note has been read.
  const photos: Record<string, { thumb: string; full: string; isVector: boolean }[]> = {};

  try {
    const orders = await listAllOrders(session?.user?.pbToken);
    const withNote = orders.filter((o) => o.description.trim().length > 0).length;
    remaining = withNote - (tally.pending + tally.accepted + tally.rejected);

    const wanted = new Set(pending.map((p) => p.orderId));
    for (const order of orders) {
      if (!wanted.has(order.id)) continue;
      photos[order.id] = order.images.map((filename) => ({
        thumb: fileUrl(order, filename),
        full: fileUrl(order, filename),
        isVector: filename.toLowerCase().endsWith(".svg"),
      }));
    }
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
        photos={photos}
        tally={tally}
        remaining={remaining}
        batchSize={settings.batchSize}
        configured={settings.hasApiKey && settings.model.length > 0}
      />
    </div>
  );
}
