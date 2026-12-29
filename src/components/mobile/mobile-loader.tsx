"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./mobile-loader.module.css";

export function MobileLoader({ label = "Loading..." }: { label?: string }) {
  return (
    <div className={styles.wrap} role="status" aria-live="polite">
      <div className={styles.stage} aria-hidden="true">
        <span className={styles.halo} />
        <span className={styles.vortexOuter} />
        <span className={styles.vortexInner} />
        <span className={styles.horizon} />
        <span className={styles.photonRing} />
        <span className={styles.diskGlow} />
        <span className={styles.disk} />
      </div>
      <p className={styles.label}>{label}</p>
    </div>
  );
}

export function MobileLoadingBoundary({
  children,
  label = "Loading...",
}: {
  children: ReactNode;
  label?: string;
}) {
  const [overlayVisible, setOverlayVisible] = useState(true);
  const resolvedRef = useRef(false);

  const markReady = useCallback((node: HTMLSpanElement | null) => {
    if (!node || resolvedRef.current) return;
    resolvedRef.current = true;
    queueMicrotask(() => {
      setOverlayVisible(false);
    });
  }, []);

  useEffect(() => {
    if (!overlayVisible) return;
    const fallback = setTimeout(() => setOverlayVisible(false), 8000);
    return () => clearTimeout(fallback);
  }, [overlayVisible]);

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col">
      <AnimatePresence>
        {overlayVisible && (
          <motion.div
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <MobileLoader label={label} />
          </motion.div>
        )}
      </AnimatePresence>
      <Suspense fallback={null}>
        <span ref={markReady} hidden aria-hidden="true" />
        {children}
      </Suspense>
    </div>
  );
}
