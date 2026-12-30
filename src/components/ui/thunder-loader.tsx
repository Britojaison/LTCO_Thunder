"use client";

import Image from "next/image";
import { useEffect, useRef, useState, ViewTransition, type ComponentProps } from "react";
import { gsap } from "gsap";

export type ThunderLoaderProps = Omit<ComponentProps<"span">, "children"> & {
  variant?: "fullscreen" | "page" | "inline";
  message?: string;
  logoSize?: number;
  showProgress?: boolean;
  showText?: boolean;
  progress?: number;
  pending?: boolean;
  animateExit?: boolean;
};

export function ThunderLoader({
  variant = "page",
  message = "Loading Thunder...",
  logoSize = 50,
  showProgress = true,
  showText = true,
  progress,
  pending = true,
  animateExit = true,
  className = "",
  ...props
}: ThunderLoaderProps) {
  const inline = variant === "inline";
  const layout = inline
    ? "inline-grid shrink-0 place-items-center align-middle"
    : `mx-auto flex w-full flex-1 flex-col items-center justify-center bg-transparent text-center ${variant === "fullscreen" ? "min-h-dvh" : "thunder-loader-page"}`;
  const hasMeasuredProgress = progress !== undefined && Number.isFinite(progress);
  const measuredPct = hasMeasuredProgress ? Math.round(Math.max(0, Math.min(100, progress))) : undefined;
  const [initialPct] = useState(() => measuredPct ?? 0);
  const barRef = useRef<HTMLSpanElement | null>(null);
  const pctRef = useRef<HTMLSpanElement | null>(null);
  const tweenState = useRef({ value: initialPct });

  useEffect(() => {
    if (!hasMeasuredProgress || measuredPct === undefined) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      tweenState.current.value = measuredPct;
      if (barRef.current) barRef.current.style.width = `${measuredPct}%`;
      if (pctRef.current) pctRef.current.textContent = `${measuredPct}%`;
      return;
    }

    const ctx = gsap.context(() => {
      gsap.to(tweenState.current, {
        value: measuredPct,
        duration: 0.28,
        ease: "power2.out",
        onUpdate: () => {
          const rounded = Math.round(tweenState.current.value);
          if (barRef.current) barRef.current.style.width = `${tweenState.current.value}%`;
          if (pctRef.current) pctRef.current.textContent = `${rounded}%`;
        },
      });
    });

    return () => ctx.revert();
  }, [hasMeasuredProgress, measuredPct]);

  const loader = (
    <span {...props} role="status" aria-live="polite" className={`${layout} ${className}`}>
      <span className="flex max-w-full flex-col items-center gap-5 text-center">
        <Image
          src="/Logo.png"
          alt=""
          width={logoSize}
          height={logoSize}
          unoptimized
          loading="eager"
          className={`block shrink-0 object-contain mix-blend-multiply ${pending ? "thunder-logo-breathe" : ""}`}
        />
        {showProgress && (
          <span
            role="progressbar"
            aria-label={message}
            aria-valuemin={hasMeasuredProgress ? 0 : undefined}
            aria-valuemax={hasMeasuredProgress ? 100 : undefined}
            aria-valuenow={measuredPct}
            className="block h-[3px] w-[100px] max-w-full overflow-hidden rounded-full bg-[#EDF1F5]"
          >
            {hasMeasuredProgress ? (
              <span
                ref={barRef}
                className="block h-full rounded-full bg-[#ff5a1f]"
                style={{ width: `${initialPct}%` }}
              />
            ) : (
              <span
                className={`block h-full rounded-full bg-[#ff5a1f] ${
                  pending ? "w-[40%] thunder-progress-indeterminate" : "w-full"
                }`}
              />
            )}
          </span>
        )}
        <span className={showText ? "sr-only lg:not-sr-only lg:text-xs lg:font-medium lg:tracking-tight lg:text-[#89909C]" : "sr-only"}>
          {message}
          {hasMeasuredProgress && showText && (
            <span ref={pctRef} aria-hidden="true" className="ml-1.5 inline-block tabular-nums">
              {measuredPct}%
            </span>
          )}
        </span>
      </span>
    </span>
  );

  return animateExit ? (
    <ViewTransition default="none" exit="thunder-loader-exit">
      {loader}
    </ViewTransition>
  ) : loader;
}
