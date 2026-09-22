import { POSTS_SCHEMA } from "@/lib/generatedPosts";
import { ASPECTS } from "@/lib/post";
import { readSettings } from "@/lib/settings";
import { listSavedPosts } from "./actions";
import { ObjaveTabs } from "./ObjaveTabs";

export const dynamic = "force-dynamic";

export default async function ObjavePage() {
  const settings = await readSettings();

  const missing: string[] = [];
  if (!settings.apiKey) missing.push("API ključ");
  if (!settings.imageModel) missing.push("model za slike");
  if (!settings.visionModel) missing.push("slikovni model");

  // Read here rather than from the browser, so the gallery has its first page
  // before it paints and the missing-collection notice is on screen straight
  // away instead of after a save fails.
  const saved = await listSavedPosts(1);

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
        schemaJson={JSON.stringify(POSTS_SCHEMA, null, 2)}
        collectionReady={!saved.needsSetup}
        savedInitial={saved}
      />
    </div>
  );
}
