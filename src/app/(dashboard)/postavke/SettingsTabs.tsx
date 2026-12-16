"use client";

import { Fragment, useActionState, useState } from "react";
import { FEATURES, type FeatureId } from "@/lib/features";
import type { Section } from "./sections";
import { QuickRepliesTab } from "./QuickRepliesTab";
import { QuickPhotosCard } from "./QuickPhotosCard";
import type { ClientSettings } from "@/lib/settings";
import { daysLeft } from "@/lib/instagram";
import { formatDateTime } from "@/lib/date";
import type { IgAccountView } from "@/lib/instagramAccounts";
import type { WebhookStatus } from "@/lib/inboxEvents";
import {
  connectInstagram, disconnectInstagram, generateWebhookToken, refreshInstagram, saveSettings,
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


const NAV: { heading: string; items: { id: Section; label: string }[] }[] = [
  { heading: "Općenito", items: [{ id: "znacajke", label: "Značajke" }, { id: "veza", label: "Račun i baza" }] },
  {
    heading: "Povezivanje",
    items: [{ id: "ai", label: "AI servis" }, { id: "trgovina", label: "Web Shop" }, { id: "instagram", label: "Instagram" }],
  },
  {
    heading: "Alati",
    items: [
      { id: "poruke", label: "Poruke" },
      { id: "prepoznavanje", label: "Prepoznavanje" }, { id: "artikli", label: "Artikli" },
      { id: "objave", label: "Objave" }, { id: "asistent", label: "Asistent" },
    ],
  },
];

const INTRO: Record<Section, string> = {
  znacajke: "Što se pojavljuje u izborniku. Isključen alat ne briše ništa — vraća se s istim podacima.",
  veza: "Baza naloga i račun kojim ste prijavljeni.",
  ai: "Servis i ključ preko kojih idu svi pozivi modelima. Svaki alat bira svoj model u svom odjeljku.",
  trgovina: "WooCommerce ključevi i WordPress prijava za slike — ista stranica, dva ulaza.",
  instagram: "Instagram računi za poruke i objave.",
  poruke: "Spremljeni odgovori i slike koji se u Porukama dodaju odgovoru jednim klikom.",
  prepoznavanje: "Čitanje cijene, kupca i stavki iz slobodnog opisa naloga.",
  artikli: "Prijedlog artikla iz fotografije gotovog rada.",
  objave: "Slika i opis za Instagram iz fotografije rada.",
  asistent: "Razgovor koji čita trgovinu i naloge i predlaže promjene.",
};

type Readiness = { tone: "ok" | "missing" | "off"; text: string } | null;

/** What each menu entry says about itself, so a gap shows before it is opened. */
function readiness(id: Section, s: ClientSettings, igList: IgAccountView[]): Readiness {
  const igAccounts = igList.length;
  const off = (f: FeatureId) => s.disabledFeatures.includes(f);
  const shop = Boolean(s.wooUrl && s.hasWooKey && s.hasWooSecret);
  switch (id) {
    case "ai":
      return s.hasApiKey ? { tone: "ok", text: "povezano" } : { tone: "missing", text: "nema ključa" };
    case "trgovina":
      return shop ? { tone: "ok", text: "povezano" } : { tone: "missing", text: "nije postavljeno" };
    case "instagram": {
      // A token a week from lapsing, or one whose renewal keeps failing, is a
      // connection that will drop on a known date — worth amber in the menu.
      const atRisk = igList.find((a) => a.refreshError || ((daysLeft(a.expiresAt) ?? 99) <= 7));
      if (atRisk) return { tone: "missing", text: `@${atRisk.username}: token ističe` };
      return igAccounts > 0
        ? { tone: "ok", text: igAccounts === 1 ? "1 račun" : `${igAccounts} računa` }
        : { tone: "missing", text: "nema računa" };
    }
    case "poruke":
      if (off("poruke")) return { tone: "off", text: "isključeno" };
      return null;
    case "prepoznavanje":
      if (off("prepoznavanje")) return { tone: "off", text: "isključeno" };
      return s.model ? null : { tone: "missing", text: "nema modela" };
    case "artikli":
      if (off("artikli")) return { tone: "off", text: "isključeno" };
      return s.visionModel ? null : { tone: "missing", text: "nema modela" };
    case "objave":
      if (off("objave")) return { tone: "off", text: "isključeno" };
      return s.imageModel ? null : { tone: "missing", text: "nema modela" };
    case "asistent":
      if (off("asistent")) return { tone: "off", text: "isključeno" };
      return s.assistantModel ? null : { tone: "missing", text: "nema modela" };
    case "znacajke":
      return s.disabledFeatures.length
        ? { tone: "off", text: `${s.disabledFeatures.length} isključeno` }
        : null;
    default:
      return null;
  }
}

const DOT: Record<NonNullable<Readiness>["tone"], string> = {
  ok: "bg-emerald-500",
  missing: "border border-amber-500 bg-transparent",
  off: "bg-stone-300 dark:bg-stone-600",
};

export function SettingsTabs({
  settings, connection, pbUrl, pbApiUrl, account, defaultPrompt, defaultProductPrompt,
  defaultImagePrompt, defaultCaptionPrompt, igAccounts, initialSection, webhook,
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
  pbApiUrl: string | null;
  account: { name: string; username: string; selfOnly: boolean };
  initialSection: Section;
  webhook: { url: string; status: WebhookStatus };
}) {
  const [section, setSection] = useState<Section>(initialSection);

  function open(id: Section) {
    setSection(id);
    // In the address, so a page can link straight to the section it needs
    // and a reload stays put — without a server round trip per click.
    window.history.replaceState(null, "", `?odjeljak=${id}`);
  }

  const title = NAV.flatMap((g) => g.items).find((i) => i.id === section)?.label ?? "";
  const featureOff =
    (section === "poruke" || section === "prepoznavanje" || section === "artikli" || section === "objave" || section === "asistent") &&
    settings.disabledFeatures.includes(section);

  return (
    <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      {/* Below lg a menu of nine entries would push the form off the first
          screen; a select keeps every section one tap away. */}
      <label className="flex flex-col gap-1.5 lg:hidden">
        <span className="text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">Odjeljak</span>
        <select value={section} onChange={(e) => open(e.target.value as Section)} className={field}>
          {NAV.map((g) => (
            <optgroup key={g.heading} label={g.heading}>
              {g.items.map((i) => {
                const r = readiness(i.id, settings, igAccounts);
                return <option key={i.id} value={i.id}>{i.label}{r ? ` — ${r.text}` : ""}</option>;
              })}
            </optgroup>
          ))}
        </select>
      </label>

      <nav aria-label="Odjeljci postavki" className="hidden flex-col gap-5 self-start lg:sticky lg:top-6 lg:flex">
        {NAV.map((g) => (
          <div key={g.heading} className="flex flex-col gap-0.5">
            <h2 className="px-3 pb-1 text-[11px] font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
              {g.heading}
            </h2>
            {g.items.map((i) => {
              const r = readiness(i.id, settings, igAccounts);
              const active = section === i.id;
              return (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => open(i.id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 ${
                    active
                      ? "bg-brass-50 font-medium text-brass-800 dark:bg-stone-800 dark:text-brass-300"
                      : "text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
                  }`}
                >
                  <span className={r?.tone === "off" ? "text-stone-400 dark:text-stone-500" : undefined}>{i.label}</span>
                  {r && (
                    <span className="ml-auto flex items-center gap-1.5 text-[11px] font-normal text-stone-400 dark:text-stone-500" title={r.text}>
                      {r.tone !== "ok" && <span className="hidden xl:inline">{r.text}</span>}
                      <span className={`size-1.5 shrink-0 rounded-full ${DOT[r.tone]}`} aria-hidden />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-col gap-0.5">
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">{title}</h2>
          <p className="max-w-[65ch] text-sm text-stone-500 dark:text-stone-400">{INTRO[section]}</p>
        </header>

        {featureOff && (
          <p className="rounded-md border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-600 dark:border-stone-600 dark:bg-stone-800/60 dark:text-stone-300">
            Ovaj alat je isključen i ne vidi se u izborniku. Postavke se i dalje mogu mijenjati.{" "}
            <button type="button" onClick={() => open("znacajke")} className="text-brass-700 underline dark:text-brass-300">
              Uključi u Značajkama
            </button>
          </p>
        )}

        {section === "znacajke" && <FeaturesTab settings={settings} igAccounts={igAccounts.length} onOpen={open} />}
        {section === "veza" && <ConnectionTab connection={connection} pbUrl={pbUrl} pbApiUrl={pbApiUrl} account={account} />}
        {section === "ai" && <AiTab settings={settings} />}
        {section === "trgovina" && <ShopTab settings={settings} />}
        {section === "instagram" && <InstagramTab settings={settings} initialAccounts={igAccounts} webhook={webhook} />}
        {section === "poruke" && (
          <>
            <QuickRepliesTab initial={settings.quickReplies} />
            <QuickPhotosCard initial={settings.quickPhotos} />
          </>
        )}
        {section === "prepoznavanje" && <ExtractionTab settings={settings} defaultPrompt={defaultPrompt} />}
        {section === "artikli" && <ArticlesTab settings={settings} defaultPrompt={defaultProductPrompt} />}
        {section === "objave" && (
          <PostsTab settings={settings} defaultImagePrompt={defaultImagePrompt} defaultCaptionPrompt={defaultCaptionPrompt} />
        )}
        {section === "asistent" && <AssistantTab settings={settings} />}
      </div>
    </div>
  );
}

/** What a tool needs before it can work, read off the settings. */
function needsFor(id: FeatureId, s: ClientSettings, igAccounts: number): { label: string; ok: boolean; section: Section }[] {
  const ai = { label: "AI ključ", ok: s.hasApiKey, section: "ai" as Section };
  const shop = { label: "Web Shop", ok: Boolean(s.wooUrl && s.hasWooKey && s.hasWooSecret), section: "trgovina" as Section };
  switch (id) {
    case "poruke": return [{ label: "Instagram račun", ok: igAccounts > 0, section: "instagram" }];
    case "trgovina": return [shop];
    case "objave": return [ai, { label: "model za slike", ok: Boolean(s.imageModel), section: "objave" }];
    case "artikli": return [
      ai, shop,
      { label: "WordPress prijava", ok: Boolean(s.wpUser && s.hasWpAppPassword), section: "trgovina" },
      { label: "slikovni model", ok: Boolean(s.visionModel), section: "artikli" },
    ];
    case "asistent": return [ai, shop, { label: "model", ok: Boolean(s.assistantModel), section: "asistent" }];
    case "prepoznavanje": return [ai, { label: "model", ok: Boolean(s.model), section: "prepoznavanje" }];
    default: return [];
  }
}

function FeaturesTab({
  settings, igAccounts, onOpen,
}: {
  settings: ClientSettings;
  igAccounts: number;
  onOpen: (id: Section) => void;
}) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="section" value="znacajke" />

      <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-700 dark:bg-stone-900">
        {FEATURES.map((f) => {
          const needs = needsFor(f.id, settings, igAccounts);
          const missing = needs.filter((n) => !n.ok);
          return (
            <li key={f.id} className="flex items-start gap-4 px-4 py-3">
              <div className="min-w-0 flex-1">
                <label htmlFor={`feature_${f.id}`} className="text-sm font-medium text-stone-900 dark:text-stone-100">
                  {f.label}
                </label>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{f.description}</p>
                {missing.length > 0 && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                    Nedostaje:{" "}
                    {missing.map((n, i) => (
                      <Fragment key={n.label}>
                        {i > 0 && ", "}
                        <button type="button" onClick={() => onOpen(n.section)} className="underline hover:no-underline">
                          {n.label}
                        </button>
                      </Fragment>
                    ))}
                  </p>
                )}
              </div>
              <Switch id={`feature_${f.id}`} name={`feature_${f.id}`} defaultChecked={!settings.disabledFeatures.includes(f.id)} />
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-stone-500 dark:text-stone-400">
        Nalozi, Novi nalog i Postavke uvijek su uključeni.
      </p>

      <SaveBar saving={saving} state={state} />
    </form>
  );
}

/** A tickbox drawn as a switch: same form value, reads as on/off at a glance. */
function Switch({ id, name, defaultChecked }: { id: string; name: string; defaultChecked: boolean }) {
  return (
    <span className="relative mt-0.5 inline-flex shrink-0">
      <input id={id} name={name} type="checkbox" defaultChecked={defaultChecked} className="peer sr-only" />
      <span
        aria-hidden
        className="h-5 w-9 rounded-full bg-stone-300 transition-colors peer-checked:bg-brass-600 peer-focus-visible:ring-2 peer-focus-visible:ring-brass-600 peer-focus-visible:ring-offset-2 dark:bg-stone-600 dark:peer-checked:bg-brass-400 dark:peer-focus-visible:ring-offset-stone-950"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4"
      />
      <label htmlFor={id} className="absolute inset-0 cursor-pointer">
        <span className="sr-only">Uključeno</span>
      </label>
    </span>
  );
}

function SaveBar({ saving, state, children }: { saving: boolean; state: SaveState; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={saving}
        className="rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950">
        {saving ? "Spremanje…" : "Spremi"}
      </button>
      {children}
      {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
      {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
    </div>
  );
}

function AiTab({ settings }: { settings: ClientSettings }) {
  const [state, action, saving] = useActionState<SaveState, FormData>(saveSettings, {});
  const hint = state.apiKeyHint ?? settings.apiKeyHint;
  const hasKey = state.apiKeyHint !== undefined ? state.apiKeyHint !== "" : settings.hasApiKey;

  const models: [string, string][] = [
    ["Prepoznavanje", settings.model],
    ["Artikli", settings.visionModel],
    ["Objave", settings.imageModel],
    ["Asistent", settings.assistantModel],
  ];

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="section" value="ai" />

      <section className={card}>
        <h3 className={legend}>Servis</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Adresa servisa" htmlFor="baseUrl" hint="Vercel AI Gateway ili bilo što s istim protokolom.">
            <input id="baseUrl" name="baseUrl" defaultValue={settings.baseUrl} className={field} />
          </Field>
          <div>
            <Field
              label="API ključ"
              htmlFor="apiKey"
              hint={
                hasKey
                  ? `Spremljen (${hint}). Prazno = nepromijenjen.`
                  : "Sprema se na server i nikad se ne šalje u preglednik."
              }
            >
              <input id="apiKey" name="apiKey" type="password" autoComplete="off"
                placeholder={hasKey ? "•••••••••••••" : "Zalijepite ključ"} className={field} />
            </Field>
            {hasKey && (
              <label className="mt-2 flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300">
                <input type="checkbox" name="clearApiKey" className="size-4 accent-brass-600 dark:accent-brass-400" />
                Obriši spremljeni ključ
              </label>
            )}
          </div>
        </div>
      </section>

      <section className={card}>
        <h3 className={legend}>Modeli po alatima</h3>
        <dl className="flex flex-col gap-2 text-sm">
          {models.map(([label, model]) => (
            <Row key={label} term={label} value={model || "nije odabran"} tone={model ? undefined : "bad"} />
          ))}
        </dl>
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          Svaki alat ima svoj model jer traže različito: čitanje teksta, čitanje
          slike, izradu slike i korištenje alata. Mijenjaju se u odjeljku alata.
        </p>
      </section>

      <SaveBar saving={saving} state={state} />
    </form>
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
          <h3 className={legend}>Model</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Model"
              htmlFor="model"
              hint="Oznaka modela iz kataloga servisa. Koristite tekstualni model — slikovni je skuplji i lošiji za JSON."
            >
              <input id="model" name="model" defaultValue={settings.model}
                placeholder="npr. google/gemini-3.1-flash" className={field} />
            </Field>
          </div>
        </section>

        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className={`${legend} mb-0`}>Upute modelu</h3>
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
          <h3 className={legend}>Izvođenje</h3>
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
        <h3 className={legend}>Proba</h3>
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
  const [test, setTest] = useState<ShopTestState | WpTestState | null>(null);
  const [testing, setTesting] = useState(false);

  async function runTest(which: "shop" | "wp") {
    setTesting(true);
    setTest(which === "shop" ? await testShop() : await testWordPress());
    setTesting(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="section" value="trgovina" />

        <section className={card}>
          <h3 className={legend}>Trgovina</h3>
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
          <h3 className={legend}>WordPress</h3>
          <p className="mb-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
            Slike se šalju u medijsku biblioteku, a to WooCommerce ključ ne može —
            on otvara samo narudžbe i artikle. Za slanje datoteke treba
            korisnik i lozinka aplikacije, iz WordPressa: Korisnici → Profil →
            Lozinke aplikacija. Adresa je ista kao gore.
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
          <h3 className={legend}>Prijenos</h3>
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
          <button type="button" onClick={() => runTest("shop")} disabled={testing}
            className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-60 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
            {testing ? "Provjera…" : "Provjeri trgovinu"}
          </button>
          <button type="button" onClick={() => runTest("wp")} disabled={testing}
            className="rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-60 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
            Provjeri WordPress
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

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="section" value="artikli" />

        <section className={card}>
          <h3 className={legend}>Čitanje fotografije</h3>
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
            Ključ i adresa servisa su u odjeljku AI servis; WordPress prijava
            za slike u odjeljku Web Shop.
          </p>
        </section>

        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className={`${legend} mb-0`}>Upute modelu</h3>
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
          {state.ok && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.ok}</span>}
          {state.error && <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span>}
        </div>
      </form>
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
        <h3 className={legend}>Izrada slike</h3>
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
          Opis objave piše slikovni model iz odjeljka Artikli, i to uvijek iz
          izvorne fotografije — nikad iz izrađene, jer bi tada opisivao ono što
          je model možda promijenio.
        </p>
      </section>

      <section className={card}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className={`${legend} mb-0`}>Upute za sliku</h3>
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
          <h3 className={`${legend} mb-0`}>Upute za opis</h3>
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
        <h3 className={legend}>Model</h3>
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
  settings, initialAccounts, webhook,
}: {
  settings: ClientSettings;
  initialAccounts: IgAccountView[];
  webhook: { url: string; status: WebhookStatus };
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
          <h3 className={legend}>Aplikacija</h3>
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
        <h3 className={legend}>Povezani računi</h3>
        <p className="-mt-1 mb-3 text-xs text-stone-500 dark:text-stone-400">
          Tokeni se obnavljaju sami kad im ostane manje od 20 dana. „Produži” je
          tu samo ako se želi odmah.
        </p>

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
                  {account.refreshError && (
                    <span className="basis-full text-xs text-red-700 dark:text-red-400">
                      Automatska obnova nije uspjela: {account.refreshError}
                    </span>
                  )}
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

      <WebhookCard webhook={webhook} hasSecret={settings.hasIgAppSecret} initialToken={settings.igWebhookToken} />
    </div>
  );
}

function WebhookCard({
  webhook, hasSecret, initialToken,
}: {
  webhook: { url: string; status: WebhookStatus };
  hasSecret: boolean;
  initialToken: string;
}) {
  const [token, setToken] = useState(initialToken);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const local = /^http:\/\/(localhost|127\.|\[::1\])/.test(webhook.url);
  const { lastEventAt, lastRejectedAt, received } = webhook.status;

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  }

  async function generate() {
    setBusy(true);
    const result = await generateWebhookToken();
    setBusy(false);
    if (result.token) setToken(result.token);
  }

  return (
    <section className={card}>
      <h3 className={legend}>Poruke uživo (webhook)</h3>
      <p className="mb-3 max-w-[65ch] text-xs leading-relaxed text-stone-500 dark:text-stone-400">
        Instagram javlja svaku novu poruku čim stigne, pa se Poruke osvježe
        odmah umjesto jednom u minuti. U Meta App Dashboardu: Instagram → API
        setup with Instagram login → <em>Configure webhooks</em>. Upišite adresu i
        token odavde, kliknite <em>Verify and save</em>, pa uključite polje{" "}
        <strong>messages</strong>.
      </p>

      {local && (
        <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          Ova adresa je lokalna i Meta je ne može dosegnuti. Postavite webhook s
          objavljene instalacije GEMA-e.
        </p>
      )}
      {!hasSecret && (
        <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          Treba spremljeni Instagram app secret (gore): njime se provjerava da
          poruka stvarno dolazi od Mete. Bez njega se svaka odbija.
        </p>
      )}

      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-1">
          <dt className="text-stone-700 dark:text-stone-300">Callback URL</dt>
          <dd className="m-0 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate tracking-wide rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-xs dark:border-stone-700 dark:bg-stone-950">
              {webhook.url || "—"}
            </span>
            <button type="button" onClick={() => copy("url", webhook.url)} disabled={!webhook.url}
              className="shrink-0 rounded-md border border-stone-300 px-2.5 py-1.5 text-xs text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
              {copied === "url" ? "Kopirano" : "Kopiraj"}
            </button>
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-stone-700 dark:text-stone-300">Verify token</dt>
          <dd className="m-0 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate tracking-wide rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-xs dark:border-stone-700 dark:bg-stone-950">
              {token || "još nije generiran"}
            </span>
            {token && (
              <button type="button" onClick={() => copy("token", token)}
                className="shrink-0 rounded-md border border-stone-300 px-2.5 py-1.5 text-xs text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
                {copied === "token" ? "Kopirano" : "Kopiraj"}
              </button>
            )}
            <button type="button" onClick={generate} disabled={busy}
              className="shrink-0 rounded-md border border-stone-300 px-2.5 py-1.5 text-xs text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800">
              {token ? "Novi token" : "Generiraj"}
            </button>
          </dd>
          {token && (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Novi token vrijedi odmah; stari prestaje, pa ga treba zamijeniti i u Meti.
            </p>
          )}
        </div>
      </dl>

      <dl className="mt-4 flex flex-col gap-2 border-t border-stone-200 pt-3 text-sm dark:border-stone-700">
        <Row term="Zadnja poruka preko webhooka"
          value={lastEventAt ? formatDateTime(lastEventAt) : "još nijedna"}
          tone={lastEventAt ? "ok" : undefined} />
        <Row term="Primljeno ukupno" value={String(received)} />
        {lastRejectedAt && (
          <Row term="Zadnja odbijena (kriv potpis)" value={formatDateTime(lastRejectedAt)} tone="bad" />
        )}
      </dl>
    </section>
  );
}

function ConnectionTab({
  connection, pbUrl, pbApiUrl, account,
}: {
  connection: { ok: true; orders: number } | { ok: false; message: string };
  pbUrl: string;
  pbApiUrl: string | null;
  account: { name: string; username: string; selfOnly: boolean };
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card}>
        <h3 className={legend}>PocketBase</h3>
        <dl className="flex flex-col gap-2 text-sm">
          <Row term="Adresa" value={pbUrl} />
          {pbApiUrl && <Row term="Poslužitelj se spaja na" value={pbApiUrl} />}
          <Row term="Stanje" value={connection.ok ? "Dostupan" : connection.message}
            tone={connection.ok ? "ok" : "bad"} />
          <Row term="Naloga u bazi" value={connection.ok ? String(connection.orders) : "—"} />
        </dl>
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          Javna adresa mijenja se kroz <span className="rounded border border-stone-200 bg-stone-50 px-1 tracking-wide dark:border-stone-700 dark:bg-stone-950">NEXT_PUBLIC_PB_URL</span> i
          traži ponovnu izgradnju. Poslužitelj se može spajati izravno, mimo
          Cloudflarea, kroz <span className="rounded border border-stone-200 bg-stone-50 px-1 tracking-wide dark:border-stone-700 dark:bg-stone-950">PB_INTERNAL_URL</span>.
        </p>
      </section>

      <section className={card}>
        <h3 className={legend}>Prijavljeni račun</h3>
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
