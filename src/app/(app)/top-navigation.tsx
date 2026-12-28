"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";

type NavHref =
  | "/dashboard"
  | "/campaigns"
  | "/calendar"
  | "/influencers"
  | "/brands"
  | "/reels"
  | "/reports";

const links: ReadonlyArray<readonly [NavHref, string]> = [
  ["/dashboard", "Dashboard"],
  ["/campaigns", "Campaigns"],
  ["/influencers", "Influencers"],
  ["/brands", "Brands"],
  ["/reels", "Reels"],
  ["/calendar", "Calendar"],
  ["/reports", "Reports"],
];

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
      style={{
        color: "#1C1917",
        border: "1px solid rgba(255, 255, 255, 0.65)",
        boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.85)",
      }}
      className={`flex size-9 shrink-0 items-center justify-center rounded-full backdrop-blur-[20px] transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A] ${
        active ? "bg-white/40" : "bg-white/25 hover:bg-white/40"
      }`}
    >
      <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
      </svg>
    </Link>
  );
}

function NavigationLinks({ pathname }: { pathname?: string }) {
  const prefersReducedMotion = useReducedMotion();

  const dockStyle = {
    background: "rgba(255, 255, 255, 0.35)",
    backdropFilter: "blur(24px) saturate(150%)",
    WebkitBackdropFilter: "blur(24px) saturate(150%)",
    border: "1px solid rgba(255, 255, 255, 0.75)",
    boxShadow:
      "inset 0 1px 1px rgba(255, 255, 255, 0.8), inset 0 -1px 1px rgba(0, 0, 0, 0.03)",
  };

  return (
    <LayoutGroup id="top-navigation">
      <nav
        aria-label="Main navigation"
        style={{ ...dockStyle, padding: "4px" }}
        className="relative inline-flex items-center justify-center gap-1 overflow-hidden rounded-full"
      >
        {links.map(([href, label]) => {
          const active = pathname === href || pathname?.startsWith(`${href}/`);

          return (
            <Link
              key={href}
              href={href}
              prefetch
              aria-current={active ? "page" : undefined}
              style={{
                fontFamily: 'var(--font-dm-sans), "DM Sans", sans-serif',
                fontWeight: 300,
                color: "#000000",
              }}
              className={`relative z-10 inline-flex h-[36px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3.5 text-[16px] font-light leading-none text-[#000000] transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-4 ${
                active
                  ? ""
                  : "bg-transparent hover:bg-white/20 focus-visible:outline-[#FB923C]"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="top-nav-active-pill"
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.2,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  aria-hidden="true"
                  style={{
                    backgroundColor: "#FB923C",
                    boxShadow:
                      "inset 0 1px 1px rgba(255, 255, 255, 0.35), 0 1px 4px rgba(28, 25, 23, 0.06)",
                  }}
                  className="absolute inset-0 -z-10 rounded-full"
                />
              )}
              <span className="relative z-10">{label}</span>
            </Link>
          );
        })}
      </nav>
    </LayoutGroup>
  );
}
