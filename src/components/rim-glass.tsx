import type { CSSProperties } from "react";

export type RimPalette = {
  deep: string;
  mid: string;
  main: string;
  secondary: string;
  accent: string;
  glow: string;
  rim: string;
};

/**
 * Returns a translucent white glass surface with layered radial glows
 * (top-left crisp white, top-right primary glow, bottom-center secondary glow)
 * and soft neutral + ambient glass depth shadows.
 */
export function rimGlassSurfaceStyle(palette: Pick<RimPalette, "deep" | "mid" | "glow" | "rim">): CSSProperties {
  return {
    backgroundColor: "rgba(255, 255, 255, 0.78)",
    backgroundImage: [
      `radial-gradient(62% 66% at 94% 6%, ${palette.glow}66 0%, ${palette.mid}aa 38%, transparent 74%)`,
      `radial-gradient(70% 58% at 54% 106%, ${palette.rim}44 0%, ${palette.glow}2e 40%, transparent 76%)`,
      `radial-gradient(55% 55% at 10% 10%, rgba(255, 255, 255, 0.96) 0%, rgba(255, 255, 255, 0.72) 65%, transparent 100%)`,
    ].join(", "),
    backdropFilter: "blur(20px) saturate(140%)",
    WebkitBackdropFilter: "blur(20px) saturate(140%)",
    border: `1px solid ${palette.glow}55`,
    boxShadow: [
      "0 1px 3px rgba(24, 24, 27, 0.05)",
      `0 8px 20px -10px ${palette.glow}35`,
      "0 14px 32px -16px rgba(24, 24, 27, 0.08)",
    ].join(", "),
  };
}

/** Reflective inner glass edge, diagonal light sheen, and dynamic pointer-tracked specular highlight. */
export function RimGlassOverlays({ palette }: { palette: Pick<RimPalette, "glow" | "rim"> }) {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{
          boxShadow: `inset 0 1.5px 0 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 0 ${palette.rim}44, inset 0 0 0 1px rgba(255, 255, 255, 0.35)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-200 group-hover:opacity-100"
        style={{
          background:
            "radial-gradient(46% 46% at var(--tilt-x, 78%) var(--tilt-y, 18%), rgba(255, 255, 255, 0.7) 0%, rgba(255, 255, 255, 0.12) 48%, transparent 75%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 right-8 h-52 w-24 rotate-[30deg] opacity-35 blur-xl"
        style={{
          background: `linear-gradient(180deg, rgba(255, 255, 255, 0.9) 0%, ${palette.glow}40 48%, transparent 100%)`,
        }}
      />
    </>
  );
}
