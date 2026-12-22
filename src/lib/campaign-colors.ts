import type { RimPalette } from "@/components/rim-glass";

export const CAMPAIGN_CARD_COLOR_KEYS = [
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
    key: "emerald",
    label: "Teal / Emerald",
    swatch: "#2DD4BF",
    palette: {
      deep: "#071315",
      mid: "#0C292C",
      main: "#B8F6EC",
      secondary: "#9AC2BE",
      accent: "#6EE7D8",
      glow: "#2DD4BF",
      rim: "#99F6E4",
    },
  },
  {
    key: "blue",
    label: "Ocean Blue",
    swatch: "#38BDF8",
    palette: {
      deep: "#070E18",
      mid: "#0E223B",
      main: "#BFDCFF",
      secondary: "#9CB4CF",
      accent: "#7DC4FF",
      glow: "#38BDF8",
      rim: "#BAE6FD",
    },
  },
  {
    key: "violet",
    label: "Violet / Purple",
    swatch: "#8B5CF6",
    palette: {
      deep: "#0B0816",
      mid: "#1C1338",
      main: "#D4C4FF",
      secondary: "#ABA0C9",
      accent: "#B49AFF",
      glow: "#8B5CF6",
      rim: "#DDD6FE",
    },
  },
  {
    key: "amber",
    label: "Amber / Coral",
    swatch: "#FB7138",
    palette: {
      deep: "#130A08",
      mid: "#2C1610",
      main: "#FFD6C2",
      secondary: "#C8A79B",
      accent: "#F59E6C",
      glow: "#FB7138",
      rim: "#FED7AA",
    },
  },
  {
    key: "gold",
    label: "Gold",
    swatch: "#F59E0B",
    palette: {
      deep: "#130F07",
      mid: "#2B210E",
      main: "#FDE7B2",
      secondary: "#C5B692",
      accent: "#E7BE64",
      glow: "#F59E0B",
      rim: "#FEF08A",
    },
  },
  {
    key: "rose",
    label: "Rose / Crimson",
    swatch: "#F43F5E",
    palette: {
      deep: "#16070C",
      mid: "#35101C",
      main: "#FFD1DC",
      secondary: "#CCA0AC",
      accent: "#FB7185",
      glow: "#F43F5E",
      rim: "#FECDD3",
    },
  },
];

const AUTO_PALETTES = CAMPAIGN_CARD_COLORS.slice(0, 5).map((c) => c.palette);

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
