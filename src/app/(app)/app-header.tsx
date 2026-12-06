import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import thunderMark from "../../../public/icons8-thunder-50.png";
import { TopNavigation, TopNavigationFallback } from "./top-navigation";
import { SignOutControl } from "./sign-out-control";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { GlassEntrance } from "./glass-entrance";

export function AppHeader() {
  return (
    <GlassEntrance>
      <header data-gsap-enter className="relative flex w-full items-center justify-between px-6 py-4">
        <Link href="/influencers" className="relative z-10 flex shrink-0 items-center gap-2 text-[#111827]">
          <Image src={thunderMark} alt="" sizes="32px" className="h-8 w-8 shrink-0 object-contain" />
          <span className="app-header-wordmark text-lg font-bold uppercase tracking-tight">THUNDER</span>
        </Link>
        <div className="absolute left-1/2 top-1/2 z-10 max-w-[calc(100%-20rem)] -translate-x-1/2 -translate-y-1/2 overflow-x-clip">
          <Suspense fallback={<TopNavigationFallback />}><TopNavigation /></Suspense>
        </div>
        <div className="relative z-10 ml-auto flex shrink-0 items-center gap-2">
          <Suspense fallback={<div aria-hidden="true" className="h-9 w-9 rounded-full border border-white/70 bg-white/55" />}>
            <WorkspaceSwitcher />
          </Suspense>
          <SignOutControl variant="topbar" />
        </div>
      </header>
    </GlassEntrance>
  );
}
