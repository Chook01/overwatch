/**
 * The Kerf pipeline: script text in, one welded outline out.
 *
 * Text is rasterised through the font, thickened, joined into a single region,
 * then traced back to vector rings at true millimetre scale. Working in pixels
 * and coming back out is what makes "weld these letters together" tractable at
 * all — the same job on Bézier outlines is a boolean-union problem.
 *
 * Browser-only: it measures and rasterises with canvas.
 */
import {
  boxGap, closestPair, dilate, drawThickLine, edt2d, label,
  polyArea, ringToPath, simplify, traceContours,
  type Component, type Mask,
} from "./geometry";

export type Align = "left" | "center" | "right";
export type JoinMethod = "move" | "bridge" | "none";

export interface KerfSettings {
  text: string;
  /** Resolved CSS family name — next/font hashes these, so it is passed in. */
  fontFamily: string;
  align: Align;
  sizeMm: number;
  thickMm: number;
  spacingMm: number;
  lineH: number;
  method: JoinMethod;
  joinDots: boolean;
  overlapMm: number;
  bridgeMm: number;
  baseBar: boolean;
  barMm: number;
  smooth: boolean;
}

export interface KerfResult {
  /** Path data in millimetres, origin at the top-left of the piece. */
  d: string;
  widthMm: number;
  heightMm: number;
  pieces: number;
  rings: number;
  /** Narrowest stroke in the artwork, the number that decides if it survives. */
  thinMm: number | null;
  nudges: number;
  bridges: number;
  marksMoved: number;
}

const TARGET_PPMM = 8;
const MAX_PIXELS = 6e6;

let measCanvas: HTMLCanvasElement | null = null;
let workCanvas: HTMLCanvasElement | null = null;
let glyphCanvas: HTMLCanvasElement | null = null;

function ctx2d(which: "meas" | "work" | "glyph"): CanvasRenderingContext2D {
  if (which === "meas") {
    measCanvas ??= document.createElement("canvas");
    return measCanvas.getContext("2d")!;
  }
  if (which === "work") {
    workCanvas ??= document.createElement("canvas");
    return workCanvas.getContext("2d", { willReadFrequently: true })!;
  }
  glyphCanvas ??= document.createElement("canvas");
  return glyphCanvas.getContext("2d", { willReadFrequently: true })!;
}

/** Chrome and Firefox take letterSpacing on the context; Safari does not. */
function nativeLetterSpacing(): boolean {
  return "letterSpacing" in ctx2d("meas");
}

const SEGMENTER =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** Split on graphemes, so "ć" or "e + combining acute" stays one unit. */
function graphemes(s: string): string[] {
  return SEGMENTER ? Array.from(SEGMENTER.segment(s), (x) => x.segment) : Array.from(s);
}

function applyFont(
  ctx: CanvasRenderingContext2D, family: string, px: number, spacingPx: number,
) {
  ctx.font = `${px}px ${family}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  if (nativeLetterSpacing()) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${(spacingPx || 0).toFixed(2)}px`;
  }
}

function hasInk(m: TextMetrics): boolean {
  return (
    m.actualBoundingBoxLeft + m.actualBoundingBoxRight > 0.5 &&
    m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0.5
  );
}

interface Line {
  text: string;
  width: number;
  left: number;
  right: number;
  asc: number;
  desc: number;
  pos: number[] | null;
  chars?: string[];
  ox: number;
  by: number;
}

function layoutLine(
  ctx: CanvasRenderingContext2D, text: string, spacingPx: number,
): Line {
  const m = ctx.measureText(text);
  if (nativeLetterSpacing() || text.length < 2) {
    return {
      text, width: m.width,
      left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight,
      asc: m.actualBoundingBoxAscent, desc: m.actualBoundingBoxDescent,
      pos: null, ox: 0, by: 0,
    };
  }
  // Fallback: place each grapheme by hand, which loses kerning pairs.
  const chars = graphemes(text);
  const pos: number[] = [];
  let left = 0, right = 0, asc = 0, desc = 0;
  for (let i = 0; i < chars.length; i++) {
    const x = (i ? ctx.measureText(chars.slice(0, i).join("")).width : 0) + i * spacingPx;
    pos.push(x);
    const cm = ctx.measureText(chars[i]);
    asc = Math.max(asc, cm.actualBoundingBoxAscent);
    desc = Math.max(desc, cm.actualBoundingBoxDescent);
    left = Math.max(left, cm.actualBoundingBoxLeft - x);
    right = Math.max(right, x + cm.actualBoundingBoxRight);
  }
  return {
    text, width: m.width + spacingPx * Math.max(0, chars.length - 1),
    left, right, asc, desc, pos, chars, ox: 0, by: 0,
  };
}

