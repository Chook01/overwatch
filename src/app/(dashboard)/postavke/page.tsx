import { headers } from "next/headers";
import { auth } from "@/auth";
import { readWebhookStatus } from "@/lib/inboxEvents";
import { listOrders, PB_API_URL, PB_URL, PbError } from "@/lib/pocketbase";
import {
  DEFAULT_CAPTION_PROMPT, DEFAULT_IMAGE_PROMPT, DEFAULT_PRODUCT_PROMPT,
  DEFAULT_PROMPT, readClientSettings,
} from "@/lib/settings";
import { readAccounts, toView } from "@/lib/instagramAccounts";
import { isSettingsSection } from "./sections";
import { SettingsTabs } from "./SettingsTabs";

export default async function PostavkePage(props: PageProps<"/postavke">) {
  const { odjeljak } = await props.searchParams;
  const requested = typeof odjeljak === "string" ? odjeljak : "";
  const session = await auth();
  const settings = await readClientSettings();

  // The address Meta must call, as this deployment is reached from outside —
  // behind Portainer's proxy the forwarded host is the real one.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const webhookUrl = host ? `${proto}://${host}/api/instagram/webhook` : "";

  // A live count doubles as a connection check: if this throws, the page says
  // so rather than the next feature failing somewhere less obvious.
  let connection: { ok: true; orders: number } | { ok: false; message: string };
  try {
    const page = await listOrders({ status: "", perPage: 1 }, session?.user?.pbToken);
    connection = { ok: true, orders: page.totalItems };
  } catch (error) {
    connection = {
      ok: false,
      message: error instanceof PbError ? error.message : "Nije dostupan.",
    };
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Postavke</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Podešavanja ove instalacije. Ne dijele se s mobilnom aplikacijom.
        </p>
      </div>

      <SettingsTabs
        settings={settings}
        defaultPrompt={DEFAULT_PROMPT}
        defaultProductPrompt={DEFAULT_PRODUCT_PROMPT}
        defaultImagePrompt={DEFAULT_IMAGE_PROMPT}
        defaultCaptionPrompt={DEFAULT_CAPTION_PROMPT}
        igAccounts={(await readAccounts()).map(toView)}
        initialSection={isSettingsSection(requested) ? requested : "znacajke"}
        webhook={{ url: webhookUrl, status: await readWebhookStatus() }}
        connection={connection}
        pbUrl={PB_URL}
        pbApiUrl={PB_API_URL === PB_URL ? null : PB_API_URL}
        account={{
          name: session?.user?.name ?? "—",
          username: session?.user?.username ?? "—",
          selfOnly: Boolean(session?.user?.selfOnly),
        }}
      />
    </div>
  );
}
