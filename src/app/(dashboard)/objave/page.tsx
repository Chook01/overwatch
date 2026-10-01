import { featureOff } from "@/components/FeatureOff";
import { ASPECTS } from "@/lib/post";
import { readSettings } from "@/lib/settings";
import { listSavedPosts, listShelf } from "./actions";
import { ObjaveTabs } from "./ObjaveTabs";

export const dynamic = "force-dynamic";

export default async function ObjavePage() {
  const off = await featureOff("objave");
  if (off) return off;

  const settings = await readSettings();

  const missing: string[] = [];
  if (!settings.apiKey) missing.push("API ključ");
  if (!settings.imageModel) missing.push("model za slike");
  if (!settings.visionModel) missing.push("slikovni model");

  // Read here rather than from the browser, so the gallery has its first page
  // before it paints — including the posts made before this app existed.
  // The publishing accounts are deliberately not read here: that is two calls
  // to Instagram, and most visits to this page never publish anything.
  const [saved, shelf] = await Promise.all([listSavedPosts(1), listShelf()]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Objave</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Nasumična fotografija iz zbirke raw_images postaje slika za Instagram
          i prijedlog opisa. Ništa se ne objavljuje samo.
        </p>
      </div>

      <ObjaveTabs
        ready={missing.length === 0 ? { ok: true } : { ok: false, missing }}
        aspectLabel={ASPECTS[settings.postAspect].label}
        savedInitial={saved}
        shelfInitial={shelf}
      />
    </div>
  );
}
