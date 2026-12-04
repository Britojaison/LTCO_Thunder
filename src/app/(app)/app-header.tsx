import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import Form from "next/form";
import brandLogo from "../../../public/brand-logo.jpg";
import thunderMark from "../../../public/icons8-thunder-50.png";
import { FormLoader } from "@/components/ui/form-loader";
import { TopNavigation, TopNavigationFallback } from "./top-navigation";
import { SignOutControl } from "./sign-out-control";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { GlassEntrance } from "./glass-entrance";

const surface = "relative flex h-14 items-center justify-between rounded-full border border-white/80 bg-white/45 px-5 ring-1 ring-slate-900/[0.06] shadow-[0_14px_34px_rgba(15,23,42,0.09),inset_0_1.5px_1.5px_rgba(255,255,255,1),inset_0_-1.5px_2px_rgba(255,255,255,0.45)] backdrop-blur-2xl backdrop-saturate-150 before:pointer-events-none before:absolute before:inset-0 before:rounded-full before:bg-gradient-to-b before:from-white/80 before:via-white/20 before:to-transparent after:pointer-events-none after:absolute after:inset-x-6 after:bottom-0 after:h-2.5 after:rounded-full after:bg-gradient-to-t after:from-white/35 after:to-transparent";

export function AppHeader() {
  return (
    <GlassEntrance>
      <header data-gsap-enter className={`app-header-surface ${surface} gap-2`}>
        <Link href="/influencers" className="relative z-10 flex shrink-0 items-center gap-2 rounded-full text-[#27223f]">
          <Image src={brandLogo} alt="" sizes="32px" className="app-header-brand-logo h-8 w-8 shrink-0 object-contain mix-blend-multiply" />
          <span className="app-header-thunder-mark hidden">
            <Image src={thunderMark} alt="" sizes="24px" className="size-6" />
          </span>
          <span className="app-header-wordmark hidden text-lg font-bold tracking-tight xl:inline">Thunder</span>
        </Link>
        <div className="relative z-10 min-w-0 overflow-x-auto md:overflow-visible">
          <Suspense fallback={<TopNavigationFallback />}><TopNavigation /></Suspense>
        </div>
        <Form action="/influencers" role="search" className="app-header-search relative z-10 ml-auto hidden min-w-24 flex-1 md:block lg:max-w-sm">
          <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" />
          </svg>
          <input name="q" aria-label="Search influencers" placeholder="Search Anything..." className="h-9 w-full rounded-full border border-white/70 bg-white/55 pl-9 pr-10 text-sm text-slate-900 outline-none shadow-[inset_0_1px_1px_rgba(255,255,255,0.85)] backdrop-blur-md transition placeholder:text-slate-600 focus:border-orange-300 focus:bg-white/75 focus:ring-2 focus:ring-orange-100" />
          <FormLoader message="Searching influencers" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
        </Form>
        <div className="relative z-10 flex shrink-0 items-center gap-1.5 min-[380px]:gap-2">
          <button type="button" aria-label="Notifications" className="app-header-notifications flex size-9 items-center justify-center rounded-full border border-white/70 bg-white/55 text-slate-700 shadow-[inset_0_1px_1px_rgba(255,255,255,0.85)] backdrop-blur-md transition hover:bg-white/80 hover:text-[#ff5a1f] motion-safe:hover:scale-105">
            <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></svg>
          </button>
          <Suspense fallback={<div aria-hidden="true" className="h-9 w-9 rounded-full border border-white/70 bg-white/55" />}>
            <WorkspaceSwitcher />
          </Suspense>
          <SignOutControl variant="topbar" />
        </div>
      </header>
    </GlassEntrance>
  );
}
