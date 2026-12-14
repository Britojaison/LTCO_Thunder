"use client";

import { AnimatePresence, motion } from "framer-motion";
import Loader from "@/components/Loader";

interface RouteOverlayLoaderProps {
  isVisible: boolean;
  progress?: number;
  stage?: string;
  autoCreep?: boolean;
}

export function RouteOverlayLoader({ isVisible }: RouteOverlayLoaderProps) {
  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[9999]"
        >
          <Loader />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
