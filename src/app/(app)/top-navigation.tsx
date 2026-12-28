"use client";

import { useEffect, useState } from "react";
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
  ["/calendar", "Calendar"],
  ["/influencers", "Influencers"],
  ["/brands", "Brands"],
  ["/reels", "Reels"],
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
  const isDashboard = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");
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
      className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A] ${
        isDashboard
          ? "bg-white/20 backdrop-blur-[20px] hover:bg-white/30"
          : active
            ? "bg-[#FFE8D5]"
            : "bg-white/65 backdrop-blur-[20px] hover:bg-white/90"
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
  const isDashboard = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");
  const prefersReducedMotion = useReducedMotion();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 160);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const dockStyle = isDashboard
    ? {
        background: scrolled
          ? "linear-gradient(180deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.24) 50%, rgba(255, 255, 255, 0.40) 100%)"
          : "linear-gradient(180deg, rgba(255, 255, 255, 0.38) 0%, rgba(255, 255, 255, 0.14) 50%, rgba(255, 255, 255, 0.26) 100%)",
        border: "1px solid rgba(255, 255, 255, 0.55)",
        backdropFilter: "blur(20px) saturate(180%)",
        WebkitBackdropFilter: "blur(20px) saturate(180%)",
        boxShadow:
          "inset 0 1px 2px rgba(255, 255, 255, 0.90), inset 0 -1px 2px rgba(255, 255, 255, 0.25), 0 4px 16px rgba(0, 0, 0, 0.06)",
      }
    : {
        background:
          "linear-gradient(180deg, rgba(255, 255, 255, 0.65) 0%, rgba(255, 255, 255, 0.22) 50%, rgba(255, 255, 255, 0.40) 100%)",
        border: "1px solid rgba(255, 255, 255, 0.65)",
        backdropFilter: "blur(20px) saturate(180%)",
        WebkitBackdropFilter: "blur(20px) saturate(180%)",
        boxShadow:
          "inset 0 1px 2px rgba(255, 255, 255, 0.95), inset 0 -1px 2px rgba(255, 255, 255, 0.25), 0 4px 16px rgba(0, 0, 0, 0.06)",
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
          className="pointer-events-none absolute inset-x-4 top-0 h-[1.5px] rounded-full"
          style={{
            background:
              "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.85) 20%, rgba(255,255,255,1) 50%, rgba(255,255,255,0.85) 80%, transparent 100%)",
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 bottom-0 h-[1px] rounded-full"
          style={{
            background:
              "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.45) 25%, rgba(255,255,255,0.7) 50%, rgba(255,255,255,0.45) 75%, transparent 100%)",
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
              className={`relative z-10 inline-flex h-[36px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3.5 text-[14px] leading-none text-[#000000] transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-4 ${
                active
                  ? "font-semibold"
                  : isDashboard
                    ? "font-medium hover:bg-white/25 focus-visible:outline-white"
                    : "font-medium hover:bg-white/40 focus-visible:outline-[#FF7A1A]"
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
                    background: "linear-gradient(180deg, #FDA963 0%, #FB923C 100%)",
                    boxShadow:
                      "inset 0 1px 1px rgba(255, 255, 255, 0.55), 0 2px 10px rgba(251, 146, 60, 0.35)",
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
