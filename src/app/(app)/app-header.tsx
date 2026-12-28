import { Suspense } from "react";
import { SettingsNavLink, TopNavigation, TopNavigationFallback } from "./top-navigation";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { GlassEntrance } from "./glass-entrance";
import { LiquidGlassBar } from "./liquid-glass-bar";
import { DashboardLogoLink } from "./dashboard-logo-link";
import { RemindersBell } from "@/components/reminders/reminders-bell";
import { NavbarWarnings } from "@/components/warnings/navbar-warnings";

export function AppHeader() {
  return (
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
  );
}
