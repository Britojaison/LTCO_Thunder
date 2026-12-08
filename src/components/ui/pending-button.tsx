"use client";

import type { ComponentProps } from "react";
import { motion, type HTMLMotionProps } from "framer-motion";
import { ThunderLoader } from "./thunder-loader";

type PendingButtonProps = Omit<
  ComponentProps<"button">,
  "onAnimationStart" | "onDrag" | "onDragEnd" | "onDragStart"
> & { pending: boolean };

export function PendingButton({ pending, children, disabled, ...props }: PendingButtonProps) {
  const isDisabled = Boolean(disabled || pending);
  return (
    <motion.button
      {...(props as HTMLMotionProps<"button">)}
      disabled={isDisabled}
      aria-busy={pending || undefined}
      whileTap={isDisabled ? undefined : { scale: 0.98 }}
      transition={{ duration: 0.1 }}
    >
      <span className="relative inline-grid align-middle">
        <span className={`inline-flex items-center ${pending ? "opacity-0" : ""}`}>{children}</span>
        {pending && (
          <span className="pointer-events-none absolute inset-0 grid place-items-center">
            <ThunderLoader
              variant="inline"
              logoSize={16}
              showProgress={false}
              showText={false}
              aria-hidden="true"
              className="[.text-white_&]:bg-white"
            />
          </span>
        )}
      </span>
    </motion.button>
  );
}
