import type { Metadata } from "next";
import Link from "next/link";
import { OrbitMark } from "@/components/shell/orbit-mark";
import { SandField } from "@/components/landing/sand-field";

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
    items: ["Tasks, notes and reminders of your own", "A personal calendar next to your classes", "Reminders on your phone before a deadline"],
  },
];

export default function LandingPage() {
  return (
    <div className="landing min-h-svh">
      <section id="sand-hero" className="sand-hero relative">
        <div className="sticky top-0 h-svh overflow-hidden">
          <SandField sectionId="sand-hero" />

          <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-10 sm:pt-7">
            <Link href="/" className="flex items-center gap-2.5 font-display text-lg font-semibold">
              <OrbitMark className="size-7" />
              Orbit
            </Link>
            <Link href="/sign-in" className="landing-link rounded-full px-4 py-2 text-sm font-medium">
              Sign in
            </Link>
          </header>

          <div className="sand-intro relative z-10 max-w-xl px-5 pt-[12svh] sm:px-10 sm:pt-[14svh]">
            <h1 className="font-display text-[clamp(2.4rem,6.4vw,5rem)] leading-[0.95] font-bold tracking-[-0.02em] [font-stretch:85%]">
              Orbit, for students of NUST.
            </h1>
            <p className="mt-5 max-w-md text-[1.0625rem] leading-relaxed text-[var(--l-haze)]">
              A semester arrives as a thousand small grains: a quiz posted on the LMS, a mark on Qalam, a lab moved to Thursday.
            </p>
          </div>

          <p className="sand-cue absolute inset-x-0 bottom-[22svh] z-10 text-center text-sm text-[var(--l-haze)]">Scroll to gather them</p>

          <div className="sand-outro absolute inset-x-0 bottom-0 z-10 px-5 pb-[7svh] sm:px-10">
            <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
              <p className="font-display text-[clamp(1.35rem,3vw,2rem)] leading-tight font-semibold [font-stretch:90%]">
                Orbit gathers every one of them into one place.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Link href="/sign-in" className="landing-cta rounded-full px-6 py-3 font-semibold">
                  Sign in with your NUST email
                </Link>
                <a href="#sources" className="landing-link rounded-full px-6 py-3 font-medium">
                  See what it gathers
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="sources" className="landing-sources relative px-5 py-24 sm:px-10 sm:py-32">
        <div className="mx-auto max-w-6xl">
          <h2 className="max-w-2xl font-display text-[clamp(2rem,4.4vw,3.4rem)] leading-[1.02] font-bold tracking-[-0.015em] [font-stretch:85%]">
            Where each grain comes from
          </h2>
          <p className="mt-4 max-w-xl leading-relaxed text-[var(--l-haze)]">
            Every mark, class and deadline shows where it came from and when it was last checked, so you know what to trust.
          </p>
          <div className="mt-14 grid gap-12 sm:grid-cols-3 sm:gap-10">
            {SOURCES.map((s) => (
              <div key={s.name} className="source-col pt-5">
                <h3 className="font-display text-3xl font-semibold [font-stretch:90%]">{s.name}</h3>
                <ul className="mt-4 space-y-3 leading-relaxed text-[var(--l-haze)]">
                  {s.items.map((it) => (
                    <li key={it}>{it}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 pb-28 sm:px-10 sm:pb-36">
        <div className="mx-auto grid max-w-6xl gap-12 sm:grid-cols-2 sm:gap-16">
          <div>
            <h2 className="font-display text-2xl font-semibold [font-stretch:90%]">Your records stay as your teachers published them</h2>
            <p className="mt-3 max-w-md leading-relaxed text-[var(--l-haze)]">
              University data is read-only in Orbit. Nothing is fetched from Qalam or the LMS until you allow it, and your Qalam login is kept
              encrypted only if you tick the box that says so. You can stop syncing or delete it from Settings at any time.
            </p>
          </div>
          <div>
            <h2 className="font-display text-2xl font-semibold [font-stretch:90%]">Ask Claude about your semester</h2>
            <p className="mt-3 max-w-md leading-relaxed text-[var(--l-haze)]">
              Connect Orbit to Claude and ask what&apos;s due this week, how your marks compare with the class, or which classes you can still miss.
              You can revoke it in one click.
            </p>
          </div>
        </div>
      </section>

      <footer className="landing-footer px-5 py-10 sm:px-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-lg text-sm leading-relaxed text-[var(--l-haze)]">
            Orbit is an independent tool built by NUST students. It is not an official NUST service and is not affiliated with NUST, Qalam or the LMS.
          </p>
          <Link href="/sign-in" className="landing-cta self-start rounded-full px-6 py-3 font-semibold sm:self-auto">
            Sign in with your NUST email
          </Link>
        </div>
      </footer>
    </div>
  );
}
