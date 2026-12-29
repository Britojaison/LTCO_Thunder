import type { RimPalette } from "@/components/rim-glass";

export const CAMPAIGN_CARD_COLOR_KEYS = [
  "white",
  "emerald",
  "blue",
  "violet",
  "amber",
  "gold",
  "rose",
] as const;

export type CampaignCardColorKey = (typeof CAMPAIGN_CARD_COLOR_KEYS)[number];

export interface CampaignCardColorPreset {
  key: CampaignCardColorKey;
  label: string;
  swatch: string;
  palette: RimPalette;
}

export const CAMPAIGN_CARD_COLORS: readonly CampaignCardColorPreset[] = [
  {
    key: "white",
    label: "White",
    swatch: "#FFFFFF",
    palette: {
      deep: "#FFFFFF",
      mid: "#FFFFFF",
      main: "#18181B",
      secondary: "#475569",
      accent: "#FB923C",
      glow: "#E5E7EB",
      rim: "#E5E7EB",
    },
  },
  {
    key: "emerald",
    label: "Teal / Emerald",
    swatch: "#2EC4B6",
    palette: {
      deep: "#FFFFFF",
      mid: "#E5F5F2",
      main: "#18181B",
      secondary: "#475569",
      accent: "#0D9488",
      glow: "#62D9C4",
      rim: "#2EC4B6",
    },
  },
  {
    key: "blue",
    label: "Ocean Blue",
    swatch: "#3B82F6",
    palette: {
      deep: "#FFFFFF",
      mid: "#E8F2FD",
      main: "#18181B",
      secondary: "#475569",
      accent: "#2563EB",
      glow: "#7AB8FF",
      rim: "#3B82F6",
    },
  },
  {
    key: "violet",
    label: "Violet / Purple",
    swatch: "#8B5CF6",
    palette: {
      deep: "#FFFFFF",
      mid: "#F2ECFE",
      main: "#18181B",
      secondary: "#475569",
      accent: "#7C3AED",
      glow: "#B49AFF",
      rim: "#8B5CF6",
    },
  },
  {
    key: "amber",
    label: "Amber / Coral",
    swatch: "#FF7A1A",
    palette: {
      deep: "#FFFFFF",
      mid: "#FFF2E6",
      main: "#18181B",
      secondary: "#475569",
      accent: "#EA580C",
      glow: "#FFA563",
      rim: "#FF7A1A",
    },
  },
  {
    key: "gold",
    label: "Gold",
    swatch: "#F59E0B",
    palette: {
      deep: "#FFFFFF",
      mid: "#FEF7E2",
      main: "#18181B",
      secondary: "#475569",
      accent: "#D97706",
      glow: "#FCD34D",
      rim: "#F59E0B",
    },
  },
  {
    key: "rose",
    label: "Rose / Crimson",
    swatch: "#F43F5E",
    palette: {
      deep: "#FFFFFF",
      mid: "#FDECEF",
      main: "#18181B",
      secondary: "#475569",
      accent: "#E11D48",
      glow: "#FDA4AF",
      rim: "#F43F5E",
    },
  },
];

const AUTO_PALETTES = CAMPAIGN_CARD_COLORS.filter((c) => c.key !== "white" && c.key !== "rose").map((c) => c.palette);

export function resolveCampaignPalette(
  cardColor: string | null | undefined,
  colorIndex = 0,
): RimPalette {
  if (cardColor) {
    const match = CAMPAIGN_CARD_COLORS.find((c) => c.key === cardColor);
    if (match) return match.palette;
  }
  return AUTO_PALETTES[((colorIndex % AUTO_PALETTES.length) + AUTO_PALETTES.length) % AUTO_PALETTES.length]!;
}
