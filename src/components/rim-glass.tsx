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

/** Returns the outer radial dark-glass background and colored ambient shadow for a rim-lit card. */
export function rimGlassSurfaceStyle(palette: Pick<RimPalette, "deep" | "mid" | "glow">): CSSProperties {
  return {
    background: `radial-gradient(120% 100% at 72% 105%, ${palette.mid} 0%, ${palette.deep} 56%, #07080D 100%)`,
    boxShadow: `0 20px 44px -14px rgba(0, 0, 0, 0.55), 0 12px 30px -16px ${palette.glow}45`,
  };
}

/** Bottom-right aurora bloom, top-right diagonal light beam, micro-starlight, and frosted border overlays. */
export function RimGlassOverlays({ palette }: { palette: Pick<RimPalette, "glow" | "rim"> }) {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{
          background: [
            `radial-gradient(58% 70% at 68% 106%, ${palette.rim}cc 0%, ${palette.glow}80 28%, ${palette.glow}24 54%, transparent 78%)`,
            `radial-gradient(38% 42% at 84% -4%, ${palette.rim}52 0%, ${palette.glow}22 42%, transparent 74%)`,
          ].join(", "),
          boxShadow: `inset 0 1px 0 0 rgba(255, 255, 255, 0.14), inset 0 -10px 26px -8px ${palette.glow}55`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 right-8 h-56 w-28 rotate-[30deg] opacity-55 blur-xl"
        style={{
          background: `linear-gradient(180deg, ${palette.rim}99 0%, ${palette.glow}44 45%, transparent 100%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 right-14 h-44 w-10 rotate-[30deg] opacity-40 blur-md"
        style={{
          background: `linear-gradient(180deg, #ffffffaa 0%, ${palette.rim}55 48%, transparent 100%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-35"
        style={{
          backgroundImage: [
            "radial-gradient(1px 1px at 16% 24%, rgba(255,255,255,0.65), transparent)",
            "radial-gradient(1px 1px at 42% 18%, rgba(255,255,255,0.5), transparent)",
            "radial-gradient(1px 1px at 66% 32%, rgba(255,255,255,0.6), transparent)",
            "radial-gradient(1px 1px at 28% 58%, rgba(255,255,255,0.45), transparent)",
            "radial-gradient(1px 1px at 54% 46%, rgba(255,255,255,0.4), transparent)",
          ].join(", "),
          backgroundSize: "180px 140px",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] p-[1px]"
        style={{
          background: `linear-gradient(135deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.06) 36%, ${palette.glow}75 74%, ${palette.rim}d8 100%)`,
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
        }}
      />
    </>
  );
}
