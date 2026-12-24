"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Loader from "./Loader";

const PENDING_THRESHOLD_MS = 80;
const FADE_MS = 150;
const SAFETY_TIMEOUT_MS = 10000;

/**
 * Displays the Thunder Loader promptly when client-side route navigation is pending
 * (> 80ms), keeping it strictly below the persistent navbar on authenticated pages
 * and hiding immediately once the destination route renders.
 */
export function NavigationLoader() {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [fading, setFading] = useState(false);
  const [contained, setContained] = useState(true);

  const pendingTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const prevPathRef = useRef(pathname);

  const clearTimers = () => {
    if (pendingTimerRef.current) window.clearTimeout(pendingTimerRef.current);
    if (unmountTimerRef.current) window.clearTimeout(unmountTimerRef.current);
    if (safetyTimerRef.current) window.clearTimeout(safetyTimerRef.current);
    pendingTimerRef.current = null;
    unmountTimerRef.current = null;
    safetyTimerRef.current = null;
  };

  const hideNow = () => {
    clearTimers();
    setMounted((isMounted) => {
      if (!isMounted) return false;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduceMotion) {
        setFading(false);
        return false;
      }
      setFading(true);
      unmountTimerRef.current = window.setTimeout(() => {
        setMounted(false);
        setFading(false);
      }, FADE_MS);
      return true;
    });
  };

  // Hide loader immediately once Next.js finishes transitioning to the new pathname.
  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      hideNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Show loader promptly when clicking internal navigation links; cancel on popstate.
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

      const inAppShell = Boolean(document.querySelector('[data-persistent-app-shell="true"]'));
      const nonAppDestination = /^\/(login|onboarding|invite|register|print|forgot-password)(\/|$)/.test(
        url.pathname,
      );
      const useContained = inAppShell && !nonAppDestination;

      clearTimers();
      setContained(useContained);

      pendingTimerRef.current = window.setTimeout(() => {
        setFading(false);
        setMounted(true);
        safetyTimerRef.current = window.setTimeout(() => {
          hideNow();
        }, SAFETY_TIMEOUT_MS);
      }, PENDING_THRESHOLD_MS);
    };

    const onPopState = () => {
      hideNow();
    };

    document.addEventListener("click", onClick);
    window.addEventListener("popstate", onPopState);
    return () => {
      clearTimers();
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onPopState);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!mounted) return null;

  return (
    <div
      className={`${
        contained ? "fixed top-[84px] inset-x-0 bottom-0 z-[900]" : "fixed inset-0 z-[10000]"
      } transition-opacity duration-150 ease-out ${
        fading ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <Loader contained={contained} />
    </div>
  );
}
