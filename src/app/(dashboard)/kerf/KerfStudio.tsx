"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildKerf, kerfSvgFile,
  type Align, type JoinMethod, type KerfResult, type KerfSettings,
} from "@/lib/kerf/build";

export interface FontChoice {
  id: string;
  label: string;
  /** Resolved family name from next/font, usable in `ctx.font`. */
  family: string;
}

const card =
  "rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-900";
const legend =
  "mb-3 text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500";

const METHOD_HINT: Record<JoinMethod, string> = {
  move: "Svako slovo se pomiče ulijevo dok ne zagrize u susjedno, pa su spojevi pravi potezi pisma, a ne naknadno dodane crte. Razmaci među riječima ostaju.",
  bridge: "Slova ostaju gdje ih font postavi, a tanki mostić se dodaje svuda gdje se dva komada još ne dodiruju.",
  none: "Ništa se ne spaja — dobivate obris teksta točno onako kako ga font slaže.",
};

export function KerfStudio({ fonts }: { fonts: FontChoice[] }) {
  const [text, setText] = useState("Amelia");
  const [fontId, setFontId] = useState(fonts[0]?.id ?? "");
  const [align, setAlign] = useState<Align>("center");
  const [sizeMm, setSizeMm] = useState(60);
  const [thickMm, setThickMm] = useState(1);
  const [spacingMm, setSpacingMm] = useState(0);
  const [overlapMm, setOverlapMm] = useState(1);
  const [lineH, setLineH] = useState(1);
  const [method, setMethod] = useState<JoinMethod>("move");
  const [joinDots, setJoinDots] = useState(true);
  const [bridgeMm, setBridgeMm] = useState(1.2);
  const [baseBar, setBaseBar] = useState(false);
  const [barMm, setBarMm] = useState(3);
  const [smooth, setSmooth] = useState(true);
  // Cut lines first: this is a tool for producing a cut file, and that view is
  // what the file actually is. Material is the "what will it look like" check.
  const [view, setView] = useState<"material" | "lines">("lines");

  // The last finished build, kept with the settings that produced it. Holding
  // both means "is a rebuild pending" is derived by comparing them, rather than
  // being a third piece of state that has to be flipped on and off in step.
  const [render, setRender] = useState<{ settings: KerfSettings; result: KerfResult | null } | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [note, setNote] = useState("Putanje su u pravoj veličini u milimetrima: tanki obris, bez ispune, spremno za rez.");
  const [noteIsError, setNoteIsError] = useState(false);

  const family = fonts.find((f) => f.id === fontId)?.family ?? fonts[0]?.family ?? "cursive";

  const settings: KerfSettings = useMemo(
    () => ({
      text, fontFamily: family, align, sizeMm, thickMm, spacingMm, lineH,
      method, joinDots, overlapMm, bridgeMm, baseBar, barMm, smooth,
    }),
    [text, family, align, sizeMm, thickMm, spacingMm, lineH, method, joinDots,
     overlapMm, bridgeMm, baseBar, barMm, smooth],
  );

  // Canvas measures against whatever is loaded at the time, so a build before
  // the script faces arrive would silently lay the text out in a fallback.
  useEffect(() => {
    let cancelled = false;
    // allSettled, then `ready` unconditionally: if one face fails to load, the
    // wait for the rest must still happen. A catch that skipped `ready` would
    // let the first build run against a fallback face and weld that instead.
    Promise.allSettled(fonts.map((f) => document.fonts.load(`80px ${f.family}`)))
      .then(() => document.fonts.ready)
      .catch(() => undefined)
      .then(() => { if (!cancelled) setFontsReady(true); });
    return () => { cancelled = true; };
  }, [fonts]);

  // Debounced so dragging a slider does not queue a raster per frame.
  useEffect(() => {
    if (!fontsReady) return;
    const timer = setTimeout(() => {
      try {
        setRender({ settings, result: buildKerf(settings) });
      } catch (error) {
        console.error(error);
        setRender({ settings, result: null });
        setNote("Nešto je pošlo po zlu pri slaganju. Pokušajte s manjom veličinom ili kraćim tekstom.");
        setNoteIsError(true);
      }
    }, 170);
    return () => clearTimeout(timer);
  }, [settings, fontsReady]);

  // `settings` is memoised on its inputs, so a different identity means
  // something the build depends on has changed and the preview is stale.
  const result = render?.result ?? null;
  const busy = !fontsReady || render?.settings !== settings;

  const svg = useMemo(
    () => (result ? kerfSvgFile(result, `${text.trim()} — ${fonts.find((f) => f.id === fontId)?.label ?? ""}`) : ""),
    [result, text, fontId, fonts],
  );

  const fileName = useMemo(() => {
    const first = text.split("\n")[0]?.trim() ?? "";
    const safe = first.replace(/[^\p{L}\p{N}\- ]+/gu, "").trim().slice(0, 40);
    return `${safe || "kerf"}.svg`;
  }, [text]);

  const download = useCallback(() => {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    // Revoking immediately can cancel the save in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNote(`Spremljeno kao ${fileName} — obrisi su 1:1 u milimetrima.`);
    setNoteIsError(false);
  }, [svg, fileName]);

  const copy = useCallback(async () => {
    if (!svg) return;
    try {
      await navigator.clipboard.writeText(svg);
      setNote("SVG kopiran. Zalijepite ga u LightBurn, Illustrator ili .svg datoteku.");
      setNoteIsError(false);
    } catch {
      setNote("Kopiranje je blokirano. Upotrijebite Preuzmi SVG.");
      setNoteIsError(true);
    }
  }, [svg]);

  const sample = (text.split("\n").find((l) => l.trim()) ?? "Abc").trim().slice(0, 7) || "Abc";
  const onePiece = result?.pieces === 1;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Kerf</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Povezani rukopisni tekst, spojen u jedan komad i spremljen kao SVG spreman za rez.
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Stage
          result={result}
          busy={busy}
          view={view}
          onView={setView}
          onePiece={onePiece}
          method={method}
          text={text}
        />

        <div className="flex flex-col gap-4">
          <section className={card}>
            <h2 className={legend}>Tekst</h2>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              spellCheck={false}
              placeholder="Upišite ime"
              className="w-full resize-y rounded-md border border-stone-300 bg-white px-3 py-2 text-base text-stone-900 placeholder:text-stone-400 focus:border-brass-600 focus:outline-none focus:ring-1 focus:ring-brass-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100"
            />

            <div className="mt-3 grid grid-cols-2 gap-2">
              {fonts.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFontId(f.id)}
                  aria-pressed={f.id === fontId}
                  className={`flex flex-col items-start gap-0.5 overflow-hidden rounded-md border px-3 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 ${
                    f.id === fontId
                      ? "border-brass-600 bg-brass-50 dark:border-brass-400 dark:bg-stone-800"
                      : "border-stone-300 hover:border-stone-400 dark:border-stone-600 dark:hover:border-stone-500"
                  }`}
                >
                  <span
                    style={{ fontFamily: f.family }}
                    className="max-w-full truncate text-2xl leading-tight text-stone-900 dark:text-stone-100"
                  >
                    {sample}
                  </span>
                  <span
                    className={`text-xs ${
                      f.id === fontId
                        ? "text-brass-700 dark:text-brass-300"
                        : "text-stone-500 dark:text-stone-400"
                    }`}
                  >
                    {f.label}
                  </span>
                </button>
              ))}
            </div>

            <Segmented
              className="mt-3"
              label="Poravnanje"
              value={align}
              onChange={setAlign}
              options={[
                { value: "left", label: "Lijevo" },
                { value: "center", label: "Sredina" },
                { value: "right", label: "Desno" },
              ]}
            />
          </section>

          <section className={card}>
            <h2 className={legend}>Oblik</h2>
            <div className="flex flex-col gap-3">
              <Slider label="Veličina slova" value={sizeMm} onChange={setSizeMm} min={15} max={200} step={1} format={(v) => `${v.toFixed(0)} mm`} />
              <Slider label="Debljina" value={thickMm} onChange={setThickMm} min={0} max={6} step={0.1} format={(v) => `${v.toFixed(1)} mm`} />
              <Hint>Podjednako podebljava svaki potez. Deblji potezi preživljavaju rez i privlače susjedna slova.</Hint>

              {method === "move" ? (
                <>
                  <Slider label="Preklop slova" value={overlapMm} onChange={setOverlapMm} min={0} max={8} step={0.1} format={(v) => `${v.toFixed(1)} mm`} />
                  <Hint>Koliko se svako slovo gurne preko prvog dodira. Slova koja font ionako spaja ostaju netaknuta.</Hint>
                </>
              ) : (
                <Slider label="Razmak slova" value={spacingMm} onChange={setSpacingMm} min={-8} max={6} step={0.1} format={(v) => `${v.toFixed(1)} mm`} />
              )}

              <Slider label="Visina retka" value={lineH} onChange={setLineH} min={0.45} max={2} step={0.01} format={(v) => `${v.toFixed(2)}×`} />
              <Hint>Ispod otprilike 0,9× retci se preklapaju i stapaju u jedan blok.</Hint>
            </div>
          </section>

          <section className={card}>
            <h2 className={legend}>Spajanje</h2>
            <Segmented
              label="Način spajanja"
              value={method}
              onChange={setMethod}
              options={[
                { value: "move", label: "Pomakni slova" },
                { value: "bridge", label: "Tanki mostovi" },
                { value: "none", label: "Bez spajanja" },
              ]}
            />
            <Hint className="mt-2">{METHOD_HINT[method]}</Hint>

            {method !== "none" && (
              <Check checked={joinDots} onChange={setJoinDots} className="mt-3">
                Spoji i točke i kvačice
              </Check>
            )}

            {method === "bridge" && (
              <div className="mt-3">
                <Slider label="Širina mosta" value={bridgeMm} onChange={setBridgeMm} min={0.4} max={6} step={0.1} format={(v) => `${v.toFixed(1)} mm`} />
              </div>
            )}

            <Check checked={baseBar} onChange={setBaseBar} className="mt-3">
              Dodaj liniju u podnožju
            </Check>
            {baseBar && (
              <div className="mt-3">
                <Slider label="Debljina linije" value={barMm} onChange={setBarMm} min={0.5} max={12} step={0.1} format={(v) => `${v.toFixed(1)} mm`} />
              </div>
            )}
          </section>

          <section className={card}>
            <h2 className={legend}>Izvoz</h2>
            <Check checked={smooth} onChange={setSmooth}>
              Zagladi obris u krivulje
            </Check>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={download}
                disabled={!result}
                className="flex-1 rounded-md bg-brass-600 px-4 py-2 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950"
              >
                Preuzmi SVG
              </button>
              <button
                type="button"
                onClick={copy}
                disabled={!result}
                className="flex-1 rounded-md border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
              >
                Kopiraj SVG
              </button>
            </div>
            <p className={`mt-2 text-xs ${noteIsError ? "text-red-700 dark:text-red-400" : "text-stone-500 dark:text-stone-400"}`}>
              {note}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

