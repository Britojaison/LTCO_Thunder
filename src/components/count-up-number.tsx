"use client";

import { useEffect, useRef } from "react";
import { inr } from "@/lib/format";

type CountUpDdProps = {
  value: number | null;
  display: string;
  format?: "integer" | "inr" | "percent";
  className?: string;
  durationMs?: number;
};

function formatStep(n: number, format: "integer" | "inr" | "percent"): string {
  const rounded = Math.round(n);
  if (format === "inr") return inr(rounded);
  if (format === "percent") return `${rounded}%`;
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(rounded);
}

/**
 * Renders a `<dd>` that animates smoothly from 0 to `value` on mount/reload
 * while preserving the exact `display` text in SSR HTML.
 */
export function CountUpDd({
  value,
  display,
  format = "integer",
  className = "",
  durationMs = 1800,
}: CountUpDdProps) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (value === null || !Number.isFinite(value) || value === 0) {
      el.textContent = display;
      return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.textContent = display;
      return;
    }

    let rafId = 0;
    const start = performance.now();
    el.textContent = formatStep(0, format);

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      // Ease-out cubic: steady readable count-up with a smooth settle at the target.
      const eased = 1 - Math.pow(1 - t, 3);
      if (t >= 1) {
        el.textContent = display;
        return;
      }
      el.textContent = formatStep(value * eased, format);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [value, display, format, durationMs]);

  return (
    <dd ref={ref} className={className}>
      {display}
    </dd>
  );
}
