"use client";

import { useRef, type CSSProperties, type ReactNode } from "react";

type TiltCardProps = {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  as?: "div" | "article";
  maxTilt?: number;
};

/**
 * Interactive 3D tilt card.
 * Respects reduced motion and skips touch pointers.
 */
export default function TiltCard({
  children,
  className = "",
  style,
  as = "div",
  maxTilt = 5,
}: TiltCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  const canTilt = () =>
    typeof window !== "undefined" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    window.matchMedia("(hover: hover)").matches;

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch" || !canTilt()) return;
    const el = cardRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const rotateY = (px - 0.5) * 2 * maxTilt;
    const rotateX = (0.5 - py) * 2 * maxTilt;

    el.style.transition = "transform 110ms ease-out, box-shadow 220ms ease";
    el.style.setProperty("--tilt-x", `${(px * 100).toFixed(1)}%`);
    el.style.setProperty("--tilt-y", `${(py * 100).toFixed(1)}%`);
    el.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale3d(1.01, 1.01, 1.01)`;
  };

  const reset = () => {
    const el = cardRef.current;
    if (el) {
      el.style.transition = "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 250ms ease";
      el.style.setProperty("--tilt-x", "78%");
      el.style.setProperty("--tilt-y", "18%");
      el.style.transform = "perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)";
    }
  };

  const Tag = as;

  return (
    <Tag
      ref={cardRef}
      onPointerMove={onPointerMove}
      onPointerLeave={reset}
      onPointerCancel={reset}
      className={`relative will-change-transform ${className}`}
      style={{ ...style, transformStyle: "preserve-3d" }}
    >
      {children}
    </Tag>
  );
}
