"use client";

import Image from "next/image";
import { ViewTransition, type ComponentProps } from "react";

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
    : `mx-auto flex w-full flex-1 flex-col items-center justify-center bg-white text-center ${variant === "fullscreen" ? "min-h-dvh" : "thunder-loader-page"}`;
  const hasMeasuredProgress = progress !== undefined && Number.isFinite(progress);
  const measuredPct = hasMeasuredProgress ? Math.round(Math.max(0, Math.min(100, progress))) : undefined;

  const loader = (
    <span {...props} role="status" aria-live="polite" className={`${layout} ${className}`}>
      <span className="flex max-w-full flex-col items-center gap-5 text-center">
        <Image
          src="/icons8-thunder-50.png"
          alt=""
          width={logoSize}
          height={logoSize}
          unoptimized
          loading="eager"
          className={`block shrink-0 object-contain ${pending ? "thunder-logo-breathe" : ""}`}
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
                className="block h-full rounded-full bg-[#ff5a1f] transition-[width] duration-200 ease-out motion-reduce:transition-none"
                style={{ width: `${measuredPct}%` }}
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
        <span className={showText ? "text-xs font-medium tracking-tight text-[#89909C]" : "sr-only"}>
          {message}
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
