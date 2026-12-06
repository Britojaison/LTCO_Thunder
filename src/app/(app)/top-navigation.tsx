"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from "framer-motion";
import { NavIcon } from "./nav";

const links = [
  ["/influencers", "Influencers", "influencers"],
  ["/campaigns", "Campaigns", "campaigns"],
  ["/brands", "Brands", "brands"],
  ["/reports", "Reports", "reports"],
  ["/settings", "Settings", "settings"],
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
        <nav aria-label="Main navigation" className="flex min-h-9 min-w-0 items-center gap-1.5 whitespace-nowrap">
          {links.map(([href, label, icon]) => {
            const active = pathname === href || pathname?.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-label={label}
                title={label}
                aria-current={active ? "page" : undefined}
                className={`relative inline-flex h-10 shrink-0 items-center justify-center rounded-full whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#ff5a1f] ${
                  active
                    ? "px-4 text-white"
                    : "w-10 text-slate-900 hover:bg-white/60 hover:text-slate-950"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="thunder-navbar-active-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="app-navigation-selection absolute inset-0 z-0 rounded-full bg-[#ff5a1f] shadow-sm"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-2">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    <NavIcon name={icon} />
                  </span>
                  <AnimatePresence initial={false} mode="popLayout">
                    {active && (
                      <motion.span
                        key={label}
                        initial={{ opacity: 0, width: 0 }}
                        animate={{ opacity: 1, width: "auto" }}
                        exit={{ opacity: 0, width: 0 }}
                        transition={{ duration: 0.18, ease: "easeOut" }}
                        className="overflow-hidden whitespace-nowrap"
                      >
                        {label}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
              </Link>
            );
          })}
        </nav>
      </LayoutGroup>
    </MotionConfig>
  );
}
