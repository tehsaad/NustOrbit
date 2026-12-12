"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import * as THREE from "three";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { buildShapes, IS_BUILDING, rng, SHAPES } from "./shapes";

/**
 * The landing page's scroll story. A dune of sand at the bottom of the night
 * sky is lifted by the wind into NUST, then re-forms into one shape per
 * feature, and finally into "Orbit".
 *
 * Every grain is a GPU point. The CPU only builds the target shapes (on load
 * and resize) and sets a few uniforms per frame; the vertex shader blends the
 * current pair of shapes with a per-grain delay, swirl and lift. Lenis smooths
 * the scroll, GSAP ScrollTrigger maps it to the story and scrubs the captions.
 *
 * Phones get ~16k grains, desktops up to 60k. Reduced motion or no WebGL:
 * a still frame of the word and the captions as a plain list.
 */

const STEPS = SHAPES.length - 1; // transitions: dune→nust→…→word
const MORPH = 0.68; // share of each step spent moving; the rest holds the shape

type Panel = { key: string; rail: string; title: string; body: string; note?: string; cta?: boolean };
const PANELS: Panel[] = [
  { key: "building", rail: "Campus", title: "Every grain, gathered.", body: "Qalam, the LMS and your own plans, together in one place. Built by NUST students, for the semester you're living now." },
  { key: "orbit", rail: "Your day", title: "Your day, in orbit", body: "Today's classes, labs and deadlines on one screen, each course keeping its own colour everywhere you see it." },
  { key: "bars", rail: "Marks", title: "Marks, weighed the way Qalam weighs them", body: "Every quiz, assignment and exam next to the class average, and what you need on the rest to reach your target." },
  { key: "bell", rail: "Alerts", title: "Two days' warning", body: "A reminder on your phone two days before each quiz and exam, with a countdown to the day itself." },
  { key: "focus", rail: "Focus", title: "Lock in", body: "A focus timer that keeps your study streak going, with a short quote to start each session." },
  { key: "chat", rail: "Claude", title: "Ask Claude about your semester", body: "Connect Orbit to Claude and ask what's due this week, how your marks compare with the class, or how many classes you can still miss." },
  { key: "lit", rail: "Start", title: "Your semester, in one orbit.", body: "Sign in with the NUST email and password you use for Qalam.", cta: true },
];

