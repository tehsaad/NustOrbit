import type { Metadata } from "next";
import Link from "next/link";
import { OrbitMark } from "@/components/shell/orbit-mark";
import { SandStage } from "@/components/landing/sand-stage";
import { LandingMotion } from "@/components/landing/landing-motion";

export const metadata: Metadata = {
  title: { absolute: "Orbit for NUST students" },
  description: "Marks, attendance, timetable and LMS deadlines from Qalam and the LMS, gathered in one place. Built by NUST students.",
  robots: { index: true, follow: true },
};

const SOURCES = [
  {
    name: "Qalam",
    items: ["Marks, with the class average beside yours", "Attendance per course, and how many classes you can still miss", "Your timetable and results, with semester GPA and CGPA"],
  },
  {
    name: "LMS",
    items: ["Assignments and their due dates", "What you've submitted and what's still open"],
  },
  {
    name: "You",
    items: ["Reminders of your own", "A personal calendar next to your classes", "Browser notifications before a deadline"],
  },
];

export default function LandingPage() {
  return (
    <div className="landing min-h-svh">
      <header className="landing-header fixed inset-x-0 top-0 z-30 flex items-center justify-between px-5 py-4 sm:px-10 sm:py-6">
        <Link href="/" className="flex items-center gap-2.5 font-display text-2xl font-semibold">
          <OrbitMark className="size-7" />
          Orbit
        </Link>
        <Link href="/sign-in" className="landing-link rounded-full px-4 py-2 text-sm font-medium">
          Sign in
        </Link>
      </header>

      <SandStage />
      <LandingMotion />

      <section id="sources" className="landing-paper relative px-5 py-24 sm:px-10 sm:py-32">
        <div className="mx-auto max-w-6xl">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#6b6459]">Where it all comes from</p>
          <h2 className="mt-4 max-w-3xl font-display text-[clamp(2.4rem,6vw,4.8rem)] leading-[0.95] font-semibold tracking-[-0.025em]">
            Every grain has <em className="font-normal text-[#d94a32]">a source.</em>
          </h2>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#4a4a40]">
            Every mark, class and deadline shows where it came from and when it was last checked, so you know what to trust.
          </p>
          <div className="mt-16 grid gap-x-10 gap-y-14 sm:grid-cols-3">
            {SOURCES.map((s, i) => (
              <div key={s.name} className="source-col border-t-2 border-[#1d2420] pt-5">
                <p className="font-mono text-xs text-[#6b6459]">{String(i + 1).padStart(2, "0")}</p>
                <h3 className="mt-1 font-display text-4xl font-semibold tracking-tight">{s.name}</h3>
                <ul className="mt-5 text-[15px] leading-relaxed text-[#4a4a40]">
                  {s.items.map((it) => (
                    <li key={it} className="border-b border-dashed border-[#1d2420]/25 py-2.5 last:border-0">
                      {it}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-[#1f6f50] px-5 py-24 text-[#fbf6ee] sm:px-10 sm:py-32">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[1.2fr_1fr] lg:items-end">
          <h2 className="font-display text-[clamp(2.2rem,5vw,4rem)] leading-[0.98] font-semibold tracking-[-0.02em]">
            Your records stay <em className="font-normal text-[#e9b53c]">exactly as your teachers published them.</em>
          </h2>
          <p className="max-w-md text-lg leading-relaxed text-[#fbf6ee]/85">
            University data is read-only in Orbit. Nothing is fetched from Qalam or the LMS until you allow it, and your Qalam login is kept
            encrypted only if you tick the box that says so. You can stop syncing or delete it from Settings at any time.
          </p>
        </div>
      </section>

      <footer className="landing-paper px-5 py-12 sm:px-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-2.5 font-display text-3xl font-semibold">
              <OrbitMark className="size-8" /> Orbit
            </p>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-[#6b6459]">
              Orbit is an independent tool built by NUST students. It is not an official NUST service and is not affiliated with NUST, Qalam or the LMS.
            </p>
          </div>
          <Link href="/sign-in" className="landing-cta self-start rounded-full px-7 py-3.5 font-semibold sm:self-auto">
            Sign in with your NUST email
          </Link>
        </div>
      </footer>
    </div>
  );
}
