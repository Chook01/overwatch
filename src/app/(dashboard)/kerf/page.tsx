import { featureOff } from "@/components/FeatureOff";
import { Cookie, Norican, Pacifico, Satisfy, Style_Script } from "next/font/google";
import { KerfStudio } from "./KerfStudio";

/**
 * The script faces are the material this tool works in, not interface
 * furniture — the one place in the app where a second typeface is the point.
 * The interface around them stays in Geist.
 *
 * `display: "block"` rather than the usual swap: the canvas measures whatever
 * is loaded at the time, and a fallback face would be laid out and welded as
 * if it were the real one.
 *
 * `variable`, never `className`: next/font's `className` sets `font-family` on
 * whatever carries it, so applying five of them to a wrapper renders the whole
 * tool in the last one. The variable form only declares a token, and the two
 * places that actually want a script face — the font previews and the canvas —
 * name it themselves.
 *
 * Each is called separately because next/font types the allowed subsets per
 * family, so one shared options object cannot satisfy them all.
 */
const pacifico = Pacifico({ subsets: ["latin"], weight: "400", display: "block", variable: "--font-pacifico" });
const cookie = Cookie({ subsets: ["latin"], weight: "400", display: "block", variable: "--font-cookie" });
const satisfy = Satisfy({ subsets: ["latin"], weight: "400", display: "block", variable: "--font-satisfy" });
const norican = Norican({ subsets: ["latin"], weight: "400", display: "block", variable: "--font-norican" });
const styleScript = Style_Script({ subsets: ["latin"], weight: "400", display: "block", variable: "--font-style-script" });

const FONTS = [
  { id: "pacifico", label: "Pacifico", font: pacifico },
  { id: "cookie", label: "Cookie", font: cookie },
  { id: "satisfy", label: "Satisfy", font: satisfy },
  { id: "norican", label: "Norican", font: norican },
  { id: "style-script", label: "Style Script", font: styleScript },
];

export default async function KerfPage() {
  const off = await featureOff("kerf");
  if (off) return off;

  // The variable classes bring the @font-face rules onto the page without
  // changing what anything is set in.
  return (
    <div className={FONTS.map((f) => f.font.variable).join(" ")}>
      <KerfStudio
        fonts={FONTS.map((f) => ({
          id: f.id,
          label: f.label,
          family: f.font.style.fontFamily,
        }))}
      />
    </div>
  );
}
