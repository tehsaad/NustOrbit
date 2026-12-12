/**
 * Target shapes for the sand. Each shape is drawn on a 2D canvas and sampled
 * into `n` points (x, y, z, highlight) in world units, where 1 unit = 1 CSS
 * pixel and the origin is the centre of the viewport, y up.
 *
 * Drawing convention: white (#fff) is sand, pure red (#f00) is sand that glows
 * marigold (the "highlight" channel).
 */

export type Layout = { w: number; h: number; wide: boolean; family: string };
export type ShapeName = "dune" | "building" | "orbit" | "bars" | "bell" | "focus" | "chat" | "lit";
/** Story order. "building" and "lit" are the Main Office (3D); "lit" has every window glowing. */
export const SHAPES: ShapeName[] = ["dune", "building", "orbit", "bars", "bell", "focus", "chat", "lit"];
export const IS_BUILDING = SHAPES.map((s) => s === "building" || s === "lit");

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

type Drawn = Exclude<ShapeName, "dune" | "building" | "lit">;
const DRAW: Record<Drawn, (ctx: Ctx, l: Layout) => void> = {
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
  // The same grains in the same places twice: dark, then with the windows lit.
  const lit = toArray(sorted(mainOffice(l, n, r)));
  const officeDark = new Float32Array(lit);
  for (let i = 3; i < officeDark.length; i += 4) officeDark[i] = officeDark[i] >= 2 ? 2 : 0;
  for (const name of SHAPES.slice(1)) {
    if (name === "building") targets.push(officeDark);
    else if (name === "lit") targets.push(lit);
    else targets.push(toArray(sorted(sample(l, n, DRAW[name as Drawn], r, name === "bars" || name === "orbit" ? 90 : 40))));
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
  return { targets, color, rand, pivot: officeBox(l) };
}

/** Where the Main Office stands: centred, a little above the middle. */
export function officeBox(l: Layout) {
  const u = l.wide ? Math.min(l.h * 0.0058, l.w * 0.005) : Math.min(l.w * 0.0075, l.h * 0.006);
  return { cx: 0, cy: l.wide ? l.h * 0.13 : l.h * 0.15, u };
}

// w channel: hi (0/1) + 2 × radial (points on round surfaces, which the shader
// fades on the side facing away from the camera so the tower reads as solid).
type P = { x: number; y: number; z: number; hi: number };

/**
 * The NUST Main Office as a point cloud, modelled from its shape (not from any
 * photo or logo): a round brick drum on a ring of columns, a row of windows and
 * a glazed clerestory, a cornice with a railing, a ribbed shallow dome, flat
 * roofed wings either side, and steps in front. Units: u (scaled to screen).
 * Window glass carries hi = 1 so the last scene can light it.
 */
function mainOffice(l: Layout, n: number, r: () => number): P[] {
  // Build once to measure, then again at the density that gives about n grains.
  const first = officeAt(l, r, 0.5);
  const pts = officeAt(l, r, (0.5 * n) / first.length);
  const { u } = officeBox(l);
  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }
  const out: P[] = [];
  for (let i = 0; i < n; i++) out.push(pts[i % pts.length]);
  return out.map((p) => ({ ...p, x: p.x + (r() - 0.5) * 0.3 * u, y: p.y + (r() - 0.5) * 0.3 * u }));
}