function drawLine(ctx: CanvasRenderingContext2D, l: Line, x: number, y: number) {
  if (l.pos && l.chars) {
    for (let i = 0; i < l.chars.length; i++) ctx.fillText(l.chars[i], x + l.pos[i], y);
  } else ctx.fillText(l.text, x, y);
}

interface Layout {
  scale: number;
  fontPx: number;
  spacingPx: number;
  barPx: number;
  r: number;
  L: Line[];
  w: number;
  h: number;
  ox: number;
  oy: number;
}

function layout(S: KerfSettings, lines: string[], fontPx: number): Layout | null {
  const scale = fontPx / S.sizeMm;
  const spacingPx = S.spacingMm * scale;
  const lineHPx = S.lineH * fontPx;
  const barPx = S.baseBar ? Math.max(1, S.barMm * scale) : 0;
  const meas = ctx2d("meas");
  applyFont(meas, S.fontFamily, fontPx, spacingPx);

  const L = lines.map((t) => layoutLine(meas, t, spacingPx));
  const maxW = Math.max(1, ...L.map((l) => l.width));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;

  L.forEach((l, i) => {
    l.ox = S.align === "left" ? 0 : S.align === "right" ? maxW - l.width : (maxW - l.width) / 2;
    l.by = i * lineHPx;
    if (!l.text.trim()) return;
    x0 = Math.min(x0, l.ox - l.left);
    x1 = Math.max(x1, l.ox + l.right);
    y0 = Math.min(y0, l.by - l.asc);
    y1 = Math.max(y1, l.by + l.desc);
    if (barPx) {
      x0 = Math.min(x0, l.ox);
      x1 = Math.max(x1, l.ox + l.width);
      y0 = Math.min(y0, l.by - barPx / 2);
      y1 = Math.max(y1, l.by + barPx / 2);
    }
  });
  if (!isFinite(x0)) return null;

  const r = (S.thickMm / 2) * scale;
  const pad = Math.ceil(r + 6);
  return {
    scale, fontPx, spacingPx, barPx, r, L,
    w: Math.ceil(x1 - x0) + 2 * pad,
    h: Math.ceil(y1 - y0) + 2 * pad,
    ox: pad - x0, oy: pad - y0,
  };
}

interface Raster {
  bin: Mask;
  w: number;
  h: number;
  bars: { x0: number; x1: number; yc: number }[];
  nudges?: number;
}

/** The font's own spacing, drawn in one pass. */
function rasterAsSet(S: KerfSettings, lay: Layout): Raster {
  const { w, h } = lay;
  const ctx = ctx2d("work");
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  applyFont(ctx, S.fontFamily, lay.fontPx, lay.spacingPx);
  lay.L.forEach((l) => {
    if (l.text.trim()) drawLine(ctx, l, l.ox + lay.ox, l.by + lay.oy);
  });

  const img = ctx.getImageData(0, 0, w, h).data;
  let bin: Mask = new Uint8Array(w * h);
  for (let i = 0, n = w * h; i < n; i++) bin[i] = img[i * 4 + 3] >= 128 ? 1 : 0;
  bin = dilate(bin, w, h, lay.r);

  const bars = lay.L.filter((l) => l.text.trim()).map((l) => ({
    x0: Math.round(l.ox + lay.ox),
    x1: Math.round(l.ox + lay.ox + l.width),
    yc: Math.round(l.by + lay.oy),
  }));
  return { bin, w, h, bars };
}

/**
 * Join a glyph's marks to its own body, inside that glyph's own bitmap.
 *
 * Done here rather than on the finished word because this is the last point at
 * which a dot is known to belong to a particular letter. Afterwards everything
 * is one raster, and the nearest ink to an "i" tittle in joined script is very
 * often the neighbouring letter — which is how the dot ends up welded to the
 * wrong stroke.
 *
 * The largest component is the letter; everything else is slid into it.
 */
