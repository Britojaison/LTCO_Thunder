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
    background: "transparent",
    backdropFilter: "blur(3px) saturate(200%)",
    WebkitBackdropFilter: "blur(3px) saturate(200%)",
  };

  return (
    <LayoutGroup id="top-navigation">
      <nav
        aria-label="Main navigation"
        style={{ ...dockStyle, padding: "4px" }}
        className="relative inline-flex items-center justify-center gap-1 overflow-hidden rounded-full"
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
                  : "bg-transparent hover:bg-white/20 focus-visible:outline-[#FA7929]"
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
                    backgroundColor: "#FA7929",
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
