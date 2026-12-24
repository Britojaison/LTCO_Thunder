"use client";

import { useEffect, useState, type ReactNode } from "react";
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

function NavIcon({ href }: { href: NavHref }): ReactNode {
  const props = {
    className: "h-[18px] w-[18px] shrink-0 transition-colors duration-200 motion-reduce:transition-none",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (href) {
    case "/dashboard":
      return (
        <svg {...props}>
          <rect width="7" height="9" x="3" y="3" rx="1" />
          <rect width="7" height="5" x="14" y="3" rx="1" />
          <rect width="7" height="9" x="14" y="12" rx="1" />
          <rect width="7" height="5" x="3" y="16" rx="1" />
        </svg>
      );
    case "/campaigns":
      return (
        <svg {...props}>
          <path d="m3 11 18-5v12L3 14v-3z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      );
    case "/calendar":
      return (
        <svg {...props}>
          <path d="M8 2v4" />
          <path d="M16 2v4" />
          <rect width="18" height="18" x="3" y="4" rx="2" />
          <path d="M3 10h18" />
          <path d="M8 14h.01" />
          <path d="M12 14h.01" />
          <path d="M16 14h.01" />
          <path d="M8 18h.01" />
          <path d="M12 18h.01" />
          <path d="M16 18h.01" />
        </svg>
      );
    case "/influencers":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "/brands":
      return (
        <svg {...props}>
          <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
          <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
          <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
          <path d="M10 6h4" />
          <path d="M10 10h4" />
          <path d="M10 14h4" />
          <path d="M10 18h4" />
        </svg>
      );
    case "/reels":
      return (
        <svg {...props}>
          <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
          <path d="m6.2 5.3 3.1 3.9" />
          <path d="m12.4 3.4 3.1 4" />
          <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        </svg>
      );
    case "/reports":
      return (
        <svg {...props}>
          <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
          <path d="M14 2v4a2 2 0 0 0 2 2h4" />
          <path d="M10 9H8" />
          <path d="M16 13H8" />
          <path d="M16 17H8" />
        </svg>
      );
  }
}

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
      style={{ color: "#1C1917" }}
      className={`flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A] ${
        isDashboard
          ? "border-white/25 bg-white/20 backdrop-blur-[20px] hover:bg-white/30"
          : active
            ? "border-[#FF7A1A]/25 bg-[#FFE8D5]"
            : "border-white/90 bg-white/65 backdrop-blur-[20px] hover:bg-white/90"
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
        style={dockStyle}
        className="relative inline-flex min-h-[46px] items-center justify-center gap-0.5 overflow-hidden rounded-full p-[4px]"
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
              style={{ color: "#1C1917" }}
              className={`relative z-10 inline-flex shrink-0 items-center justify-center gap-[7px] whitespace-nowrap rounded-full px-2.5 py-2 text-[14px] leading-none transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-3 ${
                active
                  ? "font-semibold"
                  : isDashboard
                    ? "font-medium hover:bg-white/20 focus-visible:outline-white"
                    : "font-medium hover:bg-white/35 focus-visible:outline-[#FF7A1A]"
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
                  style={
                    isDashboard
                      ? {
                          background:
                            "linear-gradient(180deg, rgba(255,255,255,0.96) 0%, #FFFCF6 100%)",
                          boxShadow:
                            "inset 0 1px 1px rgba(255, 255, 255, 0.95), 0 2px 8px rgba(0, 0, 0, 0.08)",
                        }
                      : {
                          background:
                            "linear-gradient(180deg, #FFF5EC 0%, #FFE8D5 100%)",
                          boxShadow:
                            "inset 0 1px 1px rgba(255, 255, 255, 0.85), 0 1px 6px rgba(185, 84, 12, 0.10)",
                        }
                  }
                  className="absolute inset-0 -z-10 rounded-full"
                />
              )}
              <NavIcon href={href} />
              <span className="relative z-10">{label}</span>
            </Link>
          );
        })}
      </nav>
    </LayoutGroup>
  );
}
