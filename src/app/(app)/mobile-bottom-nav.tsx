"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";

const MORE_ROUTES = [
  {
    href: "/quick-add",
    label: "Quick Add",
    description: "Paste an Instagram profile or Reel link",
    accent: true,
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v8M8 12h8" />
      </svg>
    ),
  },
  {
    href: "/brands",
    label: "Brands",
    description: "Manage brand partners",
    accent: false,
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M10 21v-4h4v4" />
      </svg>
    ),
  },
  {
    href: "/calendar",
    label: "Calendar",
    description: "Deadlines & scheduled posts",
    accent: false,
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    ),
  },
  {
    href: "/reports",
    label: "Reports",
    description: "Client & campaign analytics",
    accent: false,
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3v18h18" />
        <path d="m19 9-5 5-4-4-3 3" />
      </svg>
    ),
  },
  {
    href: "/import",
    label: "Import",
    description: "Import CSV or Excel sheets",
    accent: false,
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
      </svg>
    ),
  },
  {
    href: "/settings",
    label: "Settings",
    description: "Workspace, team & integrations",
    accent: false,
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
      </svg>
    ),
  },
] as const;

const PRIMARY_TABS = [
  {
    href: "/dashboard",
    label: "Home",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5Z" />
      </svg>
    ),
  },
  {
    href: "/campaigns",
    label: "Campaigns",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 19h16M4 15l4-4 4 3 8-8" />
      </svg>
    ),
  },
  {
    href: "/influencers",
    label: "Influencers",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    href: "/reels",
    label: "Reels",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
] as const;

export function MobileBottomNav() {
  const pathname = usePathname();
  const prefersReducedMotion = useReducedMotion();
  const [moreOpen, setMoreOpen] = useState(false);

  const isMoreActive = MORE_ROUTES.some(
    (r) => pathname === r.href || pathname?.startsWith(`${r.href}/`),
  );

  return (
    <>
      {moreOpen && (
        <div
          className="fixed inset-0 z-[1050] bg-black/30 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="More navigation options"
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 rounded-t-[24px] border-t border-[#E4E4E7] bg-white px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-3 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" />
            <div className="mb-3 flex items-center justify-between px-1">
              <span className="text-sm font-semibold text-[#18181B]">More</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-xs font-medium text-[#64748B] hover:bg-[#F4F4F5]"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {MORE_ROUTES.map((item) => {
                const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    className={`flex min-h-[56px] items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition ${
                      active
                        ? "border-[#FA7929] bg-[#FFF7ED] text-[#C2410C]"
                        : item.accent
                          ? "border-[#FED7AA] bg-[#FFF7ED]/70 text-[#18181B] hover:border-[#FA7929]"
                          : "border-[#E4E4E7] bg-[#FAFAFA] text-[#18181B] hover:border-[#D4D4D8]"
                    }`}
                  >
                    <span className={active || item.accent ? "text-[#FA7929]" : "text-[#64748B]"}>
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium leading-tight">{item.label}</div>
                      <div className="truncate text-[11px] text-[#64748B]">{item.description}</div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] z-[1040] flex justify-center px-3 lg:hidden">
        <LayoutGroup id="mobile-bottom-nav">
          <nav
            aria-label="Mobile navigation"
            style={{
              background: "rgba(255, 255, 255, 0.78)",
              backdropFilter: "blur(14px) saturate(180%)",
              WebkitBackdropFilter: "blur(14px) saturate(180%)",
            }}
            className="pointer-events-auto relative grid w-full max-w-[440px] grid-cols-5 items-center overflow-hidden rounded-full px-1.5 py-1 shadow-[0_10px_30px_rgba(15,23,42,0.12)]"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                padding: "1.25px",
                background:
                  "linear-gradient(135deg, rgba(0, 0, 0, 0.62) 0%, rgba(0, 0, 0, 0.16) 24%, rgba(0, 0, 0, 0.06) 50%, rgba(0, 0, 0, 0.18) 76%, rgba(0, 0, 0, 0.58) 100%)",
                WebkitMask:
                  "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                WebkitMaskComposite: "xor",
                maskComposite: "exclude",
              }}
            />

            {PRIMARY_TABS.map((tab) => {
              const active =
                !moreOpen &&
                (pathname === tab.href || pathname?.startsWith(`${tab.href}/`));
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  prefetch
                  aria-current={active ? "page" : undefined}
                  className={`relative z-10 flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-[11px] font-medium transition-colors ${
                    active ? "text-[#FA7929]" : "text-[#475569] hover:text-[#18181B]"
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
                      className="absolute inset-0.5 rounded-full bg-[#FFF7ED]/90"
                    />
                  )}
                  <span className="relative z-10">{tab.icon}</span>
                  <span className="relative z-10 leading-none">{tab.label}</span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              className={`relative z-10 flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-[11px] font-medium transition-colors ${
                moreOpen || isMoreActive
                  ? "text-[#FA7929]"
                  : "text-[#475569] hover:text-[#18181B]"
              }`}
            >
              {(moreOpen || isMoreActive) && (
                <motion.span
                  layoutId="mobile-bottom-nav-active"
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.2,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  aria-hidden="true"
                  className="absolute inset-0.5 rounded-full bg-[#FFF7ED]/90"
                />
              )}
              <span className="relative z-10">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="5" cy="12" r="1.5" fill="currentColor" />
                  <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                  <circle cx="19" cy="12" r="1.5" fill="currentColor" />
                </svg>
              </span>
              <span className="relative z-10 leading-none">More</span>
            </button>
          </nav>
        </LayoutGroup>
      </div>
    </>
  );
}
