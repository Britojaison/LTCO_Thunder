"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Loader from "./Loader";

const INITIAL_MIN_MS = 1100;
const ROUTE_MIN_MS = 650;
const FADE_MS = 280;
const SAFETY_TIMEOUT_MS = 5000;

/**
 * Displays the full-screen Loader on initial page load and during client-side
 * route navigation, holding briefly so the lens-flare animation is visible.
 */
export function NavigationLoader() {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(true);
  const [fading, setFading] = useState(false);

  const shownAtRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const minHoldRef = useRef(INITIAL_MIN_MS);
  const prevPathRef = useRef(pathname);

  const clearTimers = () => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (unmountTimerRef.current) window.clearTimeout(unmountTimerRef.current);
    if (safetyTimerRef.current) window.clearTimeout(safetyTimerRef.current);
    hideTimerRef.current = null;
    unmountTimerRef.current = null;
    safetyTimerRef.current = null;
  };

  const scheduleHide = () => {
    clearTimers();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const elapsed = performance.now() - shownAtRef.current;
    const waitMs = reduceMotion ? 0 : Math.max(0, minHoldRef.current - elapsed);

    hideTimerRef.current = window.setTimeout(() => {
      setFading(true);
      unmountTimerRef.current = window.setTimeout(() => {
        setMounted(false);
        setFading(false);
      }, reduceMotion ? 0 : FADE_MS);
    }, waitMs);
  };

  const showLoader = (minHoldMs: number) => {
    clearTimers();
    minHoldRef.current = minHoldMs;
    shownAtRef.current = performance.now();
    setFading(false);
    setMounted(true);

    safetyTimerRef.current = window.setTimeout(() => {
      scheduleHide();
    }, SAFETY_TIMEOUT_MS);
  };

  // Initial page load reveal.
  useEffect(() => {
    shownAtRef.current = performance.now();
    scheduleHide();
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hide loader once Next.js finishes transitioning to the new pathname.
  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      scheduleHide();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Show loader when clicking internal navigation links.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith("/api/") || url.pathname.endsWith("/export")) return;
      if (url.pathname === window.location.pathname) return;

      showLoader(ROUTE_MIN_MS);
    };

    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 z-[10000] transition-opacity duration-[280ms] ease-out ${
        fading ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <Loader />
    </div>
  );
}
