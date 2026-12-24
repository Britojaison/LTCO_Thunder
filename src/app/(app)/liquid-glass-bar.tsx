"use client";

import type { ReactNode } from "react";

export function LiquidGlassBar({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <header
      data-gsap-enter
      className={`relative flex min-h-[48px] flex-wrap items-center justify-between gap-2.5 bg-transparent px-1 py-1 lg:grid lg:min-h-[48px] lg:flex-nowrap lg:grid-cols-[1fr_auto_1fr] lg:gap-4 lg:px-0 lg:py-0 ${className}`}
    >
      {children}
    </header>
  );
}
