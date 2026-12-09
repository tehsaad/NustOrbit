"use client";

import { useId, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

const noop = () => () => {};

/**
 * Day / night switch: a marigold sun with rays, or a crescent moon. Switching
 * plays one small turn of the icon (a keyframe, so it still runs while the
 * theme provider suppresses transitions during the swap).
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const night = mounted && resolvedTheme === "dark";
  const maskId = useId().replace(/:/g, "");
  return (
    <button
      type="button"
      onClick={() => setTheme(night ? "light" : "dark")}
      aria-label={night ? "Switch to day mode" : "Switch to night mode"}
      title={night ? "Day mode" : "Night mode"}
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      <span key={night ? "moon" : "sun"} className="theme-toggle-turn inline-flex">
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          {night ? (
            <>
              <mask id={maskId}>
                <rect width="24" height="24" fill="white" />
                <circle cx="16.5" cy="7.5" r="6.5" fill="black" />
              </mask>
              <circle cx="12" cy="12" r="8" fill="#ffe2a3" mask={`url(#${maskId})`} />
            </>
          ) : (
            <>
              <circle cx="12" cy="12" r="5" fill="var(--marigold)" />
              <g stroke="var(--marigold)" strokeWidth="2" strokeLinecap="round">
                {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
                  <line key={a} x1="12" y1="1.8" x2="12" y2="4.2" transform={`rotate(${a} 12 12)`} />
                ))}
              </g>
            </>
          )}
        </svg>
      </span>
    </button>
  );
}
