"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

const noop = () => () => {};

const OPTIONS = [
  { value: "light", label: "Day", note: "Light sky, dark ink" },
  { value: "dark", label: "Night", note: "Midnight blue, easy on the eyes" },
  { value: "system", label: "Match my device", note: "Follows your phone or computer" },
] as const;

/** Appearance setting: day, night, or whatever the device uses. Saved on this device. */
export function AppearancePicker() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const current = mounted ? (theme ?? "system") : null;
  return (
    <fieldset>
      <legend className="sr-only">Appearance</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {OPTIONS.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
              current === o.value ? "border-primary bg-primary/8" : "hover:bg-muted/50",
            )}
          >
            <input type="radio" name="appearance" value={o.value} checked={current === o.value} onChange={() => setTheme(o.value)} className="sr-only" />
            <Preview mode={o.value} />
            <span>
              <span className="block text-sm font-semibold">{o.label}</span>
              <span className="block text-xs text-muted-foreground">{o.note}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Saved on this device. The sun and moon button at the top switches it too.</p>
    </fieldset>
  );
}

function Preview({ mode }: { mode: "light" | "dark" | "system" }) {
  const day = (
    <>
      <rect width="40" height="28" rx="6" fill="#cddcff" />
      <circle cx="13" cy="12" r="5" fill="#ffb020" />
      <path d="M0 22 H40" stroke="#18204a" strokeOpacity="0.3" />
    </>
  );
  const night = (
    <>
      <rect width="40" height="28" rx="6" fill="#0e1538" />
      <circle cx="27" cy="11" r="5" fill="#ffe2a3" />
      <circle cx="29.5" cy="9" r="4.2" fill="#0e1538" />
      <circle cx="9" cy="7" r="0.9" fill="#fff" />
      <circle cx="16" cy="15" r="0.7" fill="#fff" />
      <path d="M0 22 H40" stroke="#eef1ff" strokeOpacity="0.3" />
    </>
  );
  return (
    <svg viewBox="0 0 40 28" className="h-7 w-10 shrink-0 rounded-md" aria-hidden="true">
      {mode === "light" ? day : mode === "dark" ? night : (
        <>
          <clipPath id="half-day">
            <rect width="20" height="28" />
          </clipPath>
          {night}
          <g clipPath="url(#half-day)">{day}</g>
        </>
      )}
    </svg>
  );
}