function weldGlyph(gb: Mask, gW: number, gH: number, overlapPx: number): Mask {
  const { comps, lab } = label(gb, gW, gH);
  if (comps.length < 2) return gb;

  let body = comps[0];
  for (const c of comps) if (c.area > body.area) body = c;

  for (const mk of comps) {
    if (mk.id === body.id) continue;
    const cp = closestPair(mk, body, gW);
    if (!isFinite(cp.d)) continue;

    const ax = cp.pa % gW, ay = (cp.pa - ax) / gW;
    const bx = cp.pb % gW, by = (cp.pb - bx) / gW;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;

    const travel = cp.d + Math.max(1, overlapPx);
    const dx = Math.round(((bx - ax) / len) * travel);
    const dy = Math.round(((by - ay) / len) * travel);
    if (!dx && !dy) continue;

    const px: number[] = [];
    for (let y = mk.y0; y <= mk.y1; y++) {
      const row = y * gW;
      for (let x = mk.x0; x <= mk.x1; x++) if (lab[row + x] === mk.id) px.push(row + x);
    }
    for (const i of px) gb[i] = 0;
    for (const i of px) {
      const x = i % gW, y = (i - x) / gW;
      const X = x + dx, Y = y + dy;
      if (X >= 0 && X < gW && Y >= 0 && Y < gH) gb[Y * gW + X] = 1;
    }
  }
  return gb;
}

function glyphBitmap(
  gctx: CanvasRenderingContext2D, family: string,
  ch: string, m: TextMetrics, fontPx: number, r: number, padG: number,
  weld: boolean, overlapPx: number,
) {
  const gW = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight) + 2 * padG;
  const gH = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + 2 * padG;
  gctx.canvas.width = gW;
  gctx.canvas.height = gH;
  applyFont(gctx, family, fontPx, 0);
  gctx.clearRect(0, 0, gW, gH);
  gctx.fillStyle = "#000";
  gctx.fillText(ch, padG + m.actualBoundingBoxLeft, padG + m.actualBoundingBoxAscent);
  const data = gctx.getImageData(0, 0, gW, gH).data;
  let gb: Mask = new Uint8Array(gW * gH);
  for (let i = 0, n = gW * gH; i < n; i++) gb[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
  gb = dilate(gb, gW, gH, r);
  // Marks are attached before the glyph is placed, while it is still known
  // which letter they belong to.
  if (weld) gb = weldGlyph(gb, gW, gH, overlapPx);
  return { gb, gW, gH };
}

/**
 * Each letter rasterised alone, then slid left until it bites into its
 * neighbour by the requested overlap. The joins are then real strokes of the
 * script rather than tabs added on top, which is what makes the result look
 * like handwriting instead of like letters wired together.
 */
