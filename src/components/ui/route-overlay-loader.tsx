"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import gsap from "gsap";

interface RouteOverlayLoaderProps {
  isVisible: boolean;
  progress: number;
  stage?: string;
  autoCreep?: boolean;
}

export function RouteOverlayLoader({
  isVisible,
  progress,
  stage = "Loading Thunder...",
  autoCreep = false,
}: RouteOverlayLoaderProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [creepProgress, setCreepProgress] = useState(progress);

  useEffect(() => {
    if (!autoCreep || !isVisible) return;
    const steps = [
      { delay: 180, value: 35 },
      { delay: 500, value: 60 },
      { delay: 1000, value: 80 },
    ];
    const timers = steps.map((s) =>
      window.setTimeout(() => {
        setCreepProgress((prev) => Math.max(prev, s.value));
      }, s.delay),
    );
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [autoCreep, isVisible]);

  const effectiveProgress = autoCreep ? Math.max(progress, creepProgress) : progress;
  const clamped = Math.min(100, Math.max(0, Math.round(effectiveProgress)));

  useEffect(() => {
    if (!barRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      barRef.current.style.width = `${clamped}%`;
      return;
    }

    const tween = gsap.to(barRef.current, {
      width: `${clamped}%`,
      duration: 0.35,
      ease: "power2.out",
      overwrite: "auto",
    });

    return () => {
      tween.kill();
    };
  }, [clamped]);

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          <div className="flex w-64 flex-col items-center gap-4 text-center">
            <Image
              src="/icons8-thunder-50.png"
              alt=""
              width={50}
              height={50}
              unoptimized
              loading="eager"
              className="thunder-logo-breathe block shrink-0 object-contain"
            />

            <div
              role="progressbar"
              aria-label={stage}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={clamped}
              className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
            >
              <div
                ref={barRef}
                style={{ width: `${clamped}%` }}
                className="h-full rounded-full bg-[#ff5a1f]"
              />
            </div>

            <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <span>{stage}</span>
              <span className="tabular-nums text-[#ff5a1f]">{clamped}%</span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
