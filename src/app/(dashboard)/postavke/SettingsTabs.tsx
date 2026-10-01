"use client";

import { useActionState, useState } from "react";
import type { ClientSettings } from "@/lib/settings";
import { daysLeft } from "@/lib/instagram";
import type { IgAccountView } from "@/lib/instagramAccounts";
import {
  connectInstagram, disconnectInstagram, refreshInstagram, saveSettings,
  testExtraction, testInstagram, testShop, testWordPress,
  type IgState, type SaveState, type ShopTestState, type TestState,
  type WpTestState,
} from "./actions";

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const field =
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
const legend =
  "mb-3 text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";

const SAMPLE = `3 Isusove glave (velika)
3 Isusove glave (mala)
6 posljednjih vecera (srednja)

Željko Knežević
Mrkonjić Grad
Podorugla bb
065/293-296`;

type Tab =
  | "prepoznavanje" | "trgovina" | "artikli" | "objave" | "asistent" | "instagram" | "veza";

export function SettingsTabs({
  settings, connection, pbUrl, account, defaultPrompt, defaultProductPrompt,
  defaultImagePrompt, defaultCaptionPrompt, igAccounts,
}: {
  settings: ClientSettings;
  /** Handed down rather than copied: lib/settings is server-only, and a second
      copy of a prompt here would drift from the one actually used. */
  defaultPrompt: string;
  defaultProductPrompt: string;
  defaultImagePrompt: string;
  defaultCaptionPrompt: string;
  igAccounts: IgAccountView[];
  connection: { ok: true; orders: number } | { ok: false; message: string };
  pbUrl: string;
  account: { name: string; username: string; selfOnly: boolean };
}) {
  const [tab, setTab] = useState<Tab>("prepoznavanje");

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label="Postavke"
        className="flex w-max overflow-hidden rounded-md border border-stone-300 dark:border-stone-600"
      >
        {([
          ["prepoznavanje", "Prepoznavanje iz opisa"],
          ["trgovina", "Web Shop"],
          ["artikli", "Artikli"],
          ["objave", "Objave"],
          ["asistent", "Asistent"],
          ["instagram", "Instagram"],
          ["veza", "Veza i račun"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-inset ${
              tab === id
                ? "bg-brass-600 font-medium text-white dark:bg-brass-400 dark:text-stone-900"
                : "bg-white text-stone-500 hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "prepoznavanje" && (
        <ExtractionTab settings={settings} defaultPrompt={defaultPrompt} />
      )}
      {tab === "trgovina" && <ShopTab settings={settings} />}
      {tab === "artikli" && (
        <ArticlesTab settings={settings} defaultPrompt={defaultProductPrompt} />
      )}
      {tab === "objave" && (
        <PostsTab
          settings={settings}
          defaultImagePrompt={defaultImagePrompt}
          defaultCaptionPrompt={defaultCaptionPrompt}
        />
      )}
      {tab === "asistent" && <AssistantTab settings={settings} />}
      {tab === "instagram" && (
        <InstagramTab settings={settings} initialAccounts={igAccounts} />
      )}
      {tab === "veza" && (
        <ConnectionTab connection={connection} pbUrl={pbUrl} account={account} />
      )}
    </div>
  );
}

function ExtractionTab({
  settings, defaultPrompt,
}: {
  settings: ClientSettings;
  defaultPrompt: string;
}) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});
  const [prompt, setPrompt] = useState(settings.prompt);
  const [note, setNote] = useState(SAMPLE);
  const [test, setTest] = useState<TestState | null>(null);
  const [testing, setTesting] = useState(false);

  const hint = state.apiKeyHint ?? settings.apiKeyHint;
  const hasKey = state.apiKeyHint !== undefined ? state.apiKeyHint !== "" : settings.hasApiKey;

  async function runTest() {
    setTesting(true);
    setTest(await testExtraction(note));
    setTesting(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="section" value="prepoznavanje" />

        <section className={card}>
          <h2 className={legend}>Servis</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Adresa servisa" htmlFor="baseUrl">
              <input id="baseUrl" name="baseUrl" defaultValue={settings.baseUrl} className={field} />
            </Field>
            <Field
              label="Model"
              htmlFor="model"
              hint="Oznaka modela iz kataloga servisa. Koristite tekstualni model — slikovni je skuplji i lošiji za JSON."
            >
              <input
                id="model"
                name="model"
                defaultValue={settings.model}
                placeholder="npr. google/gemini-3.1-flash"
                className={field}
              />
            </Field>
          </div>

          <div className="mt-3">
            <Field
              label="API ključ"
              htmlFor="apiKey"
              hint={
                hasKey
                  ? `Ključ je spremljen (${hint}). Ostavite prazno da ostane nepromijenjen.`
                  : "Ključ se sprema na server i nikad se ne šalje u preglednik."
              }
            >
              <input
                id="apiKey"
                name="apiKey"
                type="password"
                autoComplete="off"
                placeholder={hasKey ? "•••••••••••••" : "Zalijepite ključ"}
                className={field}
              />
            </Field>
            {hasKey && (
              <label className="mt-2 flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300">
                <input type="checkbox" name="clearApiKey" className="size-4 accent-brass-600 dark:accent-brass-400" />
                Obriši spremljeni ključ
              </label>
            )}
          </div>
        </section>

        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className={`${legend} mb-0`}>Upute modelu</h2>
            <button
              type="button"
              onClick={() => setPrompt(defaultPrompt)}
              className="text-xs text-brass-700 hover:underline dark:text-brass-300"
            >
              Vrati zadano
            </button>
          </div>
          <textarea
            name="prompt"
            rows={16}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            spellCheck={false}
            className={`${field} resize-y leading-relaxed`}
          />
          <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
            Opis naloga šalje se odvojeno od uputa i uokviren, kako bi se čitao kao
            građa, a ne kao naredba.
          </p>
        </section>

        <section className={card}>
          <h2 className={legend}>Izvođenje</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Temperatura" htmlFor="temperature" hint="0 = isti odgovor za isti opis.">
              <input id="temperature" name="temperature" type="number" min={0} max={2} step={0.1}
                defaultValue={settings.temperature} className={field} />
            </Field>
            <Field label="Naloga po prolazu" htmlFor="batchSize" hint="Greška košta jedan prolaz, ne cijeli arhiv.">
              <input id="batchSize" name="batchSize" type="number" min={1} max={500}
                defaultValue={settings.batchSize} className={field} />
            </Field>
            <Field label="Pauza između poziva" htmlFor="requestDelayMs" hint="U milisekundama.">
              <input id="requestDelayMs" name="requestDelayMs" type="number" min={0} max={10000} step={50}
                defaultValue={settings.requestDelayMs} className={field} />
            </Field>
            <Field label="Automatsko prihvaćanje" htmlFor="autoAccept"
              hint="Što se smije prihvatiti bez čitanja.">
              <select id="autoAccept" name="autoAccept" defaultValue={settings.autoAccept} className={field}>
                <option value="none">Ništa — sve pregledavam</option>
                <option value="high">Samo visoka pouzdanost</option>
                <option value="high-medium">Visoka i srednja</option>
              </select>
            </Field>
          </div>

          <label className="mt-3 flex items-start gap-2.5 text-sm text-stone-700 dark:text-stone-300">
            <input type="checkbox" name="verifyAgainstSource" defaultChecked={settings.verifyAgainstSource}
              className="mt-0.5 size-4 shrink-0 accent-brass-600 dark:accent-brass-400" />
            <span>
              Provjeri vrijednosti u izvornom tekstu
              <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">
                Telefon, poštanski broj i cijena moraju postojati u opisu. Hvata izmišljene
                vrijednosti. Ne sprječava opis koji sam nudi pogrešnu vrijednost — za to
                služi pregled prije prihvaćanja.
              </span>
            </span>
          </label>
        </section>

        <div className="flex items-center gap-3">
          <button type="submit" disabled={saving}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
            {saving ? "Spremanje…" : "Spremi postavke"}
          </button>
          {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
          {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
        </div>
      </form>

      <section className={card}>
        <h2 className={legend}>Proba</h2>
        <p className="mb-3 text-xs text-stone-500 dark:text-stone-400">
          Jedan stvarni poziv s primjerom opisa. Spremite postavke prije probe.
        </p>
        <textarea rows={8} value={note} onChange={(e) => setNote(e.target.value)} spellCheck={false}
          className={`${field} resize-y leading-relaxed`} />
        <button type="button" onClick={runTest} disabled={testing}
          className="mt-3 rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-60 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
          {testing ? "Provjera…" : "Pokreni probu"}
        </button>

        {test && (
          <div className="mt-3 flex flex-col gap-2">
            <p className={`text-sm ${test.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
              {test.error
                ? test.error
                : `HTTP ${test.status} · ${test.ms} ms${test.parsed ? " · JSON ispravan" : " · odgovor nije ispravan JSON"}`}
            </p>
            {(test.raw || test.parsed !== undefined) && (
              <pre className="max-h-80 overflow-auto rounded-md border border-stone-200 bg-stone-50 p-3 text-xs leading-relaxed whitespace-pre-wrap text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300">
                {test.parsed !== undefined ? JSON.stringify(test.parsed, null, 2) : test.raw}
              </pre>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function ShopTab({ settings }: { settings: ClientSettings }) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});
  const [test, setTest] = useState<ShopTestState | null>(null);
  const [testing, setTesting] = useState(false);

  async function runTest() {
    setTesting(true);
    setTest(await testShop());
    setTesting(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="section" value="trgovina" />

        <section className={card}>
          <h2 className={legend}>Trgovina</h2>
          <Field
            label="Adresa trgovine"
            htmlFor="wooUrl"
            hint="Korijen stranice, bez putanje. Mora biti https:// — ključ i tajna inače putuju otvoreno."
          >
            <input
              id="wooUrl"
              name="wooUrl"
              defaultValue={settings.wooUrl}
              placeholder="https://graver-elite.com"
              className={field}
            />
          </Field>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <Field
                label="Consumer key"
                htmlFor="wooKey"
                hint={
                  settings.hasWooKey
                    ? `Spremljen (${settings.wooKeyHint}). Prazno = nepromijenjen.`
                    : "WooCommerce → Postavke → Napredno → REST API."
                }
              >
                <input
                  id="wooKey"
                  name="wooKey"
                  type="password"
                  autoComplete="off"
                  placeholder={settings.hasWooKey ? "•••••••••••••" : "ck_…"}
                  className={field}
                />
              </Field>
              {settings.hasWooKey && (
                <label className="mt-2 flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300">
                  <input type="checkbox" name="clearWooKey" className="size-4 accent-brass-600 dark:accent-brass-400" />
                  Obriši ključ
                </label>
              )}
            </div>

            <div>
              <Field
                label="Consumer secret"
                htmlFor="wooSecret"
                hint={settings.hasWooSecret ? "Spremljena. Prazno = nepromijenjena." : "Prava: Read/Write."}
              >
                <input
                  id="wooSecret"
                  name="wooSecret"
                  type="password"
                  autoComplete="off"
                  placeholder={settings.hasWooSecret ? "•••••••••••••" : "cs_…"}
                  className={field}
                />
              </Field>
              {settings.hasWooSecret && (
                <label className="mt-2 flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300">
                  <input type="checkbox" name="clearWooSecret" className="size-4 accent-brass-600 dark:accent-brass-400" />
                  Obriši tajnu
                </label>
              )}
            </div>
          </div>
        </section>

        <section className={card}>
          <h2 className={legend}>Prijenos</h2>
          <Field
            label="Statusi koji se preuzimaju"
            htmlFor="wooStatuses"
            hint="Odvojeni zarezom. `completed` je namjerno izostavljen — te su za trgovinu gotove."
          >
            <input
              id="wooStatuses"
              name="wooStatuses"
              defaultValue={settings.wooStatuses}
              className={`${field} sm:w-80`}
            />
          </Field>

          <label className="mt-3 flex items-start gap-2.5 text-sm text-stone-700 dark:text-stone-300">
            <input type="checkbox" name="wooPushTracking" defaultChecked={settings.wooPushTracking}
              className="mt-0.5 size-4 shrink-0 accent-brass-600 dark:accent-brass-400" />
            <span>
              Pošalji broj pošiljke natrag u trgovinu
              <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">
                Kad spremite broj pošiljke na nalogu koji je došao iz trgovine.
              </span>
            </span>
          </label>

          <label className="mt-3 flex items-start gap-2.5 text-sm text-stone-700 dark:text-stone-300">
            <input type="checkbox" name="wooCompleteOnPaid" defaultChecked={settings.wooCompleteOnPaid}
              className="mt-0.5 size-4 shrink-0 accent-brass-600 dark:accent-brass-400" />
            <span>
              Označi narudžbu završenom kad nalog postane Plaćeno
              <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">
                Trgovina tada obično šalje kupcu obavijest. Uključite tek kad ste sigurni.
              </span>
            </span>
          </label>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
            {saving ? "Spremanje…" : "Spremi postavke"}
          </button>
          <button type="button" onClick={runTest} disabled={testing}
            className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-60 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
            {testing ? "Provjera…" : "Provjeri vezu"}
          </button>
          {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
          {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
        </div>
      </form>

      {test && (
        <p className={`text-sm ${test.error ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {test.error ?? test.ok}
        </p>
      )}
    </div>
  );
}

function ArticlesTab({
  settings, defaultPrompt,
}: {
  settings: ClientSettings;
  defaultPrompt: string;
}) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});
  const [prompt, setPrompt] = useState(settings.productPrompt);
  const [test, setTest] = useState<WpTestState | null>(null);
  const [testing, setTesting] = useState(false);

  async function runTest() {
    setTesting(true);
    setTest(await testWordPress());
    setTesting(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="section" value="artikli" />

        <section className={card}>
          <h2 className={legend}>WordPress</h2>
          <p className="mb-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
            Slike se šalju u medijsku biblioteku, a to WooCommerce ključ ne može —
            on otvara samo narudžbe i artikle. Za slanje datoteke treba
            korisnik i lozinka aplikacije, iz WordPressa: Korisnici → Profil →
            Lozinke aplikacija. Adresa je ista kao za trgovinu.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Korisničko ime"
              htmlFor="wpUser"
              hint="Račun mora smjeti slati datoteke — barem uloga Autor."
            >
              <input id="wpUser" name="wpUser" defaultValue={settings.wpUser}
                autoComplete="off" className={field} />
            </Field>

            <div>
              <Field
                label="Lozinka aplikacije"
                htmlFor="wpAppPassword"
                hint={
                  settings.hasWpAppPassword
                    ? "Spremljena. Prazno = nepromijenjena."
                    : "Nije vaša lozinka za prijavu. Razmaci se smiju ostaviti."
                }
              >
                <input id="wpAppPassword" name="wpAppPassword" type="password"
                  autoComplete="off"
                  placeholder={settings.hasWpAppPassword ? "•••••••••••••" : "xxxx xxxx xxxx xxxx"}
                  className={field} />
              </Field>
              {settings.hasWpAppPassword && (
                <label className="mt-2 flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300">
                  <input type="checkbox" name="clearWpAppPassword"
                    className="size-4 accent-brass-600 dark:accent-brass-400" />
                  Obriši lozinku
                </label>
              )}
            </div>
          </div>
        </section>

        <section className={card}>
          <h2 className={legend}>Čitanje fotografije</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Slikovni model"
              htmlFor="visionModel"
              hint={
                settings.model
                  ? `Mora primati slike. Mnogi tekstualni modeli ih primaju — vaš „${settings.model}” vjerojatno može, pa ga slobodno upišite i ovdje.`
                  : "Mora primati slike. Mnogi tekstualni modeli ih primaju."
              }
            >
              <input id="visionModel" name="visionModel" defaultValue={settings.visionModel}
                placeholder={settings.model || "npr. google/gemini-3.8-flash"} className={field} />
            </Field>

            <Field
              label="Novi artikl nastaje kao"
              htmlFor="productStatus"
              hint="Skica se vidi samo u WordPressu. Kriva cijena na živoj trgovini je skupa greška."
            >
              <select id="productStatus" name="productStatus"
                defaultValue={settings.productStatus} className={field}>
                <option value="draft">Skica</option>
                <option value="publish">Odmah objavljen</option>
              </select>
            </Field>
          </div>
          <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
            Ključ servisa i adresa su zajednički s prepoznavanjem iz opisa i
            mijenjaju se na toj kartici.
          </p>
        </section>

        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className={`${legend} mb-0`}>Upute modelu</h2>
            <button
              type="button"
              onClick={() => setPrompt(defaultPrompt)}
              className="text-xs text-brass-700 hover:underline dark:text-brass-300"
            >
              Vrati zadano
            </button>
          </div>
          <textarea
            name="productPrompt"
            rows={16}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            spellCheck={false}
            className={`${field} resize-y leading-relaxed`}
          />
          <p className="mt-2 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
            Kategorije i oznake modelu se šalju iz same trgovine i smije birati
            samo između njih; izmišljene se izbacuju prije nego ih vidite.
            Cijenu model nikad ne predlaže — nju upisujete vi.
          </p>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving}
            className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
            {saving ? "Spremanje…" : "Spremi postavke"}
          </button>
          <button type="button" onClick={runTest} disabled={testing}
            className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-60 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
            {testing ? "Provjera…" : "Provjeri WordPress"}
          </button>
          {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
          {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
        </div>
      </form>

      {test && (
        <p className={`text-sm ${test.error ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {test.error ?? test.ok}
        </p>
      )}
    </div>
  );
}

function PostsTab({
  settings, defaultImagePrompt, defaultCaptionPrompt,
}: {
  settings: ClientSettings;
  defaultImagePrompt: string;
  defaultCaptionPrompt: string;
}) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});
  const [imagePrompt, setImagePrompt] = useState(settings.imagePrompt);
  const [captionPrompt, setCaptionPrompt] = useState(settings.captionPrompt);

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="section" value="objave" />

      <section className={card}>
        <h2 className={legend}>Izrada slike</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Model za slike"
            htmlFor="imageModel"
            hint="Mora i primati i vraćati sliku. Većina slikovnih modela samo čita."
          >
            <input id="imageModel" name="imageModel" defaultValue={settings.imageModel}
              placeholder="npr. google/gemini-3.1-flash-image" className={field} />
          </Field>

          <Field
            label="Format objave"
            htmlFor="postAspect"
            hint="4:5 je najviša slika koju Instagram u objavi ne obrezuje."
          >
            <select id="postAspect" name="postAspect" defaultValue={settings.postAspect}
              className={field}>
              <option value="4:5">Portret 4:5</option>
              <option value="1:1">Kvadrat 1:1</option>
              <option value="9:16">Priča 9:16</option>
            </select>
          </Field>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
          Opis objave piše slikovni model s kartice Artikli, i to uvijek iz
          izvorne fotografije — nikad iz izrađene, jer bi tada opisivao ono što
          je model možda promijenio.
        </p>
      </section>

      <section className={card}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className={`${legend} mb-0`}>Upute za sliku</h2>
          <button type="button" onClick={() => setImagePrompt(defaultImagePrompt)}
            className="text-xs text-brass-700 hover:underline dark:text-brass-300">
            Vrati zadano
          </button>
        </div>
        <textarea name="imagePrompt" rows={12} value={imagePrompt}
          onChange={(e) => setImagePrompt(e.target.value)} spellCheck={false}
          className={`${field} resize-y leading-relaxed`} />
        <p className="mt-2 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
          Upute traže da se mijenja samo fotografija, a ne predmet. To je molba,
          a ne jamstvo: model ponovno crta ono što vidi i može promijeniti
          gravuru. Zato su obje slike jedna uz drugu prije nego išta preuzmete.
        </p>
      </section>

      <section className={card}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className={`${legend} mb-0`}>Upute za opis</h2>
          <button type="button" onClick={() => setCaptionPrompt(defaultCaptionPrompt)}
            className="text-xs text-brass-700 hover:underline dark:text-brass-300">
            Vrati zadano
          </button>
        </div>
        <textarea name="captionPrompt" rows={12} value={captionPrompt}
          onChange={(e) => setCaptionPrompt(e.target.value)} spellCheck={false}
          className={`${field} resize-y leading-relaxed`} />
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving}
          className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
          {saving ? "Spremanje…" : "Spremi postavke"}
        </button>
        {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
        {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
      </div>
    </form>
  );
}

function AssistantTab({ settings }: { settings: ClientSettings }) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="section" value="asistent" />

      <section className={card}>
        <h2 className={legend}>Model</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Model asistenta"
            htmlFor="assistantModel"
            hint="Mora podržavati alate (tool calling). Ide preko istog servisa i ključa kao prepoznavanje."
          >
            <input id="assistantModel" name="assistantModel" defaultValue={settings.assistantModel}
              placeholder="npr. anthropic/claude-sonnet-5" className={field} />
          </Field>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
          Upute asistentu nisu ovdje namjerno: u njima je pravilo da asistent
          promjene samo predlaže. Bez obzira na model, ništa se ne upisuje u
          trgovinu ni u naloge dok na prijedlogu ne kliknete Izvrši.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving}
          className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
          {saving ? "Spremanje…" : "Spremi postavke"}
        </button>
        {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
        {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
      </div>
    </form>
  );
}

function InstagramTab({
  settings, initialAccounts,
}: {
  settings: ClientSettings;
  initialAccounts: IgAccountView[];
}) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});
  const [accounts, setAccounts] = useState(initialAccounts);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<IgState | null>(null);

  async function run(work: () => Promise<IgState>) {
    setBusy(true);
    const next = await work();
    setBusy(false);
    setResult(next);
    if (next.accounts) setAccounts(next.accounts);
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="section" value="instagram" />

        <section className={card}>
          <h2 className={legend}>Aplikacija</h2>
          <p className="mb-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
            Iz Meta App Dashboarda, Instagram API → <em>API setup with Instagram
            login</em>. Ovim putem se čitaju poruke i komentari; statistika
            stranice traži postavu preko Facebook logina i povezanu stranicu.
          </p>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Instagram app ID" htmlFor="igAppId" hint="Nije tajna.">
              <input id="igAppId" name="igAppId" defaultValue={settings.igAppId}
                placeholder="2386821805185117" className={field} />
            </Field>

            <div>
              <Field
                label="Instagram app secret"
                htmlFor="igAppSecret"
                hint={
                  settings.hasIgAppSecret
                    ? "Spremljena. Prazno = nepromijenjena."
                    : "Treba samo za zamjenu kratkoročnog tokena."
                }
              >
                <input id="igAppSecret" name="igAppSecret" type="password"
                  autoComplete="off"
                  placeholder={settings.hasIgAppSecret ? "•••••••••••••" : ""}
                  className={field} />
              </Field>
              {settings.hasIgAppSecret && (
                <label className="mt-2 flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300">
                  <input type="checkbox" name="clearIgAppSecret"
                    className="size-4 accent-brass-600 dark:accent-brass-400" />
                  Obriši tajnu
                </label>
              )}
            </div>

            <Field
              label="Verzija Graph API-ja"
              htmlFor="igApiVersion"
              hint="Meta povlači stare verzije; tada sve staje odjednom."
            >
              <input id="igApiVersion" name="igApiVersion"
                defaultValue={settings.igApiVersion} placeholder="v23.0"
                className={field} />
            </Field>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving}
              className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
              {saving ? "Spremanje…" : "Spremi postavke"}
            </button>
            {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
            {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
          </div>
        </section>
      </form>

      <section className={card}>
        <h2 className={legend}>Povezani računi</h2>

        {accounts.length === 0 ? (
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Nijedan račun još nije povezan.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {accounts.map((account) => {
              const left = daysLeft(account.expiresAt);
              const urgent = left !== null && left <= 10;
              return (
                <li key={account.userId}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-stone-200 px-3 py-2 dark:border-stone-700">
                  <span className="font-medium">@{account.username}</span>
                  <span
                    className={`text-xs tabular-nums ${
                      urgent
                        ? "text-red-700 dark:text-red-400"
                        : "text-stone-500 dark:text-stone-400"
                    }`}
                  >
                    {left === null ? "istek nepoznat" : `token vrijedi još ${left} dana`}
                  </span>
                  <span className="ml-auto flex gap-2">
                    <button type="button" disabled={busy}
                      onClick={() => run(() => refreshInstagram(account.userId))}
                      className="rounded-md border border-stone-300 px-2.5 py-1 text-xs text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
                      Produži
                    </button>
                    <button type="button" disabled={busy}
                      onClick={() => run(() => disconnectInstagram(account.userId))}
                      className="rounded-md border border-red-300 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40">
                      Ukloni
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        <div className="mt-4 border-t border-stone-200 pt-4 dark:border-stone-700">
          <Field
            label="Dodaj račun"
            htmlFor="igToken"
            hint="Zalijepite token iz koraka „Generate access tokens”. Token sam kaže kojem računu pripada."
          >
            <input id="igToken" name="igToken" type="password" autoComplete="off"
              value={token} onChange={(e) => setToken(e.target.value)}
              placeholder="IGAA…" className={field} />
          </Field>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy || token.trim() === ""}
              onClick={() => run(async () => {
                const next = await connectInstagram(token);
                if (!next.error) setToken("");
                return next;
              })}
              className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
              {busy ? "Provjeravam…" : "Poveži račun"}
            </button>
            <button type="button" disabled={busy || accounts.length === 0}
              onClick={() => run(testInstagram)}
              className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
              Provjeri vezu
            </button>
          </div>

          {result?.ok && (
            <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-400">{result.ok}</p>
          )}
          {result?.error && (
            <p className="mt-3 text-sm text-red-700 dark:text-red-400">{result.error}</p>
          )}
        </div>
      </section>
    </div>
  );
}

function ConnectionTab({
  connection, pbUrl, account,
}: {
  connection: { ok: true; orders: number } | { ok: false; message: string };
  pbUrl: string;
  account: { name: string; username: string; selfOnly: boolean };
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card}>
        <h2 className={legend}>PocketBase</h2>
        <dl className="flex flex-col gap-2 text-sm">
          <Row term="Adresa" value={pbUrl} />
          <Row term="Stanje" value={connection.ok ? "Dostupan" : connection.message}
            tone={connection.ok ? "ok" : "bad"} />
          <Row term="Naloga u bazi" value={connection.ok ? String(connection.orders) : "—"} />
        </dl>
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          Mijenja se kroz <code className="rounded border border-stone-200 bg-stone-50 px-1 dark:border-stone-700 dark:bg-stone-950">NEXT_PUBLIC_PB_URL</code>, jer
          aplikacija se na nju spaja već pri pokretanju.
        </p>
      </section>

      <section className={card}>
        <h2 className={legend}>Prijavljeni račun</h2>
        <dl className="flex flex-col gap-2 text-sm">
          <Row term="Ime" value={account.name} />
          <Row term="Korisničko ime" value={account.username} />
          <Row term="Vidi samo svoje naloge" value={account.selfOnly ? "Da" : "Ne"} />
        </dl>
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          Računi se uređuju u PocketBase administraciji; ova aplikacija ih ne mijenja.
        </p>
      </section>
    </div>
  );
}

function Field({
  label, htmlFor, hint, children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm text-stone-700 dark:text-stone-300">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  );
}

function Row({ term, value, tone }: { term: string; value: string; tone?: "ok" | "bad" }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-stone-400 dark:text-stone-500">{term}</dt>
      <dd className={`m-0 min-w-0 truncate text-right ${
        tone === "ok" ? "text-emerald-700 dark:text-emerald-400"
        : tone === "bad" ? "text-red-700 dark:text-red-400"
        : "text-stone-700 dark:text-stone-300"}`}>
        {value}
      </dd>
    </div>
  );
}