function tightenLine(S: KerfSettings, text: string, lay: Layout) {
  const { fontPx, scale, spacingPx, r } = lay;
  const padG = Math.ceil(r) + 3;
  const overlapPx = Math.max(0, S.overlapMm * scale);
  const maxShift = 0.6 * fontPx;
  const meas = ctx2d("meas");
  const gctx = ctx2d("glyph");
  applyFont(meas, S.fontFamily, fontPx, 0);

  const chars = graphemes(text);
  const items: { ch: string; x: number; m: TextMetrics; ink: boolean }[] = [];
  let maxAsc = 0, maxDesc = 0, maxLeft = 0, far = 0, any = false;

  for (let i = 0; i < chars.length; i++) {
    const x = (i ? meas.measureText(chars.slice(0, i).join("")).width : 0) + i * spacingPx;
    const m = meas.measureText(chars[i]);
    const ink = chars[i].trim() !== "" && hasInk(m);
    items.push({ ch: chars[i], x, m, ink });
    if (ink) {
      any = true;
      maxAsc = Math.max(maxAsc, m.actualBoundingBoxAscent);
      maxDesc = Math.max(maxDesc, m.actualBoundingBoxDescent);
      maxLeft = Math.max(maxLeft, m.actualBoundingBoxLeft - x);
      far = Math.max(far, x + m.actualBoundingBoxRight);
    }
  }
  if (!any) return null;

  const pad = padG + 4;
  const H = Math.ceil(maxAsc + maxDesc) + 2 * pad;
  const W = Math.ceil(far + Math.max(0, maxLeft)) + 2 * pad;
  const baseY = pad + Math.ceil(maxAsc);
  const originX = pad + Math.max(0, maxLeft);
  const bin = new Uint8Array(W * H);
  const mright = new Int32Array(H).fill(-1);
  let cum = 0, prevInk = false, nudges = 0;

  for (const it of items) {
    // A word space is meaning, not slack: never close one up.
    if (!it.ink) { prevInk = false; continue; }

    const m = it.m;
    const { gb, gW, gH } = glyphBitmap(
      gctx, S.fontFamily, it.ch, m, fontPx, r, padG, S.joinDots, overlapPx,
    );
    const gleft = new Int32Array(gH).fill(-1);
    for (let y = 0; y < gH; y++) {
      const row = y * gW;
      for (let x = 0; x < gW; x++) if (gb[row + x]) { gleft[y] = x; break; }
    }

    let gx = Math.round(originX + it.x - m.actualBoundingBoxLeft - padG) - cum;
    const gy = baseY - Math.round(m.actualBoundingBoxAscent) - padG;

    if (prevInk) {
      let gap = Infinity;
      for (let y = 0; y < gH; y++) {
        if (gleft[y] < 0) continue;
        const Y = gy + y;
        if (Y < 0 || Y >= H || mright[Y] < 0) continue;
        const d = gx + gleft[y] - mright[Y] - 1;
        if (d < gap) gap = d;
      }
      if (isFinite(gap)) {
        const shift = Math.max(0, Math.min(maxShift, Math.round(gap + overlapPx)));
        if (shift > 0) { gx -= shift; cum += shift; nudges++; }
      }
    }

    for (let y = 0; y < gH; y++) {
      const Y = gy + y;
      if (Y < 0 || Y >= H) continue;
      const row = Y * W, grow = y * gW;
      for (let x = 0; x < gW; x++) {
        if (!gb[grow + x]) continue;
        const X = gx + x;
        if (X < 0 || X >= W) continue;
        bin[row + X] = 1;
        if (X > mright[Y]) mright[Y] = X;
      }
    }
    prevInk = true;
  }

  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) if (bin[row + x]) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;

  const cw = x1 - x0 + 1, ch2 = y1 - y0 + 1;
  const out = new Uint8Array(cw * ch2);
  for (let y = 0; y < ch2; y++) {
    const src = (y + y0) * W + x0, dst = y * cw;
    for (let x = 0; x < cw; x++) out[dst + x] = bin[src + x];
  }
  return { bin: out, w: cw, h: ch2, baseY: baseY - y0, nudges };
}

function rasterTightened(S: KerfSettings, raw: string[], lay: Layout): Raster | null {
  const lines = raw.map((t) => (t.trim() ? tightenLine(S, t, lay) : null));
  if (!lines.some(Boolean)) return null;

  const lineHPx = S.lineH * lay.fontPx;
  const maxW = Math.max(...lines.filter(Boolean).map((l) => l!.w));
  const placed = lines.map((l) => {
    if (!l) return null;
    return {
      ...l,
      ox: Math.round(S.align === "left" ? 0 : S.align === "right" ? maxW - l.w : (maxW - l.w) / 2),
      oy: 0,
    };
  });

  let X0 = Infinity, X1 = -Infinity, Y0 = Infinity, Y1 = -Infinity;
  placed.forEach((l, i) => {
    if (!l) return;
    l.oy = Math.round(i * lineHPx - l.baseY);
    X0 = Math.min(X0, l.ox); X1 = Math.max(X1, l.ox + l.w);
    Y0 = Math.min(Y0, l.oy); Y1 = Math.max(Y1, l.oy + l.h);
  });

  const pad = 3;
  const W = X1 - X0 + 2 * pad, H = Y1 - Y0 + 2 * pad;
  const bin = new Uint8Array(W * H);
  const bars: { x0: number; x1: number; yc: number }[] = [];
  let nudges = 0;

  placed.forEach((l) => {
    if (!l) return;
    nudges += l.nudges;
    const ox = l.ox - X0 + pad, oy = l.oy - Y0 + pad;
    for (let y = 0; y < l.h; y++) {
      const row = (oy + y) * W, lr = y * l.w;
      for (let x = 0; x < l.w; x++) if (l.bin[lr + x]) bin[row + ox + x] = 1;
    }
    bars.push({ x0: ox, x1: ox + l.w - 1, yc: oy + l.baseY });
  });

  return { bin, w: W, h: H, bars, nudges };
}