function Stage({
  result, busy, view, onView, onePiece, method, text,
}: {
  result: KerfResult | null;
  busy: boolean;
  view: "material" | "lines";
  onView: (v: "material" | "lines") => void;
  onePiece: boolean;
  method: JoinMethod;
  text: string;
}) {
  const pad = result ? result.widthMm * 0.02 + 1 : 1;

  let advice = "";
  if (result && !onePiece) {
    advice =
      method !== "move"
        ? " — probajte Pomakni slova"
        : /\s/.test(text.trim())
          ? " — razmaci među riječima ostaju; linija u podnožju ih spaja"
          : " — povećajte preklop ili debljinu";
  }

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
      {/* Cut lines are drawn black, so they get a white ground in both themes —
          the same black-on-white the exported SVG is, and what a cutter's own
          software shows. On the dark stage a black stroke would disappear. */}
      <div
        className={`grid min-h-[320px] flex-1 place-items-center p-6 ${
          view === "lines" ? "bg-white" : "bg-stone-100 dark:bg-stone-950"
        }`}
      >
        {result ? (
          <svg
            viewBox={`${-pad} ${-pad} ${result.widthMm + pad * 2} ${result.heightMm + pad * 2}`}
            preserveAspectRatio="xMidYMid meet"
            style={{ aspectRatio: `${result.widthMm + pad * 2} / ${result.heightMm + pad * 2}` }}
            className={`max-h-[56vh] w-full transition-opacity ${busy ? "opacity-40" : "opacity-100"}`}
            aria-label="Pregled izrezanog komada"
          >
            {view === "material" ? (
              <path
                d={result.d}
                fill="#a9713a"
                fillRule="evenodd"
                stroke="#5b3c18"
                strokeWidth={Math.max(0.15, result.widthMm * 0.0016)}
                strokeLinejoin="round"
              />
            ) : (
              <path
                d={result.d}
                fill="none"
                stroke="#000000"
                strokeWidth={Math.max(0.12, result.widthMm * 0.0022)}
                strokeLinejoin="round"
              />
            )}
          </svg>
        ) : (
          <p
            className={`max-w-[30ch] text-center text-sm ${
              // The cut-lines ground stays white in dark mode, so the muted
              // dark-mode grey would sit on the wrong surface.
              view === "lines" ? "text-stone-500" : "text-stone-500 dark:text-stone-400"
            }`}
          >
            {busy ? "Slaganje…" : "Upišite riječ da je vidite složenu na podlozi."}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-stone-200 px-4 py-2.5 text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
        <span className="inline-flex items-center gap-2">
          <span
            className={`size-2 rounded-full ${
              onePiece ? "bg-emerald-500" : "bg-amber-500"
            }`}
            aria-hidden
          />
          <span className={onePiece ? "" : "text-amber-700 dark:text-amber-400"}>
            {!result
              ? "—"
              : onePiece
                ? "Jedan povezan komad"
                : `${result.pieces} odvojenih komada${advice}`}
          </span>
        </span>

        <span>
          Komad{" "}
          <b className="font-medium tabular-nums text-stone-900 dark:text-stone-100">
            {result ? `${result.widthMm.toFixed(1)} × ${result.heightMm.toFixed(1)} mm` : "—"}
          </b>
        </span>

        <span>
          Najtanji potez{" "}
          <b className="font-medium tabular-nums text-stone-900 dark:text-stone-100">
            {result?.thinMm != null ? `≈ ${result.thinMm.toFixed(1)} mm` : "—"}
          </b>
        </span>

        <span className="ml-auto flex overflow-hidden rounded-md border border-stone-300 dark:border-stone-600">
          {(["material", "lines"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onView(v)}
              aria-pressed={view === v}
              className={`px-3 py-1 text-xs ${
                view === v
                  ? "bg-brass-600 font-medium text-white dark:bg-brass-400 dark:text-stone-900"
                  : "bg-white text-stone-500 hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
              }`}
            >
              {v === "material" ? "Materijal" : "Linije reza"}
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}

function Slider({
  label, value, onChange, min, max, step, format,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number; max: number; step: number;
  format: (v: number) => string;
}) {
  const id = `kerf-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm text-stone-700 dark:text-stone-300">
          {label}
        </label>
        <span className="text-xs tabular-nums text-stone-500 dark:text-stone-400">
          {format(value)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="mt-1 w-full accent-brass-600 dark:accent-brass-400"
      />
    </div>
  );
}

function Segmented<T extends string>({
  label, value, onChange, options, className = "",
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex overflow-hidden rounded-md border border-stone-300 dark:border-stone-600 ${className}`}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`flex-1 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-inset ${
            value === o.value
              ? "bg-brass-600 font-medium text-white dark:bg-brass-400 dark:text-stone-900"
              : "bg-white text-stone-500 hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Check({
  checked, onChange, children, className = "",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`flex items-center gap-2.5 text-sm text-stone-700 dark:text-stone-300 ${className}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-brass-600 dark:accent-brass-400"
      />
      {children}
    </label>
  );
}

function Hint({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={`text-xs leading-relaxed text-stone-500 dark:text-stone-400 ${className}`}>
      {children}
    </p>
  );
}
