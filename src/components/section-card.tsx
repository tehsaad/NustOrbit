import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function SectionCard({
  title,
  icon: Icon,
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
    <section className={cn("orbit-card flex min-w-0 flex-col rounded-3xl border bg-card p-5", className)}>
      <header className="mb-3 flex items-center gap-2">
        {Icon ? <span className="grid size-7 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon className="size-4" aria-hidden="true" /></span> : null}
        <h2 className="font-display text-base font-semibold tracking-tight">{href ? <Link href={href} className="hover:underline">{title}</Link> : title}</h2>
        {meta ? <div className="ml-auto">{meta}</div> : null}
        {action ? <div className={meta ? "" : "ml-auto"}>{action}</div> : null}
      </header>
      <div className="flex-1">{children}</div>
    </section>
  );
}

export function Muted({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
