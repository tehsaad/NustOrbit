import Link from "next/link";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A section of a page, set like a planner page rather than a floating box: a
 * heavy ink rule, a running number, a serif title and an arrow to the full page.
 * `icon` is kept for callers but not drawn.
 */
export function SectionCard({
  title,
  href,
  action,
  children,
  className,
  meta,
}: {
  title: string;
  icon?: LucideIcon;
  href?: string;
  action?: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("orbit-section flex min-w-0 flex-col", className)}>
      <header className="mb-3 flex items-baseline gap-3 border-t-2 border-foreground pt-3">
        <span aria-hidden="true" className="orbit-section-no font-mono text-[11px] font-medium text-muted-foreground" />
        <h2 className="font-display text-xl font-semibold tracking-tight sm:text-[1.4rem]">
          {href ? (
            <Link href={href} className="group inline-flex items-baseline gap-1 decoration-primary decoration-2 underline-offset-4 hover:underline">
              {title}
              <ArrowUpRight className="size-4 translate-y-0.5 text-primary opacity-0 transition-all group-hover:-translate-y-0 group-hover:opacity-100" aria-hidden="true" />
            </Link>
          ) : (
            title
          )}
        </h2>
        {meta ? <div className="ml-auto">{meta}</div> : null}
        {action ? <div className={meta ? "" : "ml-auto"}>{action}</div> : null}
      </header>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

export function Muted({ children }: { children: React.ReactNode }) {
  return <p className="font-display text-[15px] italic text-muted-foreground">{children}</p>;
}
