"use client";

import type { ReactNode } from "react";
import { MotionConfig } from "framer-motion";

export function MotionShell({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
