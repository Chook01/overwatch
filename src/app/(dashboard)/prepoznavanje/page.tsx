import { featureOff } from "@/components/FeatureOff";
import { auth } from "@/auth";
import { fileUrl, listAllOrders, PbError } from "@/lib/pocketbase";
import { readClientSettings } from "@/lib/settings";
import { counts, listProposals } from "@/lib/proposals";
import { ReviewQueue } from "./ReviewQueue";

export default async function PrepoznavanjePage() {
  const off = await featureOff("prepoznavanje");
  if (off) return off;

  const session = await auth();
  const [settings, tally, pending] = await Promise.all([
    readClientSettings(),
    counts(),
    listProposals("pending"),
  ]);

  let remaining: number | null = null;
  // Orders accepted before the zero-price rules, which are the ones most
  // likely to be wrong and are otherwise unreachable: a run only picks up
  // notes that have never been read.
  let suspect: { id: string; client: string }[] = [];
  // Looked up here rather than copied into the proposal: the client name and
  // the photographs belong to the order and can change after a note has been
  // read. It also means proposals queued before this existed get them too.
  const context: Record<
    string,
    { client: string; photos: { thumb: string; full: string; isVector: boolean }[] }
  > = {};

  try {
    const orders = await listAllOrders(session?.user?.pbToken);
    const withNote = orders.filter((o) => o.description.trim().length > 0).length;
    remaining = withNote - (tally.pending + tally.accepted + tally.rejected);

    suspect = orders
      .filter((o) => o.extractedAt !== "" && o.price === 0)
      .map((o) => ({ id: o.id, client: o.client }));

    const wanted = new Set(pending.map((p) => p.orderId));
    for (const order of orders) {
      if (!wanted.has(order.id)) continue;
      context[order.id] = {
        client: order.client,
        photos: order.images.map((filename) => ({
          thumb: fileUrl(order, filename),
          full: fileUrl(order, filename),
          isVector: filename.toLowerCase().endsWith(".svg"),
        })),
      };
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
        context={context}
        tally={tally}
        remaining={remaining}
        suspect={suspect}
        batchSize={settings.batchSize}
        configured={settings.hasApiKey && settings.model.length > 0}
      />
    </div>
  );
}
