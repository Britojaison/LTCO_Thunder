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
      main: "#1C1917",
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
      deep: "#DDF5F1",
      mid: "#B2E5DE",
      main: "#1C1917",
      secondary: "#475569",
      accent: "#0D9488",
      glow: "#B2E5DE",
      rim: "#2EC4B6",
    },
  },
  {
    key: "blue",
    label: "Ocean Blue",
    swatch: "#3B82F6",
    palette: {
      deep: "#DCEBFF",
      mid: "#AFCBF8",
      main: "#1C1917",
      secondary: "#475569",
      accent: "#2563EB",
      glow: "#AFCBF8",
      rim: "#3B82F6",
    },
  },
  {
    key: "violet",
    label: "Violet / Purple",
    swatch: "#8B5CF6",
    palette: {
      deep: "#EEE5FF",
      mid: "#D5C0F8",
      main: "#1C1917",
      secondary: "#475569",
      accent: "#7C3AED",
      glow: "#D5C0F8",
      rim: "#8B5CF6",
    },
  },
  {
    key: "amber",
    label: "Amber / Coral",
    swatch: "#FF7A1A",
    palette: {
      deep: "#FFE7D0",
      mid: "#FFD0AD",
      main: "#1C1917",
      secondary: "#475569",
      accent: "#EA580C",
      glow: "#FFD0AD",
      rim: "#FF7A1A",
    },
  },
  {
    key: "gold",
    label: "Gold",
    swatch: "#F59E0B",
    palette: {
      deep: "#FFF1C9",
      mid: "#FFE3A0",
      main: "#1C1917",
      secondary: "#475569",
      accent: "#D97706",
      glow: "#FFE3A0",
      rim: "#F59E0B",
    },
  },
  {
    key: "rose",
    label: "Rose / Crimson",
    swatch: "#F43F5E",
    palette: {
      deep: "#FCE4EC",
      mid: "#F8BFD0",
      main: "#1C1917",
      secondary: "#475569",
      accent: "#E11D48",
      glow: "#F8BFD0",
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
