/**
 * Target shapes for the sand. Each shape is drawn on a 2D canvas and sampled
 * into `n` points (x, y, z, highlight) in world units, where 1 unit = 1 CSS
 * pixel and the origin is the centre of the viewport, y up.
 *
 * Drawing convention: white (#fff) is sand, pure red (#f00) is sand that glows
 * marigold (the "highlight" channel).
 */

export type Layout = { w: number; h: number; wide: boolean; family: string };
export type ShapeName = "dune" | "nust" | "orbit" | "bars" | "bell" | "focus" | "chat" | "word";
export const SHAPES: ShapeName[] = ["dune", "nust", "orbit", "bars", "bell", "focus", "chat", "word"];

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;
const WHITE = "#fff";
const RED = "#f00";

/** Where feature shapes sit: right half on wide screens, upper middle on phones. */
function featureBox(l: Layout) {
  if (l.wide) return { cx: l.w * 0.68, cy: l.h * 0.5, s: Math.min(l.h * 0.6, l.w * 0.36) };
  return { cx: l.w / 2, cy: l.h * 0.33, s: Math.min(l.w * 0.74, l.h * 0.36) };
}

function word(ctx: Ctx, l: Layout, text: string, cy: number, maxFrac: number) {
  let size = Math.min(l.h * 0.36, l.w * 0.34);
  const font = () => (ctx.font = `800 ${size}px ${l.family}`);
  font();
  const maxW = l.w * maxFrac;
  const mw = ctx.measureText(text).width;
  if (mw > maxW) {
    size *= maxW / mw;
    font();
  }
  const m = ctx.measureText(text);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = WHITE;
  ctx.fillText(text, l.w / 2, cy + m.actualBoundingBoxAscent / 2);
}

const DRAW: Record<Exclude<ShapeName, "dune">, (ctx: Ctx, l: Layout) => void> = {
  nust(ctx, l) {
    word(ctx, l, "NUST", l.wide ? l.h * 0.44 : l.h * 0.36, l.wide ? 0.72 : 0.9);
  },
  orbit(ctx, l) {
    const { cx, cy, s } = featureBox(l);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-28 * Math.PI) / 180);
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = s * 0.035;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.5, s * 0.22, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.62, s * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Course planets on the rings.
    ctx.fillStyle = WHITE;
    for (const [a, r, k] of [[0.3, 0.5, 0.05], [2.4, 0.5, 0.04], [4.3, 0.62, 0.035]] as const) {
      const rx = s * r, ry = s * (r === 0.5 ? 0.22 : 0.3);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rx, Math.sin(a) * ry, s * k, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // The sun: today.
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.15, 0, Math.PI * 2);
    ctx.fill();
  },
  bars(ctx, l) {
    const { cx, cy, s } = featureBox(l);
    const you = [0.62, 0.84, 0.48, 0.92, 0.74];
    const avg = [0.55, 0.66, 0.6, 0.7, 0.58];
    const n = you.length;
    const gw = s / n;
    const bw = gw * 0.32;
    const base = cy + s * 0.42;
    const top = s * 0.85;
    ctx.lineWidth = Math.max(2, bw * 0.16);
    for (let i = 0; i < n; i++) {
      const x0 = cx - s / 2 + i * gw + gw * 0.12;
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.roundRect(x0, base - you[i] * top, bw, you[i] * top, [bw / 2, bw / 2, 0, 0]);
      ctx.fill();
      ctx.strokeStyle = WHITE;
      ctx.beginPath();
      ctx.roundRect(x0 + bw * 1.18, base - avg[i] * top, bw, avg[i] * top, [bw / 2, bw / 2, 0, 0]);
      ctx.stroke();
    }
    ctx.fillStyle = WHITE;
    ctx.fillRect(cx - s * 0.55, base + s * 0.02, s * 1.1, Math.max(3, s * 0.014));
  },
  bell(ctx, l) {
    const { cx, cy, s } = featureBox(l);
    const w = s * 0.62, top = cy - s * 0.36, bottom = cy + s * 0.26;
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 - s * 0.06, bottom);
    ctx.quadraticCurveTo(cx - w / 2, bottom - s * 0.1, cx - w / 2, cy);
    ctx.bezierCurveTo(cx - w / 2, top - s * 0.02, cx - w * 0.2, top, cx, top);
    ctx.bezierCurveTo(cx + w * 0.2, top, cx + w / 2, top - s * 0.02, cx + w / 2, cy);
    ctx.quadraticCurveTo(cx + w / 2, bottom - s * 0.1, cx + w / 2 + s * 0.06, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, bottom + s * 0.08, s * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, top - s * 0.04, s * 0.045, 0, Math.PI * 2);
    ctx.fill();
    // Badge: two days.
    const bx = cx + w * 0.5, by = top + s * 0.06, br = s * 0.2;
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(bx, by, br * 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    ctx.font = `800 ${br * 1.3}px ${l.family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("2", bx, by + br * 0.06);
    ctx.globalCompositeOperation = "source-over";
  },
  focus(ctx, l) {
    const { cx, cy, s } = featureBox(l);
    const r = s * 0.42;
    ctx.lineCap = "round";
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = RED;
    ctx.lineWidth = s * 0.07;
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * 0.72);
    ctx.stroke();
    ctx.fillStyle = WHITE;
    ctx.font = `800 ${s * 0.22}px ${l.family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("25:00", cx, cy + s * 0.01);
  },
  chat(ctx, l) {
    const { cx, cy, s } = featureBox(l);
    const w = s * 0.95, h = s * 0.62, x = cx - w / 2, y = cy - h / 2 - s * 0.05;
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = s * 0.035;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, s * 0.1);
    ctx.stroke();
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.18, y + h - 2);
    ctx.lineTo(x + w * 0.12, y + h + s * 0.16);
    ctx.lineTo(x + w * 0.36, y + h - 2);
    ctx.closePath();
    ctx.fill();
    // Lines of an answer, then a typing indicator.
    const lines = [0.78, 0.6, 0.7];
    lines.forEach((f, i) => {
      ctx.fillRect(x + w * 0.1, y + h * (0.22 + i * 0.17), w * 0.8 * f, s * 0.035);
    });
    ctx.fillStyle = RED;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x + w * 0.13 + i * s * 0.08, y + h * 0.8, s * 0.028, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  word(ctx, l) {
    word(ctx, l, "Orbit", l.wide ? l.h * 0.4 : l.h * 0.32, l.wide ? 0.62 : 0.86);
  },
};

