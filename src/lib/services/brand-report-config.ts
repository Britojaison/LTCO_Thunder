import { z } from "zod";

const campaignId = z.union([z.literal(""), z.uuid()]).default("");
const title = z.string().max(120).default("");
const narrative = z.string().max(2000).default("");
const items = z.array(z.string().max(500)).max(15).default([]);
const hexColor = (fallback: string) =>
  z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).catch(fallback).default(fallback);

export const DEFAULT_PRIMARY_COLOR = "#ffffff";
export const DEFAULT_SECONDARY_COLOR = "#8f1d2c";
export const DEFAULT_FONT_COLOR = "#1e293b";
export const REPORT_SECTIONS = {
  kpiGrid: "KPI grid",
  campaignSummary: "Campaign summary",
  reelTable: "Reel table",
  viewBars: "Views by reel",
  creatorScorecards: "Creator scorecards",
  highlightsAndNextSteps: "Highlights and next steps",
} as const;
const visible = z.boolean().default(true);
const reportSections = z.object({
  kpiGrid: visible, campaignSummary: visible, reelTable: visible,
  viewBars: visible, creatorScorecards: visible, highlightsAndNextSteps: visible,
});
const creatorNotesByIdSchema = z.record(z.uuid(), z.string().max(500));
const campaignContentFields = z.object({
  eventLabel: z.string().max(80).default("Instagram Reels"),
  reportTitle: title,
  subtitle: z.string().max(240).default(""),
  summaryText: narrative,
  highlights: items,
  nextSteps: items,
  selectedCampaignIds: z.array(z.uuid()).optional(),
  excludedInfluencerIds: z.array(z.uuid()).optional(),
  creatorNotesById: creatorNotesByIdSchema.optional(),
  creatorNotes: creatorNotesByIdSchema.optional(),
  sections: reportSections.prefault({}),
});
const campaignContent = campaignContentFields.transform(({ creatorNotesById, creatorNotes, ...content }) => ({
  ...content,
  creatorNotesById: creatorNotesById ?? creatorNotes ?? {},
}));
export type CampaignReportContent = z.infer<typeof campaignContent>;
export const defaultCampaignReportContent = () => campaignContent.parse({});

const legacyCampaignContent = campaignContentFields.extend({
  campaignId,
  sections: z.object({
    kpiGrid: z.boolean().optional(),
    campaignSummary: z.boolean().optional(),
    reelTable: z.boolean().optional(),
    viewBars: z.boolean().optional(),
    creatorScorecards: z.boolean().optional(),
    highlightsAndNextSteps: z.boolean().optional(),
    kpiCards: z.boolean().optional(),
    summary: z.boolean().optional(),
    viewProgress: z.boolean().optional(),
    highlights: z.boolean().optional(),
    nextSteps: z.boolean().optional(),
  }).prefault({}),
});

export type BrandReportLayout = "performance_deck" | "tabular";

export const brandReportTemplateSchema = z.object({
  campaignId: campaignId.optional(),
  primaryColor: hexColor(DEFAULT_PRIMARY_COLOR).optional(),
  secondaryColor: hexColor(DEFAULT_SECONDARY_COLOR).optional(),
  fontColor: hexColor(DEFAULT_FONT_COLOR).optional(),
  overall: campaignContent.optional(),
  reports: z.record(z.uuid(), campaignContent).optional(),
  unassignedDraft: campaignContent.optional(),
  layout: z.enum(["unified", "tabular", "performance_deck"]).optional(),
  unified: legacyCampaignContent.optional(),
  performance_deck: legacyCampaignContent.optional(),
  tabular: z.object({ reportTitle: title, customNote: narrative }).optional(),
}).transform((stored) => {
  const layout = "performance_deck" as const;
  const primaryColor = stored.primaryColor ?? DEFAULT_PRIMARY_COLOR;
  const secondaryColor = stored.secondaryColor ?? DEFAULT_SECONDARY_COLOR;
  const fontColor = stored.fontColor ?? DEFAULT_FONT_COLOR;
  if (stored.reports || stored.overall) {
    return {
      layout,
      primaryColor,
      secondaryColor,
      fontColor,
      campaignId: stored.campaignId ?? "",
      overall: stored.overall,
      reports: stored.reports ?? {},
      unassignedDraft: stored.unassignedDraft,
    };
  }
  const deck = stored.performance_deck;
  const unified = stored.unified;
  const candidates = stored.layout === "performance_deck" ? [deck, unified] : [unified, deck];
  const reports: Record<string, CampaignReportContent> = {};
  const tabular = stored.tabular;
  const tabularDraft = tabular && (tabular.reportTitle || tabular.customNote)
    ? { ...defaultCampaignReportContent(), reportTitle: tabular.reportTitle, summaryText: tabular.customNote }
    : undefined;
  let unassignedDraft = stored.layout === "tabular" ? tabularDraft : undefined;
  const empty = JSON.stringify(defaultCampaignReportContent());

  for (const candidate of candidates) {
    if (!candidate) continue;
    const { campaignId: id, sections, ...copy } = candidate;
    const content = campaignContent.parse({
      ...copy,
      sections: {
        kpiGrid: sections.kpiCards ?? sections.kpiGrid,
        campaignSummary: sections.summary ?? sections.campaignSummary,
        reelTable: sections.reelTable,
        viewBars: sections.viewProgress ?? sections.viewBars,
        creatorScorecards: sections.creatorScorecards,
        highlightsAndNextSteps: sections.highlightsAndNextSteps ??
          (sections.highlights === false && sections.nextSteps === false ? false : undefined),
      },
    });
    if (JSON.stringify(content) === empty) continue;
    if (id) reports[id] ??= content;
    else unassignedDraft ??= content;
  }
  return {
    layout,
    primaryColor,
    secondaryColor,
    fontColor,
    campaignId: candidates.find((candidate) => candidate?.campaignId)?.campaignId ?? "",
    overall: undefined as CampaignReportContent | undefined,
    reports,
    unassignedDraft: unassignedDraft ?? tabularDraft,
  };
});

export type BrandReportTemplate = z.infer<typeof brandReportTemplateSchema>;
export const defaultBrandReportTemplate = () => brandReportTemplateSchema.parse({});
