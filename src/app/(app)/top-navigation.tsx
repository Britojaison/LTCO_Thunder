"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  ["/campaigns", "Campaigns"],
  ["/influencers", "Influencers"],
  ["/brands", "Brands"],
  ["/reels", "Reels"],
  ["/reports", "Reports"],
] as const;

export function TopNavigation() {
  return <NavigationLinks pathname={usePathname()} />;
}

export function TopNavigationFallback() {
  return <NavigationLinks />;
}

export function SettingsNavLink() {
  const pathname = usePathname();
  const active = pathname === "/settings" || pathname?.startsWith("/settings/");

  return (
    <Link
      href="/settings"
      aria-label="Settings"
      title="Settings"
      aria-current={active ? "page" : undefined}
      className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FA7929] ${
        active
          ? "bg-[#FA7929]/20 text-[#FA7929]"
          : "text-[#FA7929] hover:bg-white/10 hover:text-[#FA7929]"
      }`}
    >
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
      </svg>
    </Link>
  );
}

function NavigationLinks({ pathname }: { pathname?: string }) {
  return (
    <nav aria-label="Main navigation" className="flex min-h-9 min-w-0 items-center gap-1 rounded-full">
      {links.map(([href, label]) => {
        const active = pathname === href || pathname?.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`relative inline-flex h-9 shrink-0 items-center rounded-full px-3.5 py-1.5 text-[15px] font-normal transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#FA7929] ${
              active
                ? "text-[#FA7929]"
                : "text-zinc-200 hover:bg-white/10 hover:text-[#FA7929]"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