function officeAt(l: Layout, r: () => number, dens: number): P[] {
  const { cx, cy, u } = officeBox(l);
  const pts: P[] = [];
  const R = 22 * u;
  const g = cy - 40 * u; // ground line
  const TAU = Math.PI * 2;
  let radial = 0;
  const add = (x: number, y: number, z: number, hi = 0) => pts.push({ x: cx + x, y, z, hi: hi + radial * 2 });
  const count = (area: number) => Math.max(1, Math.round((area / (u * u)) * dens));

  // Drum wall from y0 to y1, with optional window cut-outs.
  const drum = (y0: number, y1: number, rad: number, windows?: { a: number; b: number; n: number; w: number; glass: boolean }) => {
    const k = count(TAU * rad * (y1 - y0));
    for (let i = 0; i < k; i++) {
      const th = r() * TAU;
      const y = y0 + r() * (y1 - y0);
      if (windows && y > windows.a && y < windows.b) {
        const cell = ((th / TAU) * windows.n) % 1;
        if (Math.abs(cell - 0.5) < windows.w / 2) {
          if (windows.glass && r() < 0.6) add(Math.sin(th) * (rad - 0.8 * u), y, Math.cos(th) * (rad - 0.8 * u), 1);
          continue;
        }
      }
      add(Math.sin(th) * rad, y, Math.cos(th) * rad);
    }
  };
  const ring = (y: number, rad: number, h: number) => drum(y, y + h, rad);
  const disc = (y: number, r0: number, r1: number, frac = 1) => {
    const k = count(Math.PI * (r1 * r1 - r0 * r0)) * frac;
    for (let i = 0; i < k; i++) {
      const rr = Math.sqrt(r0 * r0 + r() * (r1 * r1 - r0 * r0));
      const th = r() * TAU;
      add(Math.sin(th) * rr, y, Math.cos(th) * rr);
    }
  };

  radial = 1;
  // Colonnade: columns around the front of the drum, a recessed inner wall.
  const colH = 30 * u;
  for (let c = 0; c < 8; c++) {
    const th = -1.35 + (c / 7) * 2.7;
    const px = Math.sin(th) * (R - 1.5 * u), pz = Math.cos(th) * (R - 1.5 * u);
    const cr = 1.7 * u;
    const k = count(TAU * cr * colH) * 1.4;
    for (let i = 0; i < k; i++) {
      const a = r() * TAU;
      const y = g + r() * colH;
      const bulge = y < g + 3 * u || y > g + colH - 2.5 * u ? 1.35 : 1;
      add(px + Math.sin(a) * cr * bulge, y, pz + Math.cos(a) * cr * bulge);
    }
  }
  // Inner wall in shadow: sparse, with a tall doorway.
  {
    const rad = R * 0.58;
    const k = count(TAU * rad * colH) * 0.35;
    for (let i = 0; i < k; i++) {
      const th = r() * TAU;
      const y = g + r() * colH;
      if (Math.abs(th - TAU) < 0.35 || th < 0.35) {
        if (y < g + colH * 0.7) {
          if (r() < 0.3) add(Math.sin(th) * rad, y, Math.cos(th) * rad, 1);
          continue;
        }
      }
      add(Math.sin(th) * rad, y, Math.cos(th) * rad);
    }
  }
  // Lintel band (where the building's name sits) and the brick drum above.
  ring(g + colH, R + 0.6 * u, 4 * u);
  disc(g + colH, R * 0.58, R + 0.6 * u, 0.5);
  drum(g + colH + 4 * u, g + 62 * u, R, { a: g + 39 * u, b: g + 47 * u, n: 16, w: 0.42, glass: true });
  // Clerestory: a band of tall panes with thin mullions.
  {
    const y0 = g + 51 * u, y1 = g + 59 * u;
    const k = count(TAU * R * (y1 - y0));
    for (let i = 0; i < k; i++) {
      const th = r() * TAU;
      const y = y0 + r() * (y1 - y0);
      const cell = ((th / TAU) * 28) % 1;
      if (cell > 0.16) {
        if (r() < 0.5) add(Math.sin(th) * (R - 0.6 * u), y, Math.cos(th) * (R - 0.6 * u), 1);
      } else add(Math.sin(th) * R, y, Math.cos(th) * R);
    }
  }
  // Cornice, roof ring and railing.
  ring(g + 62 * u, R + 1.6 * u, 2.4 * u);
  disc(g + 64.4 * u, R * 0.9, R + 1.6 * u, 0.6);
  ring(g + 68 * u, R + 1 * u, 0.5 * u);
  for (let i = 0; i < 48; i++) {
    const th = (i / 48) * TAU;
    for (let j = 0; j < 4; j++) add(Math.sin(th) * (R + u), g + 64.4 * u + r() * 3.6 * u, Math.cos(th) * (R + u));
  }
  // Shallow dome with ribs.
  {
    const base = g + 64.4 * u, dr = R * 0.9, dh = 15 * u;
    const k = count(TAU * dr * dr * 0.75);
    for (let i = 0; i < k; i++) {
      const th = r() * TAU;
      const v = Math.sqrt(r());
      const rib = ((th / TAU) * 16) % 1 < 0.08;
      if (!rib && r() < 0.35) continue;
      const rr = dr * v;
      add(Math.sin(th) * rr, base + dh * Math.sqrt(Math.max(0, 1 - v * v)), Math.cos(th) * rr);
    }
    for (let i = 0; i < 40; i++) {
      const th = r() * TAU;
      add(Math.sin(th) * 2 * u * r(), base + dh + u * 0.6, Math.cos(th) * 2 * u * r());
    }
  }
  radial = 0;
  // Wings: flat-roofed blocks either side, set back, with a window band.
  for (const side of [-1, 1]) {
    const x0 = side * R * 0.55, x1 = side * (R + 40 * u);
    const z0 = -R * 1.1, z1 = -R * 0.05;
    const h = 42 * u;
    const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
    const front = count((hi - lo) * h) * 0.7;
    for (let i = 0; i < front; i++) {
      const x = lo + r() * (hi - lo);
      const y = g + r() * h;
      if (Math.abs(x) < R * 0.98 && Math.hypot(x, z1) < R) continue;
      const band = (y > g + 26 * u && y < g + 32 * u) || (y > g + 12 * u && y < g + 18 * u);
      if (band && ((x / u) % 7 + 7) % 7 > 1.2) {
        if (r() < 0.4) add(x, y, z1 - 0.6 * u, 1);
        continue;
      }
      add(x, y, z1);
    }
    // Roof slab with an overhang, and the outer end wall.
    const roof = count((hi - lo) * (z1 - z0)) * 0.6;
    for (let i = 0; i < roof; i++) add(lo + r() * (hi - lo) + side * u, g + h + r() * 2 * u, z0 + r() * (z1 - z0 + 3 * u));
    const end = count((z1 - z0) * h) * 0.7;
    for (let i = 0; i < end; i++) add(x1, g + r() * h, z0 + r() * (z1 - z0));
  }
  // Steps and a little of the plaza.
  for (let s = 0; s < 4; s++) {
    const y = g - s * 1.3 * u, zf = R + 4 * u + s * 3 * u, w = R + 16 * u + s * 4 * u;
    const k = count(2 * w * 3 * u) * 0.8;
    for (let i = 0; i < k; i++) add(-w + r() * 2 * w, y, zf - r() * 3 * u);
  }

  return pts;
}
