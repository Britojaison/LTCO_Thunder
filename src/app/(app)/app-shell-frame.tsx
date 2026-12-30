"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { MobileBottomNav } from "./mobile-bottom-nav";

const contentWidth = "mx-auto w-full max-w-[1664px] px-4 md:px-[34px]";
const SCROLL_THRESHOLD = 6;
const TOP_VISIBLE_OFFSET = 16;

export function AppShellFrame({
  header,
  children,
}: {
  header: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isDashboard = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");
  const [headerVisible, setHeaderVisible] = useState(true);
  const lastScrollY = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mobileQuery = window.matchMedia("(max-width: 1023px)");
    lastScrollY.current = Math.max(0, window.scrollY);

    const onScroll = () => {
      if (!mobileQuery.matches) {
        setHeaderVisible(true);
        return;
      }
      const currentY = Math.max(0, window.scrollY);
      if (currentY <= TOP_VISIBLE_OFFSET) {
        setHeaderVisible(true);
        lastScrollY.current = currentY;
        return;
      }
      const delta = currentY - lastScrollY.current;
      if (Math.abs(delta) < SCROLL_THRESHOLD) return;
      setHeaderVisible(delta < 0);
      lastScrollY.current = currentY;
    };

    const onMediaChange = () => {
      if (!mobileQuery.matches) setHeaderVisible(true);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    mobileQuery.addEventListener("change", onMediaChange);
    return () => {
      window.removeEventListener("scroll", onScroll);
      mobileQuery.removeEventListener("change", onMediaChange);
    };
  }, []);

  return (
    <>
      {isDashboard && (
        <div
          aria-hidden="true"
          className="dashboard-hero-mesh pointer-events-none absolute inset-x-0 top-0 z-0 h-[280px] lg:h-[620px]"
        >
          <div className="dashboard-hero-dots absolute inset-0" />
        </div>
      )}
      <div
        data-persistent-app-shell="true"
        className={`app-topbar sticky top-0 z-[1000] pt-[max(12px,env(safe-area-inset-top))] transition-transform duration-[230ms] ease-out motion-reduce:transition-none lg:translate-y-0 lg:pt-6 lg:transition-none ${
          headerVisible
            ? "translate-y-0"
            : "-translate-y-full pointer-events-none lg:pointer-events-auto"
        } ${contentWidth}`}
      >
        {header}
      </div>
      <div
        id="dashboard-greeting-slot"
        className={isDashboard ? `relative z-20 mt-2 pb-1 lg:mt-8 lg:pb-4 ${contentWidth}` : "hidden"}
      />
      <main
        className={`app-main relative z-10 flex flex-1 flex-col overflow-x-clip pb-[calc(92px+env(safe-area-inset-bottom))] lg:bg-transparent lg:pb-10 ${
          isDashboard ? "mt-3 bg-transparent pt-0 lg:mt-4" : "bg-[#F6F7F8] pt-4 lg:pt-6"
        } ${contentWidth}`}
      >
        {children}
      </main>
      <MobileBottomNav />
      <KeyboardShortcuts />
    </>
  );
}
