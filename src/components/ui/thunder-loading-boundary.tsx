"use client";

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ThunderLoader, type ThunderLoaderProps } from "./thunder-loader";
import "./thunder-loading-boundary.css";

type LoadingBoundaryProps = Pick<ThunderLoaderProps, "className" | "message" | "variant"> & { children: ReactNode };

export function ThunderLoadingBoundary({ children, ...loaderProps }: LoadingBoundaryProps) {
  const previousHeight = useRef<number | null>(null);
  const [exitingHeight, setExitingHeight] = useState<number | null>(null);

  const trackFallback = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return;
    previousHeight.current = null;
    setExitingHeight(null);

    return () => {
      previousHeight.current = node.getBoundingClientRect().height;
    };
  }, []);

  const markReady = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return;
    const height = previousHeight.current;
    previousHeight.current = null;
    if (height && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setExitingHeight(height);
    }
  }, []);

  useEffect(() => {
    if (exitingHeight === null) return;
    const timer = window.setTimeout(() => setExitingHeight(null), 200);
    return () => window.clearTimeout(timer);
  }, [exitingHeight]);

  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      <Suspense fallback={<ThunderLoader {...loaderProps} animateExit={false} ref={trackFallback} />}>
        {children}
        <span hidden ref={markReady} />
      </Suspense>
      {exitingHeight !== null && (
        <ThunderLoader
          {...loaderProps}
          pending={false}
          animateExit={false}
          aria-hidden="true"
          data-thunder-complete
          className={`pointer-events-none absolute inset-x-0 top-0 z-10 ${loaderProps.className ?? ""}`}
          style={{ height: exitingHeight, minHeight: 0 }}
        />
      )}
    </div>
  );
}
