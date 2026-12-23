import { cn } from "@/lib/utils";

const LABELS: Record<string, { label: string; className: string; title: string }> = {
  MANUAL: { label: "Manual", className: "text-muted-foreground", title: "Entered by you in Orbit" },
  ORBIT: { label: "Orbit", className: "text-primary", title: "Created in Orbit" },
  LMS: { label: "LMS", className: "text-planet-5", title: "From NUST LMS" },
  QALAM: { label: "Qalam", className: "text-success", title: "From Qalam" },
  IMPORT: { label: "Imported", className: "text-warning", title: "Imported from a file you provided" },
};

export function SourceBadge({ source, className }: { source: string; className?: string }) {
  const s = LABELS[source] ?? { label: source, className: "text-muted-foreground", title: source };
  return (
    <span title={s.title} className={cn("inline-flex items-center rounded-[4px] border border-current px-1.5 py-px font-mono text-[10px] font-medium uppercase tracking-wider", s.className, className)}>
      {s.label}
    </span>
  );
}

export function SuggestedBadge() {
  return (
    <span title="Detected automatically; confirm before relying on it" className="inline-flex items-center rounded-[4px] border border-dashed border-current px-1.5 py-px font-mono text-[10px] font-medium uppercase tracking-wider text-warning">
      Suggested
    </span>
  );
}