/**
 * A tittle, caron or acute is short and light next to the em square; an "i"
 * stem is taller than 0.42 em and an "o" heavier than 0.08 em².
 */
function isMarkFactory(lay: Layout, comps: Component[]) {
  const maxArea = comps.reduce((m, c) => Math.max(m, c.area), 0);
  const em = lay.fontPx;
  return (c: Component) =>
    Math.max(c.x1 - c.x0, c.y1 - c.y0) < 0.42 * em &&
    c.area < 0.08 * em * em &&
    c.area < 0.5 * maxArea;
}

/** Slide a loose dot or accent into its letter rather than bridging to it. */
function slideMarks(S: KerfSettings, bin: Mask, w: number, h: number, lay: Layout) {
  const { comps, lab } = label(bin, w, h);
  if (comps.length < 2) return 0;
  const isMark = isMarkFactory(lay, comps);
  const marks = comps.filter(isMark);
  const bodies = comps.filter((c) => !isMark(c));
  if (!marks.length || !bodies.length) return 0;

  const overlapPx = Math.max(1, S.overlapMm * lay.scale);
  let moved = 0;

  for (const mk of marks) {
    let best: { d: number; pa: number; pb: number } | null = null;
    for (const b of bodies) {
      const cp = closestPair(mk, b, w);
      if (!best || cp.d < best.d) best = cp;
    }
    if (!best || !isFinite(best.d)) continue;

    const ax = best.pa % w, ay = (best.pa - ax) / w;
    const bx = best.pb % w, by = (best.pb - bx) / w;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;

    const travel = best.d + overlapPx;
    const dx = Math.round(((bx - ax) / len) * travel);
    const dy = Math.round(((by - ay) / len) * travel);
    if (!dx && !dy) continue;

    const px: number[] = [];
    for (let y = mk.y0; y <= mk.y1; y++) {
      const row = y * w;
      for (let x = mk.x0; x <= mk.x1; x++) if (lab[row + x] === mk.id) px.push(row + x);
    }
    for (const i of px) bin[i] = 0;
    for (const i of px) {
      const x = i % w, y = (i - x) / w;
      const X = x + dx, Y = y + dy;
      if (X >= 0 && X < w && Y >= 0 && Y < h) bin[Y * w + X] = 1;
    }
    moved++;
  }
  return moved;
}

