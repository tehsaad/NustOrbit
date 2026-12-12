import { cn } from "@/lib/utils";

const LABELS: Record<string, { label: string; className: string; title: string }> = {
  MANUAL: { label: "Manual", className: "bg-muted text-muted-foreground", title: "Entered by you in Orbit" },
  ORBIT: { label: "Orbit", className: "bg-primary/12 text-primary", title: "Created in Orbit" },
  LMS: { label: "LMS", className: "bg-sky-500/12 text-sky-600 dark:text-sky-300", title: "From NUST LMS" },
  QALAM: { label: "Qalam", className: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300", title: "From Qalam" },
  IMPORT: { label: "Imported", className: "bg-amber-500/12 text-amber-700 dark:text-amber-300", title: "Imported from a file you provided" },
  GOOGLE_CALENDAR: { label: "Google", className: "bg-blue-500/12 text-blue-700 dark:text-blue-300", title: "From Google Calendar" },
  GMAIL: { label: "Gmail", className: "bg-rose-500/12 text-rose-700 dark:text-rose-300", title: "From Gmail" },
  CLASS_HUB: { label: "CR post", className: "bg-violet-500/12 text-violet-700 dark:text-violet-300", title: "Posted by a class representative in your class hub" },
  GOOGLE_TASKS: { label: "Google Tasks", className: "bg-blue-500/12 text-blue-700 dark:text-blue-300", title: "From Google Tasks" },
};

export function SourceBadge({ source, className }: { source: string; className?: string }) {
  const s = LABELS[source] ?? { label: source, className: "bg-muted text-muted-foreground", title: source };
  return (
    <span title={s.title} className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium", s.className, className)}>
      {s.label}
    </span>
  );
}

export function SuggestedBadge() {
  return (
    <span title="Detected automatically; confirm before relying on it" className="inline-flex items-center rounded-full border border-dashed border-amber-500/60 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
      Suggested
    </span>
  );
}
