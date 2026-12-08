"use client";

import { useState, type ReactNode, type Ref } from "react";
import { motion } from "framer-motion";

export function CriteriaDisclosure({ title, count, countLabel, children, detailsRef }: {
  title: string;
  count?: string | number;
  countLabel?: string;
  children: ReactNode;
  detailsRef?: Ref<HTMLDetailsElement>;
}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <details
      ref={detailsRef}
      className="group/criteria"
      onToggle={(e) => setIsOpen(e.currentTarget.open)}
    >
      <summary className="group flex w-full cursor-pointer list-none items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 pb-1.5 text-left [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2 text-xs font-semibold text-slate-700 group-hover:text-slate-900">
          {title}
          {count !== undefined && (
            <span className="rounded-full bg-[#ff5a1f]/10 px-1.5 py-0.5 text-[11px] font-medium text-[#ff5a1f]" aria-label={countLabel}>
              {count}
            </span>
          )}
        </span>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 group-open/criteria:rotate-180 motion-reduce:transition-none">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <motion.div
        initial={false}
        animate={isOpen ? { opacity: 1, y: 0 } : { opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="space-y-3.5 pt-2"
      >
        {children}
      </motion.div>
    </details>
  );
}
