import { Suspense } from "react";
import Link from "next/link";
import { SettingsNavLink, TopNavigation, TopNavigationFallback } from "./top-navigation";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { GlassEntrance } from "./glass-entrance";
import { LiquidGlassBar } from "./liquid-glass-bar";
import { DashboardLogoLink } from "./dashboard-logo-link";
import { RemindersBell } from "@/components/reminders/reminders-bell";
import { NavbarWarnings } from "@/components/warnings/navbar-warnings";

export function AppHeader() {
  return (
    <>
      {/* Mobile & Tablet compact header (< 1024px) */}
      <header className="flex min-h-[48px] items-center justify-between gap-2 bg-transparent lg:hidden">
        <DashboardLogoLink />
        <div className="flex shrink-0 items-center gap-1.5">
          <Link
            href="/calendar"
            aria-label="Calendar"
            title="Calendar"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#18181B] transition hover:bg-black/[0.04]"
          >
            <svg className="h-[20px] w-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
            </svg>
          </Link>
          <Suspense fallback={<span aria-hidden="true" className="size-9 shrink-0" />}>
            <SettingsNavLink />
          </Suspense>
          <RemindersBell />
          <Suspense fallback={<span aria-hidden="true" className="size-9 shrink-0" />}>
            <WorkspaceSwitcher />
          </Suspense>
        </div>
      </header>

      {/* Desktop header (1024px+, preserved unchanged) */}
      <div className="hidden lg:block">
        <GlassEntrance>
          <LiquidGlassBar>
            <DashboardLogoLink />
            <div className="relative z-10 order-3 w-full min-w-0 overflow-x-auto lg:order-none lg:w-auto lg:justify-self-center lg:overflow-visible">
              <Suspense fallback={<TopNavigationFallback />}><TopNavigation /></Suspense>
            </div>
            <div className="relative z-10 order-2 flex shrink-0 items-center gap-2 lg:order-none lg:justify-self-end">
              <Suspense fallback={<span aria-hidden="true" className="size-9 shrink-0" />}>
                <NavbarWarnings />
              </Suspense>
              <RemindersBell />
              <Suspense fallback={<span aria-hidden="true" className="size-9 shrink-0" />}>
                <SettingsNavLink />
              </Suspense>
              <Suspense fallback={<span aria-hidden="true" className="size-9 shrink-0" />}>
                <WorkspaceSwitcher />
              </Suspense>
            </div>
          </LiquidGlassBar>
        </GlassEntrance>
      </div>
    </>
  );
}
