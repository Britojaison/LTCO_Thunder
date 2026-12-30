"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";

const NAV_ITEMS = [
  {
    href: "/dashboard",
    label: "Home",
    icon: (
      <svg className="h-[22px] w-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5Z" />
      </svg>
    ),
  },
  {
    href: "/influencers",
    label: "Influencers",
    icon: (
      <svg className="h-[22px] w-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    href: "/campaigns",
    label: "Campaigns",
    icon: (
      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m3 11 18-5v12L3 14v-3Z" />
        <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
      </svg>
    ),
  },
  {
    href: "/reels",
    label: "Reels",
    icon: (
      <svg className="h-[22px] w-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <polygon points="10 8.5 16 12 10 15.5 10 8.5" />
      </svg>
    ),
  },
  {
    href: "/brands",
    label: "Brands",
    icon: (
      <svg className="h-[22px] w-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 21h18" />
        <path d="M5 21V7l7-4 7 4v14" />
        <path d="M9 9h1M14 9h1M9 13h1M14 13h1M10 21v-4h4v4" />
      </svg>
    ),
  },
] as const;

export function MobileBottomNav() {
  const pathname = usePathname();
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[max(10px,env(safe-area-inset-bottom))] z-[1040] flex justify-center px-3 lg:hidden">
      <LayoutGroup id="mobile-bottom-nav">
        <nav
          aria-label="Mobile navigation"
          className="pointer-events-auto relative grid w-full max-w-[440px] grid-cols-5 items-end rounded-full border border-[#E5E7EB]/85 bg-white/82 px-2 pb-1.5 pt-1.5 font-sans shadow-[0_6px_22px_rgba(15,23,42,0.08)] backdrop-blur-md"
        >
          {NAV_ITEMS.map((tab) => {
            const active =
              pathname === tab.href || pathname?.startsWith(`${tab.href}/`);
            const isCenter = tab.href === "/campaigns";

            if (isCenter) {
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  prefetch
                  aria-current={active ? "page" : undefined}
                  className="relative z-20 -mt-5 flex flex-col items-center justify-end gap-1 pb-0.5 text-[11px] font-normal transition-transform duration-150 active:scale-95"
                >
                  <span
                    className={`flex h-[56px] w-[56px] items-center justify-center rounded-full bg-[#FB923C] text-white transition-shadow duration-200 ${
                      active
                        ? "shadow-[0_8px_22px_rgba(251,146,60,0.46)] ring-4 ring-white"
                        : "shadow-[0_6px_16px_rgba(251,146,60,0.34)] ring-4 ring-white/95"
                    }`}
                  >
                    {tab.icon}
                  </span>
                  <span
                    className={`whitespace-nowrap leading-none transition-colors ${
                      active ? "text-[#FB923C]" : "text-[#18181B]"
                    }`}
                  >
                    {tab.label}
                  </span>
                </Link>
              );
            }

            return (
              <Link
                key={tab.href}
                href={tab.href}
                prefetch
                aria-current={active ? "page" : undefined}
                className={`relative z-10 flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-full px-1 py-1 text-[11px] font-normal transition-colors duration-150 ${
                  active ? "text-[#FB923C]" : "text-[#18181B] hover:text-[#FB923C]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-bottom-nav-active"
                    transition={{
                      duration: prefersReducedMotion ? 0 : 0.2,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    aria-hidden="true"
                    className="absolute inset-x-1.5 inset-y-0.5 rounded-full bg-[#FFF7ED]"
                  />
                )}
                <span className="relative z-10">{tab.icon}</span>
                <span className="relative z-10 whitespace-nowrap leading-none">
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </nav>
      </LayoutGroup>
    </div>
  );
}
