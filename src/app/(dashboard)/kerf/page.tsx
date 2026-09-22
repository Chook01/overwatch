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
 * Each is called separately because next/font types the allowed subsets per
 * family, so one shared options object cannot satisfy them all.
 */
const pacifico = Pacifico({ subsets: ["latin"], weight: "400", display: "block" });
const cookie = Cookie({ subsets: ["latin"], weight: "400", display: "block" });
const satisfy = Satisfy({ subsets: ["latin"], weight: "400", display: "block" });
const norican = Norican({ subsets: ["latin"], weight: "400", display: "block" });
const styleScript = Style_Script({ subsets: ["latin"], weight: "400", display: "block" });

const FONTS = [
  { id: "pacifico", label: "Pacifico", font: pacifico },
  { id: "cookie", label: "Cookie", font: cookie },
  { id: "satisfy", label: "Satisfy", font: satisfy },
  { id: "norican", label: "Norican", font: norican },
  { id: "style-script", label: "Style Script", font: styleScript },
];

export default function KerfPage() {
  // The classes are applied so the browser actually fetches each face; the
  // canvas then asks for it by the hashed family name next/font generated.
  return (
    <div className={FONTS.map((f) => f.font.className).join(" ")}>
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
