"use client";

import { AnimatePresence, motion } from "framer-motion";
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
  const isFullscreen = variant === "fullscreen";
  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className={isFullscreen ? "fixed inset-0 z-[9999]" : "fixed top-[84px] inset-x-0 bottom-0 z-[900]"}
        >
          <Loader contained={!isFullscreen} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