const VERT = /* glsl */ `
uniform float uMix;
uniform float uTime;
uniform float uSize;
uniform float uPR;
uniform float uDist;
uniform float uWind;
uniform vec3 uMouse;
uniform vec3 uHighlight;
uniform float uRotFrom;
uniform float uRotTo;
uniform float uBuildFrom;
uniform float uBuildTo;
uniform float uYMin;
uniform float uYRange;
uniform float uTilt;
uniform float uPivotY;
attribute vec4 aFrom;
attribute vec4 aTo;
attribute vec4 aRand;
attribute vec3 aColor;
varying vec3 vColor;
varying float vGlint;
varying float vAir;
varying float vBack;

float easeInOut(float t) { return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0; }
// Turn about the vertical axis, then tip the top towards the camera a little
// so the round roof reads as an ellipse.
vec3 spin(vec3 p, float a, float tilt) {
  float c = cos(a), s = sin(a);
  vec3 q = vec3(p.x * c + p.z * s, p.y - uPivotY, -p.x * s + p.z * c);
  float ct = cos(tilt), st = sin(tilt);
  return vec3(q.x, q.y * ct - q.z * st + uPivotY, q.y * st + q.z * ct);
}

void main() {
  // The building rises floor by floor: its grains leave in order of height.
  float floorDelay = clamp((aTo.y - uYMin) / uYRange, 0.0, 1.0) * 0.5 + aRand.w * 0.07;
  float delay = mix(aRand.x, floorDelay, uBuildTo);
  float t = clamp((uMix - delay) / 0.42, 0.0, 1.0);
  float e = easeInOut(t);
  float air = sin(3.14159265 * t);
  float ph = aRand.y;
  vec3 from = spin(aFrom.xyz, uRotFrom, uTilt * uBuildFrom);
  vec3 to = spin(aTo.xyz, uRotTo, uTilt * uBuildTo);
  // w = highlight + 2 × "round surface"; the far side of round surfaces fades.
  float radialFrom = step(1.5, aFrom.w), radialTo = step(1.5, aTo.w);
  float hiFrom = aFrom.w - 2.0 * radialFrom, hiTo = aTo.w - 2.0 * radialTo;
  vec3 p = mix(from, to, e);
  float building = mix(uBuildFrom, uBuildTo, e);
  // Facing: the unrotated radial direction, turned by the same angle.
  float aRot = mix(uRotFrom, uRotTo, e);
  vec3 base = mix(aFrom.xyz * uBuildFrom, aTo.xyz * uBuildTo, e);
  float facing = cos(aRot) * base.z - sin(aRot) * base.x;
  float radial = mix(radialFrom, radialTo, e);
  float back = radial * (1.0 - smoothstep(-0.15, 0.25, facing / (length(base.xz) + 0.001)));
  // Wind: drift downwind, lift, and a slow curl while airborne.
  p.x += air * (uWind * (0.35 + aRand.w * 0.65) + 46.0 * cos(ph + t * 6.0));
  p.y += air * (aRand.z * 0.55 + 34.0 * sin(ph * 1.3 + t * 5.0));
  p.z += air * 220.0 * sin(ph * 2.0 + t * 3.0);
  // Settled sand still breathes a little.
  p.x += sin(uTime * 0.7 + ph * 5.0) * 0.7;
  p.y += cos(uTime * 0.9 + ph * 3.0) * 0.7;
  // The cursor parts the sand.
  vec2 d = p.xy - uMouse.xy;
  float dist = length(d) + 0.0001;
  float f = (1.0 - smoothstep(0.0, uMouse.z, dist)) * step(1.0, uMouse.z);
  p.xy += (d / dist) * f * 46.0;
  p.z += f * 90.0;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float hi = mix(hiFrom, hiTo, e);
  // Evening light from the front left on the building; far side in shadow.
  vec2 nrm = normalize(p.xz + vec2(0.0001));
  float lambert = max(0.0, dot(nrm, normalize(vec2(-0.75, 0.66))));
  float shade = mix(1.0, 0.38 + 0.85 * lambert + 0.1 * clamp(p.z / 200.0, -1.0, 1.0), building * (1.0 - hi));
  // Lit windows flicker very slightly, like lamps behind glass.
  float flicker = 0.9 + 0.1 * sin(uTime * 3.0 + ph * 20.0);
  vec3 col = mix(aColor * shade, uHighlight * mix(1.0, flicker * 1.15, building), hi * 0.92);
  float glint = pow(max(0.0, sin(uTime * (0.8 + aRand.w * 2.2) + ph * 11.0)), 40.0) * (1.0 - building * 0.6);
  vGlint = glint;
  vAir = air;
  // Far side of the tower and the set-back wings sit in shadow.
  float depthShade = mix(1.0, 0.55 + 0.45 * smoothstep(-260.0, 120.0, to.z), building);
  vBack = back * building;
  vColor = col * (0.82 + 0.38 * air) * depthShade * (1.0 - 0.75 * vBack);
  gl_PointSize = uSize * (0.65 + aRand.w * 0.8) * (1.0 + glint * 0.9 + hi * 0.25) * uPR * (uDist / -mv.z);
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vGlint;
varying float vAir;
varying float vBack;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard;
  // Lit from the upper left, like the last of the sun on a dune.
  float light = 0.75 + 0.5 * clamp(dot(normalize(vec2(-0.6, 0.8)), -c * 2.0) , -0.4, 1.0);
  float a = smoothstep(0.5, 0.18, r);
  vec3 col = vColor * light + vGlint * vec3(1.0, 0.94, 0.8) * 0.9;
  gl_FragColor = vec4(col, a * (0.92 - vAir * 0.15) * (1.0 - 0.7 * vBack));
}
`;

