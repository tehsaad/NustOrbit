"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { officeCloud, rng } from "./shapes";

/**
 * The landing hero's only 3D piece: the NUST Main Office as single ink dots on
 * cream paper (the landing is always cream, whatever the app theme). The dots fly in and settle floor by floor, then the windows light
 * up tomato. The building turns gently with the pointer, and dots near the
 * pointer step aside. Under reduced motion (or without WebGL) it is drawn once,
 * finished, and stays still.
 */
const VERT = /* glsl */ `
uniform float uMix;
uniform float uTime;
uniform float uRot;
uniform float uTilt;
uniform float uSize;
uniform float uPR;
uniform float uDist;
uniform float uLit;
uniform float uYMin;
uniform float uYRange;
uniform vec3 uMouse;
uniform vec3 uInk;
uniform vec3 uGlow;
attribute vec4 aTo;
attribute vec3 aFrom;
attribute vec4 aRand;
varying vec3 vColor;
varying float vAlpha;

float easeOut(float t) { return 1.0 - pow(1.0 - t, 3.0); }

void main() {
  float floorDelay = clamp((aTo.y - uYMin) / uYRange, 0.0, 1.0) * 0.55 + aRand.x * 0.12;
  float t = clamp((uMix - floorDelay) / 0.4, 0.0, 1.0);
  float e = easeOut(t);
  float radial = step(1.5, aTo.w);
  float glass = aTo.w - 2.0 * radial;

  float c = cos(uRot), s = sin(uRot);
  vec3 q = vec3(aTo.x * c + aTo.z * s, aTo.y, -aTo.x * s + aTo.z * c);
  float ct = cos(uTilt), st = sin(uTilt);
  vec3 to = vec3(q.x, q.y * ct - q.z * st, q.y * st + q.z * ct);
  vec3 p = mix(aFrom, to, e);
  // Settled dots breathe a little.
  p.x += sin(uTime * 0.8 + aRand.y * 6.0) * 0.6;
  p.y += cos(uTime * 0.7 + aRand.z * 6.0) * 0.6;
  // The pointer parts the dots.
  vec2 d = p.xy - uMouse.xy;
  float dist = length(d) + 0.0001;
  float f = (1.0 - smoothstep(0.0, uMouse.z, dist)) * step(1.0, uMouse.z);
  p.xy += (d / dist) * f * 34.0;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  // Round surfaces fade on the side facing away, so the drum reads as solid.
  float facing = -sin(uRot) * aTo.x + cos(uRot) * aTo.z;
  float back = radial * (1.0 - smoothstep(-0.15, 0.25, facing / (length(aTo.xz) + 0.001)));
  float lit = glass * uLit;
  float flicker = 0.88 + 0.12 * sin(uTime * 3.0 + aRand.y * 20.0);
  vColor = mix(uInk, uGlow * flicker, lit);
  vAlpha = (0.25 + 0.75 * e) * (1.0 - 0.72 * back) * mix(0.75 + 0.25 * aRand.w, 1.0, lit);
  gl_PointSize = uSize * (0.7 + aRand.w * 0.6) * (1.0 + lit * 0.5) * uPR * (uDist / -mv.z);
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.32, r));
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

export function BuildingHero({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !webglAvailable()) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 10, 6000);
    const geometry = new THREE.BufferGeometry();
    const uniforms = {
      uMix: { value: still ? 2 : 0 },
      uTime: { value: 0 },
      uRot: { value: -0.35 },
      uTilt: { value: 0.2 },
      uSize: { value: 2.4 },
      uPR: { value: 1 },
      uDist: { value: 1000 },
      uLit: { value: still ? 1 : 0 },
      uYMin: { value: 0 },
      uYRange: { value: 1 },
      uMouse: { value: new THREE.Vector3(0, 0, 0) },
      uInk: { value: new THREE.Color("#1d2420") },
      uGlow: { value: new THREE.Color("#d94a32") },
    };
    const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);

    let w = 0;
    let h = 0;
    const mouse = { x: 0, y: 0, nx: 0, on: false };
    let rot = -0.35;

    const layout = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || (Math.abs(rect.width - w) < 1 && Math.abs(rect.height - h) < 1)) return;
      w = rect.width;
      h = rect.height;
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      const dist = h / 2 / Math.tan((camera.fov * Math.PI) / 360);
      camera.aspect = w / h;
      camera.position.set(0, 0, dist);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      // Size the building to the canvas: the office model spans about 200u wide and 90u tall.
      const scale = Math.min(w / 165, h / 100);
      const fakeLayout = { w: scale / 0.005, h: scale / 0.0058, wide: true, family: "serif" };
      const n = Math.min(42000, Math.round((w * h) / 9));
      const cloud = officeCloud(fakeLayout, n);
      const r = rng(11);
      const from = new Float32Array(cloud.count * 3);
      const rand = new Float32Array(cloud.count * 4);
      for (let i = 0; i < cloud.count; i++) {
        // Start scattered in a wide, flat cloud around the building.
        const a = r() * Math.PI * 2;
        const rad = (0.6 + r() * 0.9) * Math.max(w, h) * 0.6;
        from.set([Math.cos(a) * rad, (r() - 0.5) * h * 1.4, Math.sin(a) * rad * 0.5], i * 3);
        rand.set([r(), r(), r(), r()], i * 4);
      }
      geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(cloud.count * 3), 3));
      geometry.setAttribute("aTo", new THREE.BufferAttribute(cloud.points, 4));
      geometry.setAttribute("aFrom", new THREE.BufferAttribute(from, 3));
      geometry.setAttribute("aRand", new THREE.BufferAttribute(rand, 4));
      uniforms.uPR.value = pr;
      uniforms.uDist.value = dist;
      uniforms.uSize.value = w < 600 ? 2.1 : 2.4;
      uniforms.uYMin.value = -46 * cloud.u;
      uniforms.uYRange.value = 86 * cloud.u;
    };

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left - rect.width / 2;
      mouse.y = rect.height / 2 - (e.clientY - rect.top);
      mouse.nx = (e.clientX - rect.left) / rect.width - 0.5;
      mouse.on = Math.abs(mouse.x) < rect.width / 2 && Math.abs(mouse.y) < rect.height / 2;
    };
    const onLeave = () => (mouse.on = false);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);

    const ro = new ResizeObserver(() => {
      layout();
      if (still) renderer.render(scene, camera);
    });
    ro.observe(canvas);
    layout();

    let raf = 0;
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(canvas);
    const t0 = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const t = (now - t0) / 1000;
      uniforms.uTime.value = t;
      uniforms.uMix.value = Math.min(2, t / 2.6);
      uniforms.uLit.value = Math.min(1, Math.max(0, (t - 2.4) / 0.8));
      // Sway slowly; lean towards the pointer.
      const want = -0.35 + Math.sin(t * 0.25) * 0.22 + (mouse.on ? mouse.nx * 0.9 : 0);
      rot += (want - rot) * 0.04;
      uniforms.uRot.value = rot;
      const m = uniforms.uMouse.value;
      m.x += (mouse.x - m.x) * 0.2;
      m.y += (mouse.y - m.y) * 0.2;
      m.z += ((mouse.on ? Math.min(w, h) * 0.12 : 0) - m.z) * 0.12;
      renderer.render(scene, camera);
    };
    if (still) renderer.render(scene, camera);
    else raf = requestAnimationFrame(frame);
    canvas.setAttribute("data-ready", "");

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
