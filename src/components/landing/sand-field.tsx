"use client";

import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

/**
 * The landing page's one big moment: a dune of sand at the bottom of the night
 * sky that the wind lifts, grain by grain, into the word NUST as you scroll.
 *
 * Canvas 2D, typed arrays, one fillRect per grain. Scroll progress comes from
 * GSAP ScrollTrigger (scrubbed, so it eases instead of snapping). The loop
 * sleeps when the hero is off screen or nothing is moving, the grain count
 * drops on small screens, and reduced motion shows the finished word.
 */

const COLORS = ["#f6dcaa", "#e8c48a", "#cfa266", "#a87a45", "#ffb627", "#8db4ff"];

type Field = {
  n: number;
  sx: Float32Array; sy: Float32Array;
  tx: Float32Array; ty: Float32Array;
  ox: Float32Array; oy: Float32Array;
  delay: Float32Array; lift: Float32Array; drift: Float32Array; phase: Float32Array;
  size: number;
  word: { font: string; x: number; y: number };
  // Grains are sorted by colour so each colour is one fillStyle change.
  bucketEnd: number[];
};

function rand(seed: number) {
  // Small deterministic PRNG so every load draws the same dune.
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleWord(w: number, h: number, count: number, family: string, r: () => number) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const word = "NUST";
  let size = Math.min(h * 0.4, w * 0.36);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const setFont = () => (ctx.font = `800 ${size}px ${family}`);
  setFont();
  const maxW = w * (w < 640 ? 0.9 : 0.78);
  const measured = ctx.measureText(word).width;
  if (measured > maxW) {
    size *= maxW / measured;
    setFont();
  }
  const m = ctx.measureText(word);
  const ascent = m.actualBoundingBoxAscent;
  const baseline = h * 0.47 + ascent / 2;
  ctx.fillStyle = "#fff";
  ctx.fillText(word, w / 2, baseline);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  const step = w < 640 ? 2 : 3;
  const pts: number[] = [];
  for (let y = 0; y < c.height; y += step) {
    for (let x = 0; x < c.width; x += step) {
      if (data[(y * c.width + x) * 4 + 3] > 140) pts.push(x, y);
    }
  }
  const out = new Float32Array(count * 2);
  const total = pts.length / 2;
  for (let i = 0; i < count; i++) {
    const k = Math.floor(r() * total) * 2;
    out[i * 2] = pts[k] + (r() - 0.5) * step;
    out[i * 2 + 1] = pts[k + 1] + (r() - 0.5) * step;
  }
  return { pts: out, font: ctx.font, x: w / 2, y: baseline };
}

