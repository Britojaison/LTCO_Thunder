import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import logoV2 from "../../../public/logov2.png";
import { SettingsNavLink, TopNavigation, TopNavigationFallback } from "./top-navigation";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { GlassEntrance } from "./glass-entrance";
import { LiquidGlassBar } from "./liquid-glass-bar";

export function AppHeader() {
  return (
    <GlassEntrance>
      <LiquidGlassBar>
        <Link href="/campaigns" className="relative z-10 order-1 flex shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF7A1A] lg:order-none lg:justify-self-start">
          <Image src={logoV2} alt="Thunder" sizes="140px" priority className="h-7 w-auto object-contain sm:h-8" />
        </Link>
        <div className="relative z-10 order-3 w-full min-w-0 overflow-x-auto lg:order-none lg:w-auto lg:justify-self-center lg:overflow-visible">
          <Suspense fallback={<TopNavigationFallback />}><TopNavigation /></Suspense>
        </div>
        <div className="relative z-10 order-2 flex shrink-0 items-center gap-2 lg:order-none lg:justify-self-end">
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
