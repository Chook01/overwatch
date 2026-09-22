/**
 * Raster geometry for the Kerf tool: distance transforms, component
 * labelling, contour tracing and polyline simplification.
 *
 * All of it is pure and works on flat typed arrays, so it can be reasoned
 * about — and moved off the main thread later — without touching the canvas
 * code that feeds it.
 */

/**
 * A binary raster. Written as an alias because TypeScript parameterises typed
 * arrays by their buffer, and a `Uint8Array` built here and one returned from
 * a helper are otherwise different types.
 */
export type Mask = Uint8Array<ArrayBufferLike>;

export interface Component {
  id: number;
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** A thinned sample of the boundary, small enough to brute-force against. */
  sample: number[];
}

/** Felzenszwalb's 1-D squared distance transform. */
function edt1d(
  f: Float64Array,
  d: Float64Array,
  v: Int32Array,
  z: Float64Array,
  n: number,
) {
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  let k = 0;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dd = q - v[k];
    d[q] = dd * dd + f[v[k]];
  }
}

/** Squared distance from every pixel to the nearest set pixel in `seed`. */
export function edt2d(
  seed: Mask,
  w: number,
  h: number,
): Float64Array {
  const INF = 1e20;
  const m = Math.max(w, h);
  const f = new Float64Array(m);
  const d = new Float64Array(m);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  const out = new Float64Array(w * h);

  for (let i = 0; i < w * h; i++) out[i] = seed[i] ? 0 : INF;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = out[y * w + x];
    edt1d(f, d, v, z, h);
    for (let y = 0; y < h; y++) out[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) f[x] = out[row + x];
    edt1d(f, d, v, z, w);
    for (let x = 0; x < w; x++) out[row + x] = d[x];
  }
  return out;
}

/** Grow the set region by `r` pixels. */
export function dilate(bin: Mask, w: number, h: number, r: number): Mask {
  if (r <= 0.25) return bin;
  const dist = edt2d(bin, w, h);
  const r2 = r * r;
  const out = new Uint8Array(w * h);
  for (let i = 0, n = w * h; i < n; i++) out[i] = dist[i] <= r2 ? 1 : 0;
  return out;
}

/** 4-connected connected-component labelling. */
export function label(bin: Mask, w: number, h: number) {
  const lab = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  const comps: Component[] = [];

  for (let i = 0; i < w * h; i++) {
    if (!bin[i] || lab[i] !== -1) continue;
    const id = comps.length;
    let sp = 0;
    stack[sp++] = i;
    lab[i] = id;
    let area = 0,
      x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    const px: number[] = [];

    while (sp > 0) {
      const p = stack[--sp];
      area++;
      const x = p % w;
      const y = (p - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      // Boundary pixels only — that is all bridging ever needs.
      if (
        x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        !bin[p - 1] || !bin[p + 1] || !bin[p - w] || !bin[p + w]
      ) px.push(p);

      if (x > 0 && bin[p - 1] && lab[p - 1] === -1) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < w - 1 && bin[p + 1] && lab[p + 1] === -1) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && bin[p - w] && lab[p - w] === -1) { lab[p - w] = id; stack[sp++] = p - w; }
      if (y < h - 1 && bin[p + w] && lab[p + w] === -1) { lab[p + w] = id; stack[sp++] = p + w; }
    }

    const step = Math.max(1, Math.ceil(px.length / 140));
    const sample: number[] = [];
    for (let k = 0; k < px.length; k += step) sample.push(px[k]);
    comps.push({ id, area, x0, y0, x1, y1, sample });
  }
  return { comps, lab };
}

/** Gap between two bounding boxes; a cheap lower bound on component distance. */
export function boxGap(a: Component, b: Component): number {
  const dx = a.x0 > b.x1 ? a.x0 - b.x1 : b.x0 > a.x1 ? b.x0 - a.x1 : 0;
  const dy = a.y0 > b.y1 ? a.y0 - b.y1 : b.y0 > a.y1 ? b.y0 - a.y1 : 0;
  return Math.sqrt(dx * dx + dy * dy);
}

export function closestPair(a: Component, b: Component, w: number) {
  let best = Infinity, pa = -1, pb = -1;
  for (let i = 0; i < a.sample.length; i++) {
    const p = a.sample[i];
    const ax = p % w, ay = (p - ax) / w;
    for (let j = 0; j < b.sample.length; j++) {
      const q = b.sample[j];
      const bx = q % w, by = (q - bx) / w;
      const dx = ax - bx, dy = ay - by;
      const d = dx * dx + dy * dy;
      if (d < best) {
        best = d; pa = p; pb = q;
        if (best === 0) return { d: 0, pa, pb };
      }
    }
  }
  return { d: Math.sqrt(best), pa, pb };
}

export function stampDisc(
  bin: Mask, w: number, h: number, cx: number, cy: number, r: number,
) {
  const r2 = r * r;
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) bin[y * w + x] = 1;
    }
  }
}

