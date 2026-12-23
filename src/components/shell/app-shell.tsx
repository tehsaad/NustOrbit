"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { NAV, isActive } from "./nav";
import { OrbitMark } from "./orbit-mark";
import { UserMenu } from "./user-menu";
import { NativeBridge } from "@/components/native/native-bridge";
import { AppUpdateBanner } from "@/components/native/app-update-banner";
import { PerfWarmup } from "./perf-warmup";
import { OfflineSaver } from "@/components/offline/offline-saver";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { SyncProvider } from "@/components/sync/sync-provider";

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {NAV.map((item, i) => {
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-baseline gap-3 rounded-lg px-2 py-2 transition-colors",
              active ? "bg-forest text-forest-ink" : "text-foreground/80 hover:bg-muted hover:text-foreground",
            )}
          >
            <span className={cn("w-5 font-mono text-[11px]", active ? "text-marigold" : "text-muted-foreground")}>{String(i + 1).padStart(2, "0")}</span>
            <span className="font-display text-lg">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Desktop masthead navigation: text links with a tomato underline that slides under the current page. */
function TopNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="no-scrollbar -mb-px flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto">
      {NAV.map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex shrink-0 items-center px-2.5 text-[13px] font-medium transition-colors xl:px-3 xl:text-sm",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-2.5 bottom-0 h-[3px] origin-left rounded-full bg-primary transition-transform duration-300 ease-out",
                active ? "scale-x-100" : "scale-x-0 group-hover:scale-x-50",
              )}
            />
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ user, children }: { user: { name: string; email: string }; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const mobileItems = NAV.filter((n) => n.mobile);

  return (
    <SyncProvider>
    <div className="flex min-h-dvh">
      <NativeBridge />
      <PerfWarmup />
      <OfflineSaver />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 hidden border-b border-foreground/15 bg-background/90 backdrop-blur lg:block">
          <div className="mx-auto flex h-16 max-w-7xl items-stretch gap-6 px-8">
            <Link href="/dashboard" className="flex shrink-0 items-center gap-2.5">
              <OrbitMark />
              <span className="font-display-tight text-2xl font-semibold">Orbit</span>
            </Link>
            <TopNav />
            <div className="flex shrink-0 items-center gap-2">
              <NotificationBell />
              <ThemeToggle />
              <UserMenu user={user} compact />
            </div>
          </div>
        </header>

        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-foreground/15 bg-background/90 px-4 py-2.5 backdrop-blur lg:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetContent side="left" className="w-80 bg-background p-5">
              <SheetHeader className="p-0 pb-5">
                <SheetTitle className="flex items-center gap-2">
                  <OrbitMark className="size-6" /> <span className="font-display-tight text-2xl font-semibold">Orbit</span>
                </SheetTitle>
              </SheetHeader>
              <NavLinks onNavigate={() => setOpen(false)} />
              <div className="mt-5 border-t border-foreground/15 pt-3">
                <UserMenu user={user} />
              </div>
            </SheetContent>
          </Sheet>
          <Link href="/dashboard" className="flex items-center gap-2">
            <OrbitMark className="size-6" />
            <span className="font-display-tight text-2xl font-semibold">Orbit</span>
          </Link>
          <NotificationBell className="ml-auto" />
          <ThemeToggle className="size-9" />
        </header>

        <main id="main" className="orbit-stagger mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-16 lg:pt-10">
          <AppUpdateBanner />
          {children}
        </main>

        <nav
          aria-label="Quick"
          className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 grid grid-cols-5 rounded-full bg-forest p-1.5 text-forest-ink shadow-[0_14px_30px_-12px_rgb(0_0_0/0.45)] lg:hidden"
        >
          {mobileItems.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] font-medium transition-all duration-300",
                  active ? "bg-forest-ink text-forest" : "text-forest-ink/75 active:scale-95",
                )}
              >
                <item.icon className="size-[18px]" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
          <button type="button" onClick={() => setOpen(true)} className="flex flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] font-medium text-forest-ink/75 active:scale-95">
            <Menu className="size-[18px]" aria-hidden="true" />
            More
          </button>
        </nav>
      </div>
    </div>
    </SyncProvider>
  );
}