function sample(l: Layout, n: number, draw: (ctx: Ctx, l: Layout) => void, r: () => number, depth: number) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(l.w);
  c.height = Math.ceil(l.h);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  draw(ctx, l);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  const step = l.wide ? 2 : 1;
  const pts: number[] = [];
  for (let y = 0; y < c.height; y += step) {
    for (let x = 0; x < c.width; x += step) {
      const k = (y * c.width + x) * 4;
      if (data[k + 3] > 140 && data[k] > 140) pts.push(x, y, data[k + 1] < 100 ? 1 : 0);
    }
  }
  const total = pts.length / 3;
  const raw: { x: number; y: number; z: number; hi: number }[] = [];
  for (let i = 0; i < n; i++) {
    const k = Math.floor(r() * total) * 3;
    raw.push({
      x: pts[k] + (r() - 0.5) * step - l.w / 2,
      y: l.h / 2 - (pts[k + 1] + (r() - 0.5) * step),
      z: (r() - 0.5) * depth,
      hi: pts[k + 2],
    });
  }
  return raw;
}

function dune(l: Layout, n: number, r: () => number) {
  const ridge = (x: number) => {
    const u = x / l.w;
    return l.h * (0.12 + 0.045 * Math.sin(u * 7.2 + 1.1) + 0.025 * Math.sin(u * 17.3 + 0.4) + 0.06 * (1 - u));
  };
  const out: { x: number; y: number; z: number; hi: number; depth: number }[] = [];
  for (let i = 0; i < n; i++) {
    const x = -0.05 * l.w + r() * 1.1 * l.w;
    const depth = Math.pow(r(), 1.8);
    const y = l.h - ridge(x) * (1 - depth) + 2;
    out.push({ x: x - l.w / 2, y: l.h / 2 - y, z: (r() - 0.5) * 160, hi: 0, depth });
  }
  return out;
}

/**
 * Every shape is sorted left to right (with a little noise) and grain i takes
 * the i-th point, so neighbouring grains stay neighbours from shape to shape
 * and the wind visibly sweeps across.
 */
export function buildShapes(l: Layout, n: number) {
  const r = rng(1973);
  const noise = () => (r() - 0.5) * l.w * 0.16;
  const sorted = <T extends { x: number }>(pts: T[]) => pts.map((p) => ({ p, k: p.x + noise() })).sort((a, b) => a.k - b.k).map((e) => e.p);

  const d = sorted(dune(l, n, r));
  const targets: Float32Array[] = [];
  const toArray = (pts: { x: number; y: number; z: number; hi: number }[]) => {
    const a = new Float32Array(n * 4);
    pts.forEach((p, i) => a.set([p.x, p.y, p.z, p.hi], i * 4));
    return a;
  };
  targets.push(toArray(d));
  for (const name of SHAPES.slice(1) as Exclude<ShapeName, "dune">[]) {
    targets.push(toArray(sorted(sample(l, n, DRAW[name], r, name === "bars" || name === "orbit" ? 90 : 40))));
  }

  // Per grain: colour (by dune depth), delay, swirl phase, lift, size.
  const color = new Float32Array(n * 3);
  const rand = new Float32Array(n * 4);
  const palette = [[0.965, 0.863, 0.667], [0.91, 0.769, 0.541], [0.812, 0.635, 0.4], [0.659, 0.478, 0.271], [1, 0.714, 0.153], [0.553, 0.706, 1]];
  d.forEach((g, i) => {
    const roll = r();
    const c = roll < 0.025 ? 4 : roll < 0.04 ? 5 : g.depth < 0.06 ? 0 : g.depth < 0.3 ? 1 : g.depth < 0.65 ? 2 : 3;
    color.set(palette[c], i * 3);
    rand.set([Math.min(0.58, (i / n) * 0.4 + r() * 0.18), r() * Math.PI * 2, l.h * (0.08 + r() * 0.3), r()], i * 4);
  });
  return { targets, color, rand };
}
