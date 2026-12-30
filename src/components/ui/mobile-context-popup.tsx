"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

export function MobileContextPopupShell({
  open,
  ariaLabel,
  contentKey,
  onClose,
  children,
}: {
  open: boolean;
  ariaLabel: string;
  contentKey: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  useEffect(() => {
    if (!open) return;
    const scrollY = window.scrollY;
    const prevPosition = document.body.style.position;
    const prevTop = document.body.style.top;
    const prevLeft = document.body.style.left;
    const prevRight = document.body.style.right;
    const prevOverflow = document.body.style.overflow;

    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.position = prevPosition;
      document.body.style.top = prevTop;
      document.body.style.left = prevLeft;
      document.body.style.right = prevRight;
      document.body.style.overflow = prevOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [open, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  const duration = prefersReducedMotion ? 0 : 0.2;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="mobile-context-popup-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration }}
          onClick={onClose}
          className="fixed inset-0 z-[1250] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[6px] md:hidden"
        >
          <motion.div
            key={contentKey}
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            initial={prefersReducedMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0, scale: 1 } : { opacity: 0, scale: 0.92 }}
            transition={{ duration, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="w-[85vw] max-w-[340px] overflow-hidden rounded-[24px] border border-white/75 bg-white/88 font-sans text-[#18181B] shadow-[0_20px_50px_rgba(15,23,42,0.18)] backdrop-blur-xl"
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
