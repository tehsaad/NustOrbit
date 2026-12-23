import { OrbitMark } from "@/components/shell/orbit-mark";
import { ThemeToggle } from "@/components/theme/theme-toggle";

// A week of classes drawn as coloured blocks on a ruled page: what Orbit puts together for you.
const WEEK: { d: number; s: number; l: number; c: string }[] = [
  { d: 0, s: 0, l: 1, c: "var(--planet-1)" }, { d: 0, s: 1.2, l: 1, c: "var(--planet-3)" }, { d: 0, s: 3, l: 2, c: "var(--planet-2)" },
  { d: 1, s: 0, l: 1, c: "var(--planet-4)" }, { d: 1, s: 2, l: 1, c: "var(--planet-5)" }, { d: 1, s: 5, l: 3, c: "var(--planet-1)" },
  { d: 2, s: 1, l: 1, c: "var(--planet-3)" }, { d: 2, s: 2.2, l: 1, c: "var(--planet-4)" },
  { d: 3, s: 0, l: 1, c: "var(--planet-1)" }, { d: 3, s: 3, l: 1, c: "var(--planet-3)" },
  { d: 4, s: 1, l: 1, c: "var(--planet-5)" }, { d: 4, s: 5, l: 3, c: "var(--planet-4)" },
];

function WeekArt() {
  return (
    <div className="relative grid grid-cols-5 gap-2" aria-hidden="true">
      {["Mon", "Tue", "Wed", "Thu", "Fri"].map((day, d) => (
        <div key={day}>
          <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-forest-ink/60">{day}</p>
          <div className="relative h-56 rounded-lg border border-forest-ink/15 bg-[repeating-linear-gradient(0deg,rgb(251_246_238/0.08)_0_1px,transparent_1px_28px)]">
            {WEEK.filter((b) => b.d === d).map((b, i) => (
              <span
                key={i}
                className="auth-block absolute inset-x-1 rounded-md"
                style={{ top: `${b.s * 12 + 2}%`, height: `${b.l * 11}%`, background: b.c, animationDelay: `${200 + (d * 3 + i) * 70}ms` }}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative flex flex-col justify-between gap-10 overflow-hidden bg-forest px-6 py-8 text-forest-ink sm:px-10 lg:py-12">
        <div className="flex items-center gap-3">
          <OrbitMark className="size-9" />
          <span className="font-display-tight text-3xl font-semibold">Orbit</span>
        </div>
        <div>
          <h1 className="font-display-tight max-w-xl text-5xl font-semibold leading-[0.95] sm:text-7xl">
            Your semester, <em className="font-normal text-marigold">on one page.</em>
          </h1>
          <p className="mt-5 max-w-md text-lg leading-snug text-forest-ink/80">Classes, marks, attendance and deadlines from Qalam and the LMS, put together for you.</p>
        </div>
        <div className="hidden max-w-xl lg:block">
          <WeekArt />
        </div>
      </aside>
      <main className="relative flex items-start justify-center bg-background px-4 py-12 sm:items-center">
        <ThemeToggle className="absolute right-4 top-4" />
        <div className="w-full max-w-sm">
          {children}
          <p className="mt-8 text-xs text-muted-foreground">Built by a student. Not an official NUST application.</p>
        </div>
      </main>
    </div>
  );
}
