"use client";

import { useEffect } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

/**
 * Small motions around the sand story, all skipped under reduced motion:
 * - sign-in buttons lean toward the cursor (fine pointers only);
 * - each source column draws its sand line, then its items follow.
 */
export function LandingMotion() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.registerPlugin(ScrollTrigger);
    const cleanups: (() => void)[] = [];

    if (window.matchMedia("(pointer: fine)").matches) {
      document.querySelectorAll<HTMLElement>(".landing-cta").forEach((el) => {
        const x = gsap.quickTo(el, "x", { duration: 0.4, ease: "power3.out" });
        const y = gsap.quickTo(el, "y", { duration: 0.4, ease: "power3.out" });
        const move = (e: PointerEvent) => {
          const r = el.getBoundingClientRect();
          x((e.clientX - (r.left + r.width / 2)) * 0.25);
          y((e.clientY - (r.top + r.height / 2)) * 0.35);
        };
        const leave = () => {
          x(0);
          y(0);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerleave", leave);
        cleanups.push(() => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerleave", leave);
        });
      });
    }

    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>(".source-col").forEach((col, i) => {
        const tl = gsap.timeline({ scrollTrigger: { trigger: col, start: "top 85%", once: true } });
        tl.fromTo(col, { "--line": 0 }, { "--line": 1, duration: 0.9, ease: "power2.inOut", delay: i * 0.12 })
          .fromTo(col.querySelectorAll("h3, li"), { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.07, ease: "power2.out" }, "-=0.4");
      });
    });
    cleanups.push(() => ctx.revert());
    return () => cleanups.forEach((f) => f());
  }, []);
  return null;
}
