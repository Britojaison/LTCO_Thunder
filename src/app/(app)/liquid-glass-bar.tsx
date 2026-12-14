"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const BEZEL_PX = 20;
const DISPLACEMENT_SCALE = 28;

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
  const rawId = useId();
  const filterId = `liquid-glass-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [mapUrl, setMapUrl] = useState("");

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

  return (
    <header
      ref={barRef}
      data-gsap-enter
      className={`app-header-surface relative flex h-14 items-center justify-between gap-2 rounded-full px-4 shadow-[0_14px_34px_rgba(0,0,0,0.45)] lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-4 lg:px-5 ${className}`}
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
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
        {mapUrl && (
          <div
            className="absolute inset-0"
            style={{ backdropFilter: `url(#${filterId})` }}
          />
        )}
        <div className="absolute inset-0 backdrop-blur-[3px] backdrop-saturate-[200%]" />
        <div
          className="absolute inset-0 rounded-full p-[1.25px]"
          style={{
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0.16) 24%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0.18) 76%, rgba(255,255,255,0.58) 100%)",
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