export function buildKerf(S: KerfSettings): KerfResult | null {
  const raw = S.text.replace(/\r/g, "").split("\n");
  if (!raw.join("").trim()) return null;

  let fontPx = Math.min(1200, Math.max(120, Math.round(S.sizeMm * TARGET_PPMM)));
  let lay = layout(S, raw, fontPx);
  // Step the working resolution down until the raster fits the pixel budget.
  for (let i = 0; i < 4 && lay && lay.w * lay.h > MAX_PIXELS; i++) {
    fontPx = Math.max(90, Math.floor(fontPx * Math.sqrt(MAX_PIXELS / (lay.w * lay.h)) * 0.97));
    lay = layout(S, raw, fontPx);
  }
  if (!lay) return null;

  const R =
    S.method === "move"
      ? rasterTightened(S, raw, lay) ?? rasterAsSet(S, lay)
      : rasterAsSet(S, lay);
  const { bin, w, h } = R;
  let bridges = 0, marksMoved = 0;
  const nudges = R.nudges ?? 0;

  if (lay.barPx > 0) {
    const half = lay.barPx / 2;
    R.bars.forEach((b) => {
      const yA = Math.max(0, Math.round(b.yc - half));
      const yB = Math.min(h - 1, Math.round(b.yc + half));
      const xA = Math.max(0, b.x0), xB = Math.min(w - 1, b.x1);
      for (let y = yA; y <= yB; y++) for (let x = xA; x <= xB; x++) bin[y * w + x] = 1;
    });
  }

  if (S.method === "move" && S.joinDots) marksMoved = slideMarks(S, bin, w, h, lay);

  let comps = label(bin, w, h).comps;
  if (S.method === "bridge" && comps.length > 1) {
    const isMark = isMarkFactory(lay, comps);
    const nodes = S.joinDots ? comps.slice() : comps.filter((c) => !isMark(c));
    if (nodes.length > 1) {
      // Prim's algorithm: the cheapest set of tabs that leaves one piece.
      const r = Math.max(0.6, (S.bridgeMm / 2) * lay.scale);
      const inTree = new Array<boolean>(nodes.length).fill(false);
      const best = new Array<{ d: number; pa: number; pb: number } | null>(nodes.length).fill(null);
      inTree[0] = true;

      const relax = (k: number) => {
        for (let j = 0; j < nodes.length; j++) {
          if (inTree[j]) continue;
          // Box gap is a lower bound, so a worse one cannot win.
          if (best[j] && boxGap(nodes[k], nodes[j]) > best[j]!.d) continue;
          const cp = closestPair(nodes[k], nodes[j], w);
          if (!best[j] || cp.d < best[j]!.d) best[j] = { d: cp.d, pa: cp.pa, pb: cp.pb };
        }
      };
      relax(0);

      for (let n = 1; n < nodes.length; n++) {
        let pick = -1, pd = Infinity;
        for (let j = 0; j < nodes.length; j++) {
          if (!inTree[j] && best[j] && best[j]!.d < pd) { pd = best[j]!.d; pick = j; }
        }
        if (pick < 0) break;
        inTree[pick] = true;
        const b = best[pick]!;
        if (b.d > 0.9) {
          const ax = b.pa % w, ay = (b.pa - ax) / w;
          const bx = b.pb % w, by = (b.pb - bx) / w;
          drawThickLine(bin, w, h, ax, ay, bx, by, r);
          bridges++;
        }
        relax(pick);
      }
    }
  }
  if (bridges || marksMoved) comps = label(bin, w, h).comps;

  // Thinnest stroke, read off the ridge of the inside distance map. The 10th
  // percentile rather than the minimum, so one stray pixel does not set it.
  let thinMm: number | null = null;
  {
    const inv = new Uint8Array(w * h);
    for (let i = 0, n = w * h; i < n; i++) inv[i] = bin[i] ? 0 : 1;
    const d = edt2d(inv, w, h);
    const ridge: number[] = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x, v = d[i];
        if (v <= 1) continue;
        if (v >= d[i - 1] && v >= d[i + 1] && v >= d[i - w] && v >= d[i + w]) ridge.push(v);
      }
    }
    if (ridge.length) {
      ridge.sort((a, b) => a - b);
      thinMm = (Math.sqrt(ridge[Math.floor(ridge.length * 0.1)]) * 2) / lay.scale;
    }
  }

  const mmPerPx = 1 / lay.scale;
  const minArea = Math.pow(0.35 * lay.scale, 2);
  const eps = S.smooth ? 0.55 : 0.3;
  const rings = traceContours(bin, w, h)
    .filter((p) => Math.abs(polyArea(p)) >= minArea)
    .map((p) => simplify(p, eps));

  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  rings.forEach((p) => {
    for (let i = 0; i < p.length; i += 2) {
      if (p[i] < bx0) bx0 = p[i];
      if (p[i] > bx1) bx1 = p[i];
      if (p[i + 1] < by0) by0 = p[i + 1];
      if (p[i + 1] > by1) by1 = p[i + 1];
    }
  });
  if (!isFinite(bx0)) return null;

  const round = (v: number) => Math.round(v * 100) / 100;
  const d = rings
    .map((p) => {
      const n = p.length / 2;
      const q = new Array<number>(p.length);
      for (let i = 0; i < n; i++) {
        q[i * 2] = round((p[i * 2] - bx0) * mmPerPx);
        q[i * 2 + 1] = round((p[i * 2 + 1] - by0) * mmPerPx);
      }
      return ringToPath(q, S.smooth);
    })
    .join("");

  return {
    d,
    widthMm: (bx1 - bx0) * mmPerPx,
    heightMm: (by1 - by0) * mmPerPx,
    pieces: comps.length,
    rings: rings.length,
    thinMm,
    nudges, bridges, marksMoved,
  };
}

/** A standalone SVG file, true size in millimetres, hairline and unfilled. */
export function kerfSvgFile(res: KerfResult, title: string): string {
  const w = res.widthMm.toFixed(2);
  const h = res.heightMm.toFixed(2);
  const clean = title.replace(/[<&>]/g, "").replace(/\s+/g, " ").trim();
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
<title>${clean}</title>
<g fill="none" stroke="#000000" stroke-width="0.1">
<path d="${res.d}"/>
</g>
</svg>`;
}
