"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Loader from "@/components/Loader";

interface RouteOverlayLoaderProps {
  isVisible: boolean;
  variant?: "fullscreen" | "inline";
  opaqueInline?: boolean;
  progress?: number;
  stage?: string;
  autoCreep?: boolean;
}

export function RouteOverlayLoader({
  isVisible,
  variant = "inline",
}: RouteOverlayLoaderProps) {
  const prefersReducedMotion = useReducedMotion();
  const isFullscreen = variant === "fullscreen";

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: "easeOut" }}
          className={
            isFullscreen
              ? "fixed inset-0 z-[9999]"
              : "fixed inset-x-0 top-[calc(64px+env(safe-area-inset-top,0px))] bottom-[calc(76px+env(safe-area-inset-bottom,0px))] z-[900] lg:top-[84px] lg:bottom-0"
          }
        >
          <Loader contained={!isFullscreen} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
