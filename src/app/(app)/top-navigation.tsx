"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGroup, motion, MotionConfig } from "framer-motion";

const links = [
  ["/influencers", "Influencers"],
  ["/campaigns", "Campaigns"],
  ["/brands", "Brands"],
  ["/reports", "Reports"],
  ["/settings", "Settings"],
] as const;

export function TopNavigation() {
  return <NavigationLinks pathname={usePathname()} />;
}

export function TopNavigationFallback() {
  return <NavigationLinks />;
}

function NavigationLinks({ pathname }: { pathname?: string }) {
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id="thunder-top-nav">
        <nav aria-label="Main navigation" className="flex min-h-9 min-w-0 items-center gap-1.5 rounded-full">
          {links.map(([href, label]) => {
            const active = pathname === href || pathname?.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`relative inline-flex h-9 shrink-0 items-center rounded-full px-4 py-1.5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#ff5a1f] ${
                  active
                    ? "text-white"
                    : "text-slate-800 hover:bg-white/50 hover:text-slate-950"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="thunder-navbar-active-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="app-navigation-selection absolute inset-0 z-0 rounded-full bg-[#ff5a1f] shadow-sm"
                  />
                )}
                <span className="relative z-10">{label}</span>
              </Link>
            );
          })}
        </nav>
      </LayoutGroup>
    </MotionConfig>
  );
}
