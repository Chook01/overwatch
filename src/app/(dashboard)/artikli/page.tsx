import { featureOff } from "@/components/FeatureOff";
import { readPublished } from "@/lib/productLog";
import { readSettings } from "@/lib/settings";
import { listProductCategories, listProductTags, WooError, type WooTerm } from "@/lib/woocommerce";
import { ProductStudio } from "./ProductStudio";

export const dynamic = "force-dynamic";

export default async function ArtikliPage() {
  const off = await featureOff("artikli");
  if (off) return off;

  const settings = await readSettings();

  // Named individually rather than as one "not configured": this screen needs
  // three different credentials from two different places, and "postavite
  // trgovinu" would send someone to the wrong one of them.
  const missing: string[] = [];
  if (!settings.apiKey) missing.push("API ključ");
  if (!settings.visionModel) missing.push("slikovni model");
  if (!settings.wooUrl || !settings.wooKey || !settings.wooSecret) {
    missing.push("pristup trgovini");
  }
  if (!settings.wpUser || !settings.wpAppPassword) {
    missing.push("WordPress lozinka aplikacije");
  }

  // The shop's own taxonomy is read here so it is on the screen before the
  // first photograph is chosen — the editor offers it, and the model is held
  // to it. A shop that is down says so rather than silently offering nothing.
  let categories: WooTerm[] = [];
  let tags: WooTerm[] = [];
  let catalogueError: string | null = null;

  if (settings.wooUrl && settings.wooKey && settings.wooSecret) {
    try {
      [categories, tags] = await Promise.all([
        listProductCategories(settings),
        listProductTags(settings),
      ]);
    } catch (error) {
      catalogueError =
        error instanceof WooError
          ? `Katalog trgovine nije dohvaćen: ${error.message}`
          : "Katalog trgovine nije dohvaćen.";
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Artikli</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Fotografija gotovog rada i cijena postaju artikl u trgovini. Prijedlog
          se uvijek pregledava prije objave.
        </p>
      </div>

      <ProductStudio
        catalogue={{ categories, tags }}
        catalogueError={catalogueError}
        defaultStatus={settings.productStatus}
        ready={missing.length === 0 ? { ok: true } : { ok: false, missing }}
        published={await readPublished().then((all) => all.slice(0, 12))}
      />
    </div>
  );
}
