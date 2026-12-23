"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const BEZEL_PX = 24;
const DISPLACEMENT_SCALE = 36;

/**
 * Generates a convex-lens SDF pill bevel normal map for SVG feDisplacementMap.
 * Samples inward toward the pill interior so rounded corners and edges bend
 * background elements cleanly without edge clamping streaks.
 */
function buildPillBevelMap(width: number, height: number): string {
  const w = Math.max(64, Math.min(1600, Math.round(width)));
  const h = Math.max(24, Math.min(200, Math.round(height)));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const r = h / 2;
  const cxL = r;
  const cxR = w - r;
  const bezel = Math.min(BEZEL_PX, r * 0.75);
  const maxDisp = DISPLACEMENT_SCALE / 2;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    const dy = py - r;
    for (let x = 0; x < w; x++) {
      const px = x + 0.5;
      const cx = px < cxL ? cxL : px > cxR ? cxR : px;
      const dx = px - cx;
      const dist = Math.hypot(dx, dy);
      const edgeDist = r - dist;
      const idx = (y * w + x) * 4;

      if (edgeDist > 0 && edgeDist < bezel && dist > 0.001) {
        // Convex glass rim profile: zero slope at inner bevel boundary, accelerating smoothly to the edge.
        const u = 1 - edgeDist / bezel;
        const strength = 1 - Math.sqrt(Math.max(0, 1 - u * u));
        let dispX = -maxDisp * strength * (dx / dist);
        let dispY = -maxDisp * strength * (dy / dist);

        // Keep sampled coordinates strictly inside the element box.
        const maxRight = Math.max(0, w - 1 - px);
        const maxLeft = Math.max(0, px - 1);
        const maxDown = Math.max(0, h - 1 - py);
        const maxUp = Math.max(0, py - 1);
        dispX = Math.max(-maxLeft, Math.min(maxRight, dispX));
        dispY = Math.max(-maxUp, Math.min(maxDown, dispY));

        data[idx] = Math.round(128 + (dispX / maxDisp) * 127);
        data[idx + 1] = Math.round(128 + (dispY / maxDisp) * 127);
      } else {
        data[idx] = 128;
        data[idx + 1] = 128;
      }
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export function LiquidGlassBar({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const barRef = useRef<HTMLElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const filterId = `liquid-glass-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [mapUrl, setMapUrl] = useState("");
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setMapUrl(buildPillBevelMap(rect.width, rect.height));
      }
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = barRef.current;
    const sheen = sheenRef.current;
    if (!el || !sheen) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const rect = el.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        sheen.style.setProperty("--lg-x", `${x.toFixed(2)}%`);
        sheen.style.setProperty("--lg-y", `${y.toFixed(2)}%`);
        sheen.style.opacity = "1";
      });
    };

    const onPointerLeave = () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      sheen.style.opacity = "0";
    };

    el.addEventListener("pointermove", onPointerMove, { passive: true });
    el.addEventListener("pointerleave", onPointerLeave, { passive: true });
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <header
      ref={barRef}
      data-gsap-enter
      className={`app-header-surface relative flex min-h-14 flex-wrap items-center justify-between gap-2 rounded-3xl bg-transparent px-4 py-2 shadow-[0_14px_34px_-10px_rgba(24,24,27,0.16),0_3px_10px_rgba(24,24,27,0.06)] lg:grid lg:h-14 lg:flex-nowrap lg:grid-cols-[1fr_auto_1fr] lg:gap-4 lg:rounded-full lg:px-5 lg:py-0 ${className}`}
    >
      {mapUrl && (
        <svg aria-hidden="true" className="pointer-events-none absolute h-0 w-0 overflow-hidden">
          <defs>
            <filter id={filterId} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feImage href={mapUrl} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="dispMap" />
              <feDisplacementMap in="SourceGraphic" in2="dispMap" scale={DISPLACEMENT_SCALE} xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </defs>
        </svg>
      )}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl lg:rounded-full">
        {/* Background optical refraction & light frost layer (isolated from foreground text/icons) */}
        <div
          className="absolute inset-0 backdrop-blur-[5px] backdrop-saturate-[165%]"
          style={
            mapUrl
              ? { backdropFilter: `url(#${filterId}) blur(4px) saturate(165%)` }
              : undefined
          }
        />
        {/* Ultra-sheer optical glass tint so scrolling cards & photos remain clearly visible */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.08) 45%, rgba(255,255,255,0.04) 70%, rgba(255,255,255,0.22) 100%)",
            boxShadow:
              "inset 0 1.5px 0 rgba(255,255,255,0.95), inset 0 -1.5px 0 rgba(255,255,255,0.72), inset 0 0 0 1px rgba(255,255,255,0.38)",
          }}
        />
        {/* Strong refined upper-edge specular highlight */}
        <div
          className="absolute inset-x-5 top-0 h-[1.5px] rounded-full"
          style={{
            background:
              "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.92) 18%, rgba(255,255,255,1) 50%, rgba(255,255,255,0.92) 82%, transparent 100%)",
          }}
        />
        {/* Soft secondary bottom-edge specular reflection */}
        <div
          className="absolute inset-x-8 bottom-0 h-[1px] rounded-full"
          style={{
            background:
              "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.7) 25%, rgba(255,255,255,0.9) 50%, rgba(255,255,255,0.7) 75%, transparent 100%)",
          }}
        />
        {/* Cursor-responsive specular sheen */}
        <div
          ref={sheenRef}
          className="absolute inset-0 opacity-0 transition-opacity duration-300"
          style={{
            background:
              "radial-gradient(220px circle at var(--lg-x, 50%) var(--lg-y, 20%), rgba(255,255,255,0.52) 0%, rgba(255,255,255,0.14) 45%, transparent 72%)",
          }}
        />
        {/* Thin inner reflective rim simulating curved glass thickness */}
        <div
          className="absolute inset-0 rounded-3xl p-[1.5px] lg:rounded-full"
          style={{
            background:
              "linear-gradient(145deg, rgba(255,255,255,0.98) 0%, rgba(255,255,255,0.28) 24%, rgba(24,24,27,0.12) 50%, rgba(255,255,255,0.28) 76%, rgba(255,255,255,0.94) 100%)",
            WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
            WebkitMaskComposite: "xor",
            mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
            maskComposite: "exclude",
          }}
        />
      </div>
      {children}
    </header>
  );
}