function build(w: number, h: number, family: string): Field {
  const small = w < 640;
  const n = small ? 5200 : Math.min(16000, Math.round((w * h) / 80));
  const r = rand(1973);
  const sampled = sampleWord(w, h, n, family, r);
  const word = sampled.pts;

  // Dune: a few long sines for the ridge line, denser near the surface.
  const ridge = (x: number) => {
    const u = x / w;
    return h * (0.12 + 0.045 * Math.sin(u * 7.2 + 1.1) + 0.025 * Math.sin(u * 17.3 + 0.4) + 0.06 * (1 - u));
  };

  type G = { sx: number; sy: number; c: number; d: number };
  const grains: G[] = [];
  for (let i = 0; i < n; i++) {
    const x = -0.04 * w + r() * 1.08 * w;
    const depth = Math.pow(r(), 1.8);
    const y = h - ridge(x) * (1 - depth) + 2;
    const roll = r();
    const c = roll < 0.03 ? 4 : roll < 0.045 ? 5 : depth < 0.06 ? 0 : depth < 0.3 ? 1 : depth < 0.65 ? 2 : 3;
    grains.push({ sx: x, sy: y, c, d: depth });
  }

  // Match dune to word left to right (with noise), so the wind sweeps across.
  const targets: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) targets.push({ x: word[i * 2], y: word[i * 2 + 1] });
  const noisy = (x: number) => x + (r() - 0.5) * w * 0.18;
  const gOrder = grains.map((g, i) => ({ i, k: noisy(g.sx) })).sort((a, b) => a.k - b.k);
  const tOrder = targets.map((t, i) => ({ i, k: noisy(t.x) })).sort((a, b) => a.k - b.k);
  const pairs = gOrder.map((g, j) => ({ g: grains[g.i], t: targets[tOrder[j].i] }));
  pairs.sort((a, b) => a.g.c - b.g.c);

  const f: Field = {
    n,
    sx: new Float32Array(n), sy: new Float32Array(n),
    tx: new Float32Array(n), ty: new Float32Array(n),
    ox: new Float32Array(n), oy: new Float32Array(n),
    delay: new Float32Array(n), lift: new Float32Array(n), drift: new Float32Array(n), phase: new Float32Array(n),
    size: small ? 1.5 : 1.8,
    word: { font: sampled.font, x: sampled.x, y: sampled.y },
    bucketEnd: [],
  };
  pairs.forEach(({ g, t }, i) => {
    f.sx[i] = g.sx; f.sy[i] = g.sy; f.tx[i] = t.x; f.ty[i] = t.y;
    // Surface grains on the left leave first; buried ones follow.
    f.delay[i] = Math.min(0.62, (g.sx / w) * 0.38 + g.d * 0.16 + r() * 0.12);
    f.lift[i] = h * (0.08 + r() * 0.28);
    f.drift[i] = w * (0.04 + r() * 0.16);
    f.phase[i] = r() * Math.PI * 2;
  });
  for (let c = 0, i = 0; c < COLORS.length; c++) {
    while (i < n && pairs[i].g.c === c) i++;
    f.bucketEnd.push(i);
  }
  return f;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function SandField({ sectionId }: { sectionId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const section = document.getElementById(sectionId);
    if (!canvas || !section) return;
    const ctx = canvas.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    gsap.registerPlugin(ScrollTrigger);

    let field: Field | null = null;
    let w = 0, h = 0, dpr = 1;
    let target = reduce.matches ? 1 : 0;
    let p = target;
    let visible = true;
    let raf = 0;
    let stirring = 0;
    const pointer = { x: -1e4, y: -1e4, active: false };
    let disposed = false;

    const family =
      getComputedStyle(document.documentElement).getPropertyValue("--font-display").trim() || "system-ui, sans-serif";

    const draw = () => {
      if (!field) return;
      const f = field;
      // Assembly happens between 6% and 80% of the hero's scroll.
      const q = Math.min(1, Math.max(0, (p - 0.06) / 0.74));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // As the last grains land, a faint packed-sand body fills in behind them.
      if (q > 0.75) {
        ctx.globalAlpha = ((q - 0.75) / 0.25) * 0.1;
        ctx.fillStyle = COLORS[1];
        ctx.font = f.word.font;
        ctx.textAlign = "center";
        ctx.fillText("NUST", f.word.x, f.word.y);
        ctx.globalAlpha = 1;
      }
      const s = f.size;
      let i = 0;
      let moving = false;
      for (let c = 0; c < COLORS.length; c++) {
        ctx.fillStyle = COLORS[c];
        const end = f.bucketEnd[c];
        for (; i < end; i++) {
          const t = Math.min(1, Math.max(0, (q - f.delay[i]) / 0.38));
          const e = easeInOut(t);
          const air = Math.sin(Math.PI * t);
          let x = f.sx[i] + (f.tx[i] - f.sx[i]) * e + air * (f.drift[i] + Math.cos(f.phase[i] + t * 5) * 18);
          let y = f.sy[i] + (f.ty[i] - f.sy[i]) * e - air * f.lift[i] + Math.sin(f.phase[i] + t * 4) * air * 14;
          if (pointer.active || stirring > 0) {
            let ox = f.ox[i], oy = f.oy[i];
            if (pointer.active) {
              const dx = x + ox - pointer.x, dy = y + oy - pointer.y;
              const d2 = dx * dx + dy * dy;
              if (d2 < 6400 && d2 > 0.01) {
                const d = Math.sqrt(d2);
                const push = (1 - d / 80) * 2.4;
                ox += (dx / d) * push;
                oy += (dy / d) * push;
              }
            }
            ox *= 0.92;
            oy *= 0.92;
            if (ox * ox + oy * oy > 0.01) moving = true;
            f.ox[i] = ox; f.oy[i] = oy;
            x += ox; y += oy;
          }
          ctx.fillRect(x, y, s, s);
        }
      }
      stirring = moving ? 30 : Math.max(0, stirring - 1);
    };

    const tick = () => {
      raf = 0;
      if (disposed) return;
      p += (target - p) * 0.18;
      if (Math.abs(target - p) < 0.0005) p = target;
      draw();
      const busy = p !== target || pointer.active || stirring > 0;
      if (busy && visible) raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!raf && visible) raf = requestAnimationFrame(tick);
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      // Phones change height as the URL bar hides; only rebuild on real changes.
      if (field && Math.abs(rect.width - w) < 1 && Math.abs(rect.height - h) < 120) return;
      w = rect.width;
      h = rect.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      field = build(w, h, family);
      draw();
    };

    let trigger: ScrollTrigger | null = null;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
    });

    const onMove = (ev: PointerEvent) => {
      if (reduce.matches || ev.pointerType === "touch") return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ev.clientX - rect.left;
      pointer.y = ev.clientY - rect.top;
      pointer.active = true;
      wake();
    };
    const onLeave = () => {
      pointer.active = false;
      wake();
    };

    let ro: ResizeObserver | null = null;
    document.fonts.load(`800 100px ${family}`).catch(() => undefined).then(() => {
      if (disposed) return;
      resize();
      canvas.dataset.ready = "true";
      ro = new ResizeObserver(() => {
        resize();
        wake();
      });
      ro.observe(canvas);
      io.observe(section);
      if (!reduce.matches) {
        trigger = ScrollTrigger.create({
          trigger: section,
          start: "top top",
          end: "bottom bottom",
          onUpdate: (self) => {
            target = self.progress;
            section.style.setProperty("--p", self.progress.toFixed(4));
            section.toggleAttribute("data-formed", self.progress > 0.84);
            wake();
          },
        });
        section.addEventListener("pointermove", onMove);
        section.addEventListener("pointerleave", onLeave);
      } else {
        section.style.setProperty("--p", "1");
        section.setAttribute("data-formed", "");
      }
    });

    const onReduce = () => window.location.reload();
    reduce.addEventListener("change", onReduce);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      trigger?.kill();
      ro?.disconnect();
      io.disconnect();
      reduce.removeEventListener("change", onReduce);
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerleave", onLeave);
    };
  }, [sectionId]);

  return <canvas ref={canvasRef} aria-hidden="true" className="sand-canvas absolute inset-0 size-full" />;
}
