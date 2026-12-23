import type { Metadata } from "next";
import Link from "next/link";
import { OrbitMark } from "@/components/shell/orbit-mark";
import { BuildingHero } from "@/components/landing/building-hero";

export const metadata: Metadata = {
  title: { absolute: "Orbit for NUST students" },
  description: "Marks, attendance, timetable and LMS deadlines from Qalam and the LMS, gathered in one place. Built by NUST students.",
  robots: { index: true, follow: true },
};

const FEATURES = [
  { title: "Your day", body: "Today's classes, labs and deadlines on one page, each course keeping its own colour everywhere you see it." },
  { title: "Marks, weighed the way Qalam weighs them", body: "Every quiz, assignment and exam next to the class average, and what you need on the rest to reach your target." },
  { title: "Two days' warning", body: "A reminder on your phone two days before each quiz and exam, with a countdown to the day itself." },
  { title: "Attendance you can plan around", body: "How many classes you can still miss in each course before you drop under the limit." },
  { title: "Ask Claude about your semester", body: "Connect Orbit to Claude and ask what's due this week, or how your marks compare with the class." },
];

const TICKER = ["Marks", "Attendance", "Timetable", "Deadlines", "Quizzes", "Exams", "GPA", "Reminders"];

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
    <div className="landing landing-paper min-h-svh">
      <header className="sticky top-0 z-30 border-b border-[#1d2420]/15 bg-[#fbf6ee]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-10">
          <Link href="/" className="flex items-center gap-2.5 font-display text-2xl font-semibold">
            <OrbitMark className="size-7" />
            Orbit
          </Link>
          <nav aria-label="Sections" className="hidden items-center gap-7 text-sm text-[#4a4a40] md:flex">
            <a href="#features" className="hover:text-[#1d2420]">What it does</a>
            <a href="#sources" className="hover:text-[#1d2420]">Where data comes from</a>
            <a href="#privacy" className="hover:text-[#1d2420]">Privacy</a>
          </nav>
          <Link href="/sign-in" className="rounded-full border border-[#1d2420] px-4 py-2 text-sm font-medium transition hover:bg-[#1d2420] hover:text-[#fbf6ee]">
            Sign in
          </Link>
        </div>
      </header>

      <section className="relative overflow-hidden px-5 pt-12 sm:px-10 lg:pt-16">
        <div className="mx-auto grid max-w-6xl items-center gap-6 lg:grid-cols-[1fr_1.1fr]">
          <div className="landing-rise relative z-10 order-2 pb-10 lg:order-1 lg:pb-24">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#6b6459]">Built by NUST students · for NUST students</p>
            <h1 className="mt-5 font-display text-[clamp(3rem,7.5vw,6.2rem)] leading-[0.9] font-semibold tracking-[-0.03em]">
              Your semester at NUST, <em className="font-normal text-[#d94a32]">on one page.</em>
            </h1>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-[#4a4a40]">
              Marks, attendance, timetable and LMS deadlines from Qalam and the LMS, gathered for you. Sign in with the NUST email and password you use for Qalam.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-in" className="landing-cta rounded-full px-7 py-3.5 font-semibold">
                Sign in with your NUST email
              </Link>
              <a href="#features" className="rounded-full border border-[#1d2420]/40 px-6 py-3.5 font-medium transition hover:border-[#1d2420]">
                See what it does
              </a>
            </div>
          </div>
          <figure className="relative order-1 lg:order-2">
            <BuildingHero className="building-canvas block h-[46svh] min-h-[300px] w-full lg:h-[70svh]" />
            <figcaption className="absolute bottom-2 right-0 font-mono text-[11px] text-[#6b6459]">The NUST Main Office, drawn in dots. Move your cursor over it.</figcaption>
          </figure>
        </div>
      </section>

      <div className="overflow-hidden border-y-2 border-[#1d2420] bg-[#1f6f50] py-3 text-[#fbf6ee]" aria-hidden="true">
        <div className="ticker flex w-max gap-10 font-display text-2xl italic">
          {[...TICKER, ...TICKER, ...TICKER].map((t, i) => (
            <span key={i} className="flex items-center gap-10">
              {t} <span className="text-[#e9b53c] not-italic">✦</span>
            </span>
          ))}
        </div>
      </div>

      <section id="features" className="px-5 py-24 sm:px-10 sm:py-32">
        <div className="mx-auto max-w-6xl">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#6b6459]">What Orbit does</p>
          <h2 className="mt-4 max-w-3xl font-display text-[clamp(2.4rem,6vw,4.8rem)] leading-[0.95] font-semibold tracking-[-0.025em]">
            Five things you check <em className="font-normal text-[#d94a32]">every day.</em>
          </h2>
          <ol className="mt-14 border-t-2 border-[#1d2420]">
            {FEATURES.map((f, i) => (
              <li key={f.title} className="feature-row group grid gap-2 border-b border-dashed border-[#1d2420]/30 py-6 sm:grid-cols-[5rem_1fr_1.2fr] sm:items-baseline sm:gap-8">
                <span className="font-mono text-sm text-[#6b6459] transition-colors group-hover:text-[#d94a32]">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="font-display text-2xl font-semibold tracking-tight transition-transform duration-300 group-hover:translate-x-2 sm:text-3xl">{f.title}</h3>
                <p className="leading-relaxed text-[#4a4a40]">{f.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="sources" className="relative border-t border-[#1d2420]/15 px-5 py-24 sm:px-10 sm:py-32">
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

      <section id="privacy" className="bg-[#1f6f50] px-5 py-24 text-[#fbf6ee] sm:px-10 sm:py-32">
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

      <footer className="px-5 py-12 sm:px-10">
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
            Open Orbit
          </Link>
        </div>
      </footer>
    </div>
  );
}
