import { OrbitMark } from "@/components/shell/orbit-mark";
import { ThemeToggle } from "@/components/theme/theme-toggle";

// The sign-in horizon: the same day arc as Overview, with the sun (or moon) a little way up.
const arcX = (t: number) => -20 + 1040 * t;
const arcY = (t: number) => 250 - 190 * Math.sin(Math.PI * t);
const arc = (t0: number, t1: number) =>
  Array.from({ length: 41 }, (_, i) => t0 + ((t1 - t0) * i) / 40)
    .map((t, i) => `${i ? "L" : "M"}${arcX(t).toFixed(1)} ${arcY(t).toFixed(1)}`)
    .join("");
const NOW = 0.2;
const PLANETS = [
  { t: 0.44, r: 8, c: "var(--planet-4)" },
  { t: 0.6, r: 12, c: "var(--planet-2)" },
  { t: 0.79, r: 9, c: "var(--planet-3)" },
];

function Horizon() {
  const sx = arcX(NOW);
  const sy = arcY(NOW);
  return (
    <svg viewBox="0 0 1000 260" preserveAspectRatio="xMinYMax slice" className="pointer-events-none absolute inset-x-0 bottom-0 h-[30vh] w-full text-foreground sm:h-[36vh]" aria-hidden="true">
      <defs>
        <mask id="auth-moon">
          <rect x="-40" y="-40" width="80" height="80" fill="white" />
          <circle cx="9" cy="-8" r="17" fill="black" />
        </mask>
      </defs>
      <path d={arc(0, 1)} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" strokeDasharray="1 10" strokeLinecap="round" />
      <path d={arc(0, NOW)} pathLength={1} className="sky-arc-progress" fill="none" stroke="var(--highlight)" strokeWidth="4" strokeLinecap="round" />
      {PLANETS.map((p, i) => (
        <circle key={p.t} cx={arcX(p.t)} cy={arcY(p.t)} r={p.r} fill={p.c} className="sky-planet" style={{ animationDelay: `${500 + i * 120}ms` }} />
      ))}
      <g className="sky-now">
        <g className="sky-sun">
          <circle cx={sx} cy={sy} r="34" fill="var(--highlight)" opacity="0.22" />
          <circle cx={sx} cy={sy} r="19" fill="var(--highlight)" />
        </g>
        <g className="sky-moon" transform={`translate(${sx} ${sy})`}>
          <circle r="32" fill="#d9cfff" opacity="0.12" />
          <circle r="19" fill="#d9cfff" mask="url(#auth-moon)" />
        </g>
      </g>
      <line x1="0" x2="1000" y1="250" y2="250" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.5" />
    </svg>
  );
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="sky-panel relative flex min-h-dvh items-start justify-center overflow-hidden px-4 pb-[32vh] pt-14 sm:pb-[38vh] sm:pt-[9vh]">
      <Horizon />
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="relative w-full max-w-sm">
        <div className="mb-7">
          <div className="flex items-center gap-3">
            <OrbitMark className="size-11" />
            <h1 className="font-display-tight text-5xl font-bold">Orbit</h1>
          </div>
          <p className="mt-3 text-lg leading-snug text-foreground/85">Your classes, marks and deadlines from Qalam and the LMS, in one place.</p>
        </div>
        {children}
        <p className="mt-8 text-xs text-muted-foreground">Built by a student. Not an official NUST application.</p>
      </div>
    </div>
  );
}
