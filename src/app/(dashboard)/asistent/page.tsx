import { featureOff } from "@/components/FeatureOff";
import Link from "next/link";
import { readSettings } from "@/lib/settings";
import { loadChat } from "./actions";
import { Chat } from "./Chat";

export const dynamic = "force-dynamic";

export default async function AsistentPage() {
  const off = await featureOff("asistent");
  if (off) return off;

  const settings = await readSettings();
  const missing: string[] = [];
  if (!settings.apiKey) missing.push("API ključ");
  if (!settings.assistantModel) missing.push("model asistenta");
  if (!settings.wooUrl || !settings.wooKey || !settings.wooSecret) missing.push("pristup trgovini");

  const initial = await loadChat();

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Asistent</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Pitajte o trgovini i nalozima ili zatražite promjenu. Svaka promjena
          prvo se prikaže i čeka vašu potvrdu.
        </p>
      </div>

      {missing.length > 0 && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          Nedostaje: {missing.join(", ")}.{" "}
          <Link href="/postavke?odjeljak=asistent" className="underline">Otvorite Postavke</Link>.
        </p>
      )}

      <Chat
        initialView={initial.view ?? { items: [], changes: {} }}
        initialLog={initial.log ?? []}
        model={settings.assistantModel}
      />
    </div>
  );
}