const STAR_VERT = /* glsl */ `
uniform float uTime;
uniform float uPR;
attribute float aSeed;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vA = 0.25 + 0.55 * pow(0.5 + 0.5 * sin(uTime * (0.4 + aSeed) + aSeed * 40.0), 3.0);
  gl_PointSize = (1.0 + aSeed * 1.6) * uPR;
}
`;
const STAR_FRAG = /* glsl */ `
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  gl_FragColor = vec4(0.86, 0.9, 1.0, vA * smoothstep(0.5, 0.0, r));
}
`;

// Loose sand blowing across the sky the whole time, thicker near the ground.
const DUST_VERT = /* glsl */ `
uniform float uTime;
uniform float uPR;
uniform vec2 uView;
attribute vec4 aSeed;
varying float vA;
void main() {
  float span = uView.x * 1.4;
  float x = mod(aSeed.x * span + uTime * (30.0 + aSeed.z * 110.0), span) - span * 0.5;
  float y = -uView.y * 0.5 + aSeed.y * aSeed.y * uView.y * 0.85 + sin(uTime * 0.7 + aSeed.x * 40.0) * 14.0;
  vec4 mv = modelViewMatrix * vec4(x, y, (aSeed.w - 0.5) * 400.0, 1.0);
  gl_Position = projectionMatrix * mv;
  vA = 0.12 + 0.35 * aSeed.w;
  gl_PointSize = (0.8 + aSeed.w * 1.8) * uPR;
}
`;
const DUST_FRAG = /* glsl */ `
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  gl_FragColor = vec4(0.95, 0.82, 0.6, vA * smoothstep(0.5, 0.0, r));
}
`;

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function SandStage() {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const still = reduce || !webglAvailable();
    if (still) section.setAttribute("data-static", "");

    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-display").trim() || "system-ui, sans-serif";
    let disposed = false;
    const cleanups: (() => void)[] = [];

    const start = () => {
      if (disposed) return;
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(35, 1, 10, 6000);
      const geometry = new THREE.BufferGeometry();
      const material = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMix: { value: 0 },
          uTime: { value: 0 },
          uSize: { value: 2.4 },
          uPR: { value: 1 },
          uDist: { value: 1000 },
          uWind: { value: 200 },
          uMouse: { value: new THREE.Vector3(0, 0, 0) },
          uHighlight: { value: new THREE.Color("#ffb627") },
          uRotFrom: { value: 0 },
          uRotTo: { value: 0 },
          uBuildFrom: { value: 0 },
          uBuildTo: { value: 0 },
          uYMin: { value: 0 },
          uYRange: { value: 1 },
          uTilt: { value: 0.22 },
          uPivotY: { value: 0 },
        },
      });
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      scene.add(points);

      // A thin field of stars behind the sand.
      const starGeo = new THREE.BufferGeometry();
      const starMat = new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, uPR: { value: 1 } },
      });
      const stars = new THREE.Points(starGeo, starMat);
      stars.frustumCulled = false;
      scene.add(stars);

      const dustGeo = new THREE.BufferGeometry();
      const dustMat = new THREE.ShaderMaterial({
        vertexShader: DUST_VERT,
        fragmentShader: DUST_FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, uPR: { value: 1 }, uView: { value: new THREE.Vector2(1, 1) } },
      });
      const dust = new THREE.Points(dustGeo, dustMat);
      dust.frustumCulled = false;
      scene.add(dust);

      let targets: THREE.BufferAttribute[] = [];
      let w = 0, h = 0;
      let step = -1;
      // Progress in steps, 0…STEPS. A still frame shows the lit building.
      let target = still ? STEPS : 0;
      let p = target;
      const mouse = { x: 0, y: 0, nx: 0, ny: 0, on: false, r: 0 };

      const setStep = (s: number) => {
        if (s === step) return;
        step = s;
        geometry.setAttribute("aFrom", targets[s]);
        geometry.setAttribute("aTo", targets[s + 1]);
      };

      const layout = () => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        if (targets.length && Math.abs(rect.width - w) < 1 && Math.abs(rect.height - h) < 120) return;
        w = rect.width;
        h = rect.height;
        const pr = Math.min(window.devicePixelRatio || 1, w < 700 ? 2 : 1.75);
        renderer.setPixelRatio(pr);
        renderer.setSize(w, h, false);
        const dist = h / 2 / Math.tan((camera.fov * Math.PI) / 360);
        camera.aspect = w / h;
        camera.position.set(0, 0, dist);
        camera.lookAt(0, 0, 0);
        camera.updateProjectionMatrix();
        const wide = w >= 900;
        const n = wide ? Math.min(60000, Math.round((w * h) / 22)) : Math.min(16000, Math.round((w * h) / 18));
        const built = buildShapes({ w, h, wide, family }, n);
        targets = built.targets.map((a) => new THREE.BufferAttribute(a, 4));
        geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        geometry.setAttribute("aColor", new THREE.BufferAttribute(built.color, 3));
        geometry.setAttribute("aRand", new THREE.BufferAttribute(built.rand, 4));
        step = -1;
        setStep(Math.min(STEPS - 1, Math.floor(p)));
        const u = material.uniforms;
        u.uPR.value = pr;
        u.uDist.value = dist;
        u.uSize.value = wide ? 2.3 : 2.1;
        u.uWind.value = w * 0.14;
        u.uYMin.value = built.pivot.cy - 46 * built.pivot.u;
        u.uYRange.value = 86 * built.pivot.u;
        u.uPivotY.value = built.pivot.cy;
        starMat.uniforms.uPR.value = pr;
        const r = rng(7);
        const sn = wide ? 700 : 260;
        const sp = new Float32Array(sn * 3);
        const ss = new Float32Array(sn);
        for (let i = 0; i < sn; i++) {
          sp.set([(r() - 0.5) * w * 2.2, (r() * 0.9 - 0.1) * h * 1.6, -dist * 0.9], i * 3);
          ss[i] = r();
        }
        starGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
        starGeo.setAttribute("aSeed", new THREE.BufferAttribute(ss, 1));
        const dn = wide ? 900 : 300;
        const ds = new Float32Array(dn * 4);
        for (let i = 0; i < dn * 4; i++) ds[i] = r();
        dustGeo.setAttribute("aSeed", new THREE.BufferAttribute(ds, 4));
        dustGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(dn * 3), 3));
        dustMat.uniforms.uPR.value = pr;
        (dustMat.uniforms.uView.value as THREE.Vector2).set(w, h);
      };

      layout();

      const clock = new THREE.Clock();
      let raf = 0;
      let visible = true;
      let lastActive = performance.now();
      let frame = 0;

      const render = () => {
        const s = Math.min(STEPS - 1, Math.floor(p));
        setStep(s);
        const u = material.uniforms;
        u.uMix.value = Math.min(1, (p - s) / MORPH);
        const t = clock.getElapsedTime();
        // The building turns as you scroll past it, and sways a little at rest.
        const angle = (k: number) => {
          if (!IS_BUILDING[k]) return 0;
          const hold = Math.max(-1, Math.min(1.2, p - (k - 1) - MORPH));
          return (k === 1 ? -0.5 : -0.15) + hold * (k === 1 ? 0.85 : 0.45) + Math.sin(t * 0.25) * 0.1;
        };
        u.uRotFrom.value = angle(s);
        u.uRotTo.value = angle(s + 1);
        u.uBuildFrom.value = IS_BUILDING[s] ? 1 : 0;
        u.uBuildTo.value = IS_BUILDING[s + 1] ? 1 : 0;
        dustMat.uniforms.uTime.value = t;
        u.uTime.value = t;
        starMat.uniforms.uTime.value = t;
        // Pointer: a little parallax and a soft parting of the sand.
        mouse.nx += ((mouse.on ? mouse.x : 0) - mouse.nx) * 0.06;
        mouse.ny += ((mouse.on ? mouse.y : 0) - mouse.ny) * 0.06;
        mouse.r += ((mouse.on ? 90 : 0) - mouse.r) * 0.12;
        const dist = material.uniforms.uDist.value as number;
        camera.position.x = (mouse.nx / w) * 60;
        camera.position.y = (mouse.ny / h) * 40;
        camera.position.z = dist;
        camera.lookAt(0, 0, 0);
        (material.uniforms.uMouse.value as THREE.Vector3).set(mouse.nx, mouse.ny, mouse.r);
        renderer.render(scene, camera);
      };

      const loop = () => {
        raf = 0;
        if (disposed || !visible) return;
        p += (target - p) * 0.12;
        if (Math.abs(target - p) < 0.0004) p = target;
        else lastActive = performance.now();
        // Idle phones: half rate once nothing has moved for two seconds.
        const idle = w < 700 && performance.now() - lastActive > 2000;
        if (!idle || frame++ % 2 === 0) render();
        raf = requestAnimationFrame(loop);
      };

      if (still) render();
      else raf = requestAnimationFrame(loop);
      canvas.setAttribute("data-ready", "true");

      const ro = new ResizeObserver(() => {
        layout();
        render();
      });
      ro.observe(canvas);

      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible && !still && !raf) raf = requestAnimationFrame(loop);
      });
      io.observe(section);

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerType === "touch") return;
        const rect = canvas.getBoundingClientRect();
        mouse.x = ev.clientX - rect.left - rect.width / 2;
        mouse.y = rect.height / 2 - (ev.clientY - rect.top);
        mouse.on = true;
      };
      const onLeave = () => (mouse.on = false);
      if (!still) {
        section.addEventListener("pointermove", onMove);
        section.addEventListener("pointerleave", onLeave);
      }

      // Scroll → story. Lenis smooths wheel scrolling; touch stays native.
      let lenis: Lenis | null = null;
      let trigger: ScrollTrigger | null = null;
      let tl: gsap.core.Timeline | null = null;
      if (!still) {
        gsap.registerPlugin(ScrollTrigger);
        lenis = new Lenis({ anchors: true, lerp: 0.09 });
        lenis.on("scroll", ScrollTrigger.update);
        const tick = (time: number) => lenis?.raf(time * 1000);
        gsap.ticker.add(tick);
        gsap.ticker.lagSmoothing(0);
        cleanups.push(() => gsap.ticker.remove(tick));

        const panels = Array.from(section.querySelectorAll<HTMLElement>("[data-panel]"));
        const railItems = Array.from(section.querySelectorAll<HTMLElement>("[data-rail]"));
        const intro = section.querySelector<HTMLElement>("[data-intro]");
        tl = gsap.timeline({ paused: true, defaults: { ease: "power2.out" } });
        if (intro) tl.to(intro, { autoAlpha: 0, y: -50, duration: 0.25, ease: "power1.in" }, 0.02);
        panels.forEach((panel, i) => {
          const s = i + 1; // shape index this caption belongs to
          const tin = s - 1 + MORPH * 0.82;
          const tout = s + MORPH * 0.32;
          const words = panel.querySelectorAll("[data-word]");
          const rest = panel.querySelectorAll("[data-rest]");
          tl!.fromTo(panel, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.08 }, tin);
          tl!.fromTo(words, { yPercent: 115, rotate: 4 }, { yPercent: 0, rotate: 0, duration: 0.22, stagger: 0.018 }, tin);
          tl!.fromTo(rest, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.2, stagger: 0.05 }, tin + 0.08);
          if (s < STEPS) tl!.to(panel, { autoAlpha: 0, y: -40, duration: 0.14, ease: "power1.in" }, tout - 0.14);
        });
        tl.set({}, {}, STEPS);

        trigger = ScrollTrigger.create({
          trigger: section,
          start: "top top",
          end: "bottom bottom",
          onUpdate: (self) => {
            target = self.progress * STEPS;
            tl!.progress(self.progress);
            // Which caption is up, for the rail and for clicks.
            const active = Math.round(target - MORPH * 0.5);
            railItems.forEach((el, i) => el.toggleAttribute("data-on", i + 1 === active));
            panels.forEach((el, i) => el.toggleAttribute("data-on", i + 1 === active));
            section.style.setProperty("--p", self.progress.toFixed(4));
            if (!raf && visible) raf = requestAnimationFrame(loop);
          },
        });
      }

      cleanups.push(() => {
        cancelAnimationFrame(raf);
        trigger?.kill();
        tl?.kill();
        lenis?.destroy();
        ro.disconnect();
        io.disconnect();
        section.removeEventListener("pointermove", onMove);
        section.removeEventListener("pointerleave", onLeave);
        geometry.dispose();
        material.dispose();
        starGeo.dispose();
        starMat.dispose();
        dustGeo.dispose();
        dustMat.dispose();
        renderer.dispose();
      });
    };

    if (webglAvailable()) {
      document.fonts.load(`800 100px ${family}`).catch(() => undefined).then(start);
    }
    return () => {
      disposed = true;
      cleanups.forEach((f) => f());
    };
  }, []);

  return (
    <section ref={sectionRef} id="story" className="sand-story relative" aria-label="What Orbit does">
      <div className="sand-viewport sticky top-0 h-svh overflow-hidden">
        <canvas ref={canvasRef} aria-hidden="true" className="sand-canvas absolute inset-0 size-full" />
        <div className="sand-scrim pointer-events-none absolute inset-0" aria-hidden="true" />
        <div data-intro className="sand-intro relative z-10 max-w-xl px-5 pt-[16svh] sm:px-10 sm:pt-[20svh]">
          <h1 className="font-display text-[clamp(2.5rem,6.6vw,5.4rem)] leading-[0.94] font-bold tracking-[-0.02em] [font-stretch:85%]">
            Orbit, for students of NUST.
          </h1>
          <p className="mt-5 max-w-md text-[1.0625rem] leading-relaxed text-[var(--l-haze)]">
            A semester arrives as a thousand small grains: a quiz posted on the LMS, a mark on Qalam, a lab moved to Thursday.
          </p>
          <p className="sand-cue mt-10 text-sm text-[var(--l-haze)]">Scroll, and watch them gather</p>
        </div>
      </div>

      <div className="sand-panels">
        {PANELS.map((panel) => (
          <div key={panel.key} data-panel={panel.key} className={`sand-panel sand-panel-${panel.key}`}>
            <h2 className="font-display text-[clamp(1.9rem,4.2vw,3.6rem)] leading-[1] font-bold tracking-[-0.015em] [font-stretch:85%]">
              {panel.title.split(" ").map((word, i) => (
                <span key={i}>
                  <span className="sand-word-mask">
                    <span data-word className="sand-word">
                      {word}
                    </span>
                  </span>{" "}
                </span>
              ))}
            </h2>
            <p data-rest className="mt-4 max-w-md text-[1.0625rem] leading-relaxed text-[var(--l-haze)]">
              {panel.body}
            </p>
            {panel.cta ? (
              <div data-rest className="mt-7 flex flex-wrap gap-3">
                <Link href="/sign-in" className="landing-cta rounded-full px-6 py-3 font-semibold">
                  Sign in with your NUST email
                </Link>
                <a href="#sources" className="landing-link rounded-full px-6 py-3 font-medium">
                  See where it all comes from
                </a>
              </div>
            ) : null}
          </div>
        ))}
        <ol className="sand-rail" aria-hidden="true">
          {PANELS.map((panel) => (
            <li key={panel.key} data-rail={panel.key}>
              <span className="sand-rail-dot" />
              <span className="sand-rail-label">{panel.rail}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