export function drawThickLine(
  bin: Mask, w: number, h: number,
  ax: number, ay: number, bx: number, by: number, r: number,
) {
  const len = Math.hypot(bx - ax, by - ay);
  const n = Math.max(1, Math.ceil(len * 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    stampDisc(bin, w, h, ax + (bx - ax) * t, ay + (by - ay) * t, r);
  }
}

/** Marching edges around the 4-connected foreground; returns closed rings. */
export function traceContours(bin: Mask, w: number, h: number): number[][] {
  const cw = w + 1;
  const heads = new Int32Array(cw * (h + 1)).fill(-1);
  const ea: number[] = [], eb: number[] = [], nxt: number[] = [];

  const add = (ax: number, ay: number, bx: number, by: number) => {
    const a = ay * cw + ax, b = by * cw + bx, id = ea.length;
    ea.push(a); eb.push(b); nxt.push(heads[a]); heads[a] = id;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!bin[y * w + x]) continue;
      if (y === 0 || !bin[(y - 1) * w + x]) add(x, y, x + 1, y);
      if (x === w - 1 || !bin[y * w + x + 1]) add(x + 1, y, x + 1, y + 1);
      if (y === h - 1 || !bin[(y + 1) * w + x]) add(x + 1, y + 1, x, y + 1);
      if (x === 0 || !bin[y * w + x - 1]) add(x, y + 1, x, y);
    }
  }

  const used = new Uint8Array(ea.length);
  const out: number[][] = [];
  for (let s = 0; s < ea.length; s++) {
    if (used[s]) continue;
    let e = s;
    const pts: number[] = [];
    for (;;) {
      used[e] = 1;
      const a = ea[e], b = eb[e];
      const ax = a % cw, ay = (a - ax) / cw;
      const bx = b % cw, by = (b - bx) / cw;
      pts.push(bx, by);
      const dx = bx - ax, dy = by - ay;
      let best = -1, bestScore = -1;
      for (let id = heads[b]; id !== -1; id = nxt[id]) {
        if (used[id]) continue;
        const c = eb[id], cx = c % cw, cy = (c - cx) / cw;
        const cross = dx * (cy - by) - dy * (cx - bx);
        const score = cross > 0 ? 2 : cross === 0 ? 1 : 0;
        if (score > bestScore) { bestScore = score; best = id; }
      }
      if (best === -1) break;
      e = best;
    }
    if (pts.length >= 8) out.push(pts);
  }
  return out;
}

export function polyArea(p: number[]): number {
  let a = 0;
  for (let i = 0, n = p.length / 2; i < n; i++) {
    const j = (i + 1) % n;
    a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  return a / 2;
}

/** Ramer–Douglas–Peucker over a closed ring. */
export function simplify(p: number[], eps: number): number[] {
  const n = p.length / 2;
  if (n < 5) return p;

  // Start the ring at an extreme point so the split anchors sit on a corner.
  let si = 0, bx = Infinity, by = Infinity;
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], y = p[i * 2 + 1];
    if (x < bx || (x === bx && y < by)) { bx = x; by = y; si = i; }
  }

  const xs = new Float64Array(n + 1), ys = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const k = (si + i) % n;
    xs[i] = p[k * 2]; ys[i] = p[k * 2 + 1];
  }

  const keep = new Uint8Array(n + 1);
  keep[0] = 1; keep[n] = 1;
  const stack: [number, number][] = [[0, n]];
  const e2 = eps * eps;

  while (stack.length) {
    const [i0, i1] = stack.pop()!;
    if (i1 <= i0 + 1) continue;
    const x0 = xs[i0], y0 = ys[i0];
    const dx = xs[i1] - x0, dy = ys[i1] - y0;
    const len2 = dx * dx + dy * dy;
    let far = -1, fd = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const px = xs[i] - x0, py = ys[i] - y0;
      let d: number;
      if (len2 === 0) d = px * px + py * py;
      else {
        let t = (px * dx + py * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ox = px - t * dx, oy = py - t * dy;
        d = ox * ox + oy * oy;
      }
      if (d > fd) { fd = d; far = i; }
    }
    if (fd > e2) { keep[far] = 1; stack.push([i0, far], [far, i1]); }
  }

  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(xs[i], ys[i]);
  return out.length >= 6 ? out : p;
}

/** A closed ring as SVG path data, optionally through quadratic midpoints. */
export function ringToPath(p: number[], smooth: boolean): string {
  const n = p.length / 2;
  const X = (i: number) => p[(i % n) * 2];
  const Y = (i: number) => p[(i % n) * 2 + 1];
  let d: string;
  if (smooth && n >= 4) {
    const mx = (i: number) => (p[(i % n) * 2] + p[((i + 1) % n) * 2]) / 2;
    const my = (i: number) => (p[(i % n) * 2 + 1] + p[((i + 1) % n) * 2 + 1]) / 2;
    d = `M${mx(0)} ${my(0)}`;
    for (let i = 1; i <= n; i++) d += `Q${X(i)} ${Y(i)} ${mx(i)} ${my(i)}`;
  } else {
    d = `M${X(0)} ${Y(0)}`;
    for (let i = 1; i < n; i++) d += `L${X(i)} ${Y(i)}`;
  }
  return d + "Z";
}
