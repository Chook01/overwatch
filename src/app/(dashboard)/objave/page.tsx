import { ASPECTS } from "@/lib/post";
import { readSettings } from "@/lib/settings";
import { PostStudio } from "./PostStudio";

export const dynamic = "force-dynamic";

export default async function ObjavePage() {
  const settings = await readSettings();

  const missing: string[] = [];
  if (!settings.apiKey) missing.push("API ključ");
  if (!settings.imageModel) missing.push("model za slike");
  if (!settings.visionModel) missing.push("slikovni model");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Objave</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Nasumična fotografija iz zbirke raw_images postaje slika za Instagram
          i prijedlog opisa. Ništa se ne objavljuje samo.
        </p>
      </div>

      <PostStudio
        ready={missing.length === 0 ? { ok: true } : { ok: false, missing }}
        aspectLabel={ASPECTS[settings.postAspect].label}
      />
    </div>
  );
}
