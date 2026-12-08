import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrandReportWorkspace } from "@/app/(app)/brands/[id]/report/workspace";
import { BrandReportDocument, type BrandReportData } from "@/components/report/brand-report-document";
import { getReelPerformance, scopeBrandReport } from "@/components/report/report-presentation";
import { REPORT_SECTIONS, brandReportTemplateSchema, defaultBrandReportTemplate, defaultCampaignReportContent } from "@/lib/services/brand-report-config";
import { saveBrandReportTemplate } from "@/lib/services/brands";
import { loadBrandReport } from "@/lib/services/brand-reports";
import { resolveMissingReelThumbnails, resolveReelThumbnail } from "@/lib/services/reel-thumbnails";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/instagram", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/instagram")>();
  return { ...actual, discoverReelThumbnail: async () => undefined };
});
vi.mock("@/app/(app)/brands/actions", () => ({ saveBrandReportTemplateAction: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const brandId = "dfc8d77e-e631-4ecc-a55c-fe20fc15f3fc";
const otherId = "a610adac-e8fa-46b7-bb34-997581bef1ec";
const data: BrandReportData = {
  brandName: "Milky Mist",
  campaigns: [
    { id: brandId, name: "Launch", status: "live", poc: "Ria", startDate: "2026-11-01", endDate: "2026-11-25", influencers: 1, costToClient: 5500 },
    { id: otherId, name: "Other campaign", status: "planning", poc: null, startDate: null, endDate: null, influencers: 0, costToClient: null },
  ],
  influencers: [{ campaignId: brandId, creatorId: otherId, creatorName: "Sam Rao", handle: "sam.rao", costToClient: 5500 }],
  reels: [{
    id: "reel-1", campaignId: brandId, creatorId: otherId, creatorName: "Sam Rao", handle: "sam.rao",
    postedAt: "2026-11-02T19:00:00Z", reelUrl: "https://www.instagram.com/reel/test_1/",
    metrics: { views: 1234, likes: 50, comments: 4, reposts: 3, shares: 7, saves: 9 },
  }],
};

describe("brand client reports", () => {
  it("uses scoped legacy report views when PostgREST does not expose the new view", async () => {
    function query(result: unknown) {
      const mock = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), in: vi.fn(), or: vi.fn(), order: vi.fn(), range: vi.fn().mockResolvedValue(result) };
      for (const method of [mock.select, mock.eq, mock.is, mock.in, mock.or, mock.order]) method.mockReturnValue(mock);
      return mock;
    }
    const deal = {
      campaign_id: brandId, deal_id: "deal-1", influencer_id: otherId,
      influencer_name: "Sam Rao", influencer_handle: "sam.rao", client_price: 5500,
    };
    const reel = {
      deal_id: deal.deal_id, post_id: "reel-1", url: "https://www.instagram.com/reel/test_1/",
      format: "reel", thumbnail_path: null, posted_at: null, views: 1234,
    };
    const queries = {
      brand_report_content_thunder: query({ data: null, error: { code: "PGRST205", message: "Missing view in the schema cache" } }),
      campaigns_thunder: query({ data: [{ id: brandId, name: "Launch", status: "live" }], error: null }),
      report_deals_thunder: query({ data: [deal, { ...deal, deal_id: "deal-without-post", influencer_id: brandId, client_price: 2500 }], error: null }),
      report_post_metrics_thunder: query({ data: [reel, { ...reel, views: 100 }, { ...reel, deal_id: "unrelated" }], error: null }),
    };
    const db = { from: vi.fn((table: keyof typeof queries) => queries[table]) } as unknown as Db;

    const result = await loadBrandReport(db, "workspace-A", brandId, null);
    expect(result.campaigns[0]).toMatchObject({ name: "Launch", influencers: 2, costToClient: 8000 });
    expect(result.influencers).toMatchObject([
      { campaignId: brandId, creatorId: otherId, costToClient: 5500 },
      { campaignId: brandId, creatorId: brandId, costToClient: 2500 },
    ]);
    expect(result.reels).toHaveLength(1);
    expect(result.reels[0]).toMatchObject({ reelUrl: reel.url, metrics: { views: 1234 } });
    expect(queries.campaigns_thunder.eq).toHaveBeenCalledWith("brand_id", brandId);
    for (const view of [queries.report_deals_thunder, queries.report_post_metrics_thunder]) {
      expect(view.eq).toHaveBeenCalledWith("workspace_id", "workspace-A");
      expect(view.in).toHaveBeenCalledWith("campaign_id", [brandId]);
    }
    expect(queries.report_post_metrics_thunder.order).toHaveBeenCalledWith("captured_at", { ascending: false, nullsFirst: false });
  });

  it("stores report copy by campaign and notes by creator with a brand- and workspace-scoped save", async () => {
    const query = { update: vi.fn(), eq: vi.fn(), is: vi.fn(), select: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: brandId }, error: null }) };
    for (const method of [query.update, query.eq, query.is, query.select]) method.mockReturnValue(query);
    const db = { from: vi.fn().mockReturnValue(query) } as unknown as Db;
    const template = brandReportTemplateSchema.parse({
      campaignId: brandId,
      layout: "tabular",
      reports: {
        [brandId]: {
          reportTitle: "Launch",
          selectedCampaignIds: [brandId],
          excludedInfluencerIds: [otherId],
          sections: { kpiGrid: false },
          creatorNotesById: { [brandId]: "First creator", [otherId]: "Second creator" },
        },
        [otherId]: { summaryText: "Separate draft", selectedCampaignIds: [], creatorNotesById: { [otherId]: "Other campaign note" } },
      },
    });
    expect(template.layout).toBe("performance_deck");
    expect(template.reports[brandId].creatorNotesById).toEqual({ [brandId]: "First creator", [otherId]: "Second creator" });
    expect(template.reports[otherId].creatorNotesById).toEqual({ [otherId]: "Other campaign note" });
    expect(template.reports[brandId].selectedCampaignIds).toEqual([brandId]);
    expect(template.reports[brandId].excludedInfluencerIds).toEqual([otherId]);
    expect(template.reports[otherId].selectedCampaignIds).toEqual([]);
    expect(await saveBrandReportTemplate(db, "workspace-A", brandId, template)).toEqual(template);
    expect(query.update).toHaveBeenCalledWith({ report_template: template });
    expect(query.eq.mock.calls).toEqual([["workspace_id", "workspace-A"], ["id", brandId]]);
    expect(query.is).toHaveBeenCalledWith("deleted_at", null);
  });

  it("recovers legacy copy and section visibility while ignoring theme and custom page order", () => {
    const previous = brandReportTemplateSchema.parse({
      layout: "performance_deck",
      unified: { campaignId: otherId, reportTitle: "Earlier report" },
      performance_deck: { campaignId: brandId, summaryText: "Saved summary", creatorNotes: { [otherId]: "Saved note" }, sections: { kpiGrid: false } },
      tabular: { customNote: "Brand note" },
      theme: { accentColor: "legacy or invalid" },
      pages: [{ id: "custom" }],
      reelDisplayMode: "card",
    });
    expect(previous.layout).toBe("performance_deck");
    expect(previous.campaignId).toBe(brandId);
    expect(previous.reports[brandId]).toMatchObject({ summaryText: "Saved summary", creatorNotesById: { [otherId]: "Saved note" }, sections: { kpiGrid: false } });
    expect(previous.reports[brandId]).not.toHaveProperty("creatorNotes");
    expect(previous.reports[otherId].reportTitle).toBe("Earlier report");
    expect(previous.unassignedDraft?.summaryText).toBe("Brand note");
    expect(previous).not.toHaveProperty("theme");
    expect(previous).not.toHaveProperty("pages");
    expect(brandReportTemplateSchema.parse(previous)).toEqual(previous);
  });

  it("shows the Performance deck heading above the three collapsible settings sections", () => {
    const html = renderToStaticMarkup(createElement(BrandReportWorkspace, {
      brandId, data, initialTemplate: brandReportTemplateSchema.parse({ layout: "tabular" }), canSaveTemplate: false,
    }));
    const settings = html.match(/<aside[^>]*aria-label="Template settings"[^>]*>([\s\S]*?)<\/aside>/)?.[1] ?? "";
    const sections = settings.split(/<details[^>]*class="rounded-lg border border-slate-200"[^>]*>/).slice(1);
    expect(sections.map((section) => section.match(/^<summary[^>]*>([^<]*)<\/summary>/)?.[1]))
      .toEqual(["Report layout", "Campaign report", "Matrix section"]);
    const expectedFields = [
      ["Primary color", "Secondary color", "Font color"],
      ["Campaigns", "Influencers", "Select all", "Clear", "Event label", "Report title", "Subtitle", "Campaign summary text"],
      ["Sections", ...Object.values(REPORT_SECTIONS), "Highlights", "Next steps"],
    ];
    sections.forEach((section, index) => {
      for (const label of expectedFields[index]) expect(section).toContain(label);
    });
    expect(sections[2]).not.toMatch(/Creator notes|Choose a creator|<select/);
    expect(settings).toMatch(/>Template settings<\/h2><h3 class="[^"]*\btext-center\b[^"]*">Performance deck<\/h3>/);
    expect(sections[0]).not.toContain("<select");
    expect(sections[1].match(/<details class="group\/criteria">/g)).toHaveLength(2);
    expect(sections[1]).toMatch(/>Campaigns<span[^>]*aria-label="2 of 2 selected">\(2\/2\)<\/span>/);
    expect(sections[1]).toMatch(/>Influencers<span[^>]*aria-label="1 of 1 selected">\(1\/1\)<\/span>/);
    expect(sections[1]).toContain('aria-label="Apply campaigns"');
    expect(sections[1]).toContain('aria-label="Apply influencers"');
    expect(settings).not.toMatch(/Tabular|Apply database migration|Preview and export are available/);
    expect(settings).toContain("Save template");
    expect(settings).not.toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*?Save template/);
    expect(settings).toContain("Reset to default");
    expect(html).not.toContain(">Campaign<");
    expect(html.match(/type="color"/g)).toHaveLength(3);
    expect(html.match(/type="checkbox"/g)).toHaveLength(9);
    expect(html.match(/>Add item</g)).toHaveLength(2);
    expect(html).toContain("Print / Save PDF");
    expect(html).toContain("Aggregated across 2 campaigns for Milky Mist");
    expect(html).not.toMatch(/Theme &amp; Color|Report appearance|Font Family|Reel-by-Reel Display|Add page|section order/);

    const scopedHtml = renderToStaticMarkup(createElement(BrandReportWorkspace, {
      brandId,
      campaignId: brandId,
      data,
      initialTemplate: defaultBrandReportTemplate(),
      canSaveTemplate: true,
    }));
    expect(scopedHtml).toContain("Scoped to Launch (Milky Mist)");
    expect(scopedHtml).toMatch(/>Campaigns<span[^>]*aria-label="1 of 2 selected">\(1\/2\)<\/span>/);
    expect(scopedHtml).toContain("Launch Influencer Campaign");
    expect(scopedHtml).toMatch(/<input(?=[^>]*type="checkbox")(?![^>]*checked)[^>]*><span[^>]*>Other campaign<\/span>/);
    expect(scopedHtml).not.toMatch(/NUMBERS FROM|COST FIGURES|INFLUENCER DETAILS|Download PDF/);
  });

  it("scopes influencer choices, booking totals, reels, charts and creator notes to the selection", () => {
    const extraCreator = "6767869a-0b47-4485-a6aa-bc9bb2a98da6";
    const extended: BrandReportData = {
      ...data,
      influencers: [
        ...data.influencers,
        { campaignId: brandId, creatorId: extraCreator, creatorName: "No Reel", handle: "", costToClient: 2500 },
        { campaignId: otherId, creatorId: otherId, creatorName: "Sam Rao", handle: "sam.rao", costToClient: 750 },
        { campaignId: otherId, creatorId: brandId, creatorName: "Other Creator", handle: "other", costToClient: 500 },
      ],
      reels: [
        ...data.reels,
        { ...data.reels[0], id: "outside", campaignId: otherId, reelUrl: undefined, metrics: { views: 20_000 } },
        { ...data.reels[0], id: "excluded", campaignId: otherId, creatorId: brandId, creatorName: "Other Creator", reelUrl: undefined, metrics: { views: 50_000 } },
      ],
    };
    const { reportData, availableInfluencers } = scopeBrandReport(extended, [brandId], []);
    expect(availableInfluencers.map(({ creatorId }) => creatorId)).toEqual([otherId, extraCreator]);
    expect(reportData.campaigns).toMatchObject([{ id: brandId, influencers: 2, costToClient: 8000 }]);
    expect(getReelPerformance(reportData).totals.views).toBe(1234);
    expect(scopeBrandReport(extended, [brandId], [otherId]).reportData.campaigns)
      .toMatchObject([{ influencers: 1, costToClient: 2500 }]);
    expect(scopeBrandReport(extended, [], []).availableInfluencers).toEqual([]);

    const html = renderToStaticMarkup(createElement(BrandReportWorkspace, {
      brandId, data: extended, canSaveTemplate: true,
      initialTemplate: brandReportTemplateSchema.parse({
        overall: {
          selectedCampaignIds: [otherId],
          excludedInfluencerIds: [brandId],
          creatorNotesById: { [otherId]: "Included note", [brandId]: "Excluded note" },
        },
      }),
    }));
    const preview = html.match(/<article aria-label="Client report preview">[\s\S]+/)?.[0] ?? "";
    expect(preview).toContain("20,000");
    expect(preview).toContain("Included note");
    expect(preview.match(/data-view-progress/g)).toHaveLength(1);
    expect(preview).not.toMatch(/50,000|1,234|Other Creator|Excluded note/);
  });

  it("uses the section controls without changing totals when view bars are turned off", () => {
    const content = defaultCampaignReportContent();
    content.sections = { ...content.sections, viewBars: false, kpiGrid: false, creatorScorecards: false, highlightsAndNextSteps: false };
    const html = renderToStaticMarkup(createElement(BrandReportDocument, { data, campaign: data.campaigns[0], content, layout: "tabular" }));
    expect(html).toContain(">Total<");
    expect(html).toContain("1,234");
    expect(html).toMatch(/w-full max-w-9/);
    expect(html).not.toMatch(/data-view-progress|KPI summary|Creator scorecards|Campaign highlights|Next steps/);
  });

  it("renders the fixed section order, six KPIs, scoped totals and both types of reel cover", () => {
    const moreReels = {
      ...data,
      reels: [
        ...data.reels,
        { ...data.reels[0], id: "reel-2", reelUrl: "https://www.instagram.com/reel/test_2/", thumbnailUrl: "https://example.com/cover.jpg",
          metrics: { views: 500, likes: 20, comments: 1, reposts: 2, shares: 3, saves: 4 } },
        { ...data.reels[0], id: "outside", campaignId: otherId, metrics: { views: 9000 } },
      ],
    };
    const html = renderToStaticMarkup(createElement(BrandReportDocument, {
      data: moreReels, campaign: data.campaigns[0],
      content: { ...defaultCampaignReportContent(), highlights: ["Strong opening"], nextSteps: ["Test a shorter edit. Measure the change."], creatorNotesById: { [otherId]: "Repeat this collaboration" } },
    }));
    const kpiSection = html.match(/<section data-report-section="kpis"[\s\S]*?<\/section>/)?.[0] ?? "";
    const kpiLabels = Array.from(kpiSection.matchAll(/<dt[^>]*>([^<]+)<\/dt>/g), (match) => match[1]);
    expect(kpiLabels).toEqual(["Total Views", "Influencer Reels", "Total Engagements", "Likes", "Shares", "Saves"]);
    expect(html).toContain("Launch 2026 · Instagram Reels");
    expect(html).toContain("Launch Influencer Campaign");
    expect(html).toContain("<strong>1,734 views</strong>");
    expect(html).not.toContain("bg-[#211b2c]");
    const headings = ["Campaign summary", "Reel-by-reel results", "Creator scorecards", "Campaign highlights", "Next steps"];
    const positions = headings.map((heading) => html.indexOf(`>${heading}<`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    for (const text of [">1,734<", ">103<", ">Total<", "Reposts", "Source: Latest recorded", "Strong opening", "Test a shorter edit",
      "What worked best", "Repeat this collaboration", ">SR<", 'href="https://www.instagram.com/reel/test_1/"', "object-cover"]) {
      expect(html).toContain(text);
    }
    expect(html.match(/data-view-progress/g)).toHaveLength(2);
    expect(html).not.toMatch(/9,000|5,500|Other campaign/);
    const columnHeaders = Array.from(html.matchAll(/<th scope="col"[^>]*>([^<]+)<\/th>/g), (match) => match[1]);
    expect(columnHeaders).toEqual(["Reel", "#", "Influencer", "Views", "Likes", "Comments", "Reposts", "Shares", "Saves"]);
    expect(html).toContain('background-color:#8f1d2c');
    expect(html).toContain("h-[58px] w-[44px] rounded-md");
    expect(html).toContain("grid-cols-3 gap-2.5");
    expect(html).toContain("aspect-[7/5]");
    expect(html).toContain("border-[#efb341]");
    expect(html).toContain("Individual metrics for every reel");
    expect(html).toMatch(/>1\. Sam Rao<[\s\S]*>2\. Sam Rao</);
    expect(html).toContain("Bars under views show each reel relative to the top reel.");
    expect(html).toMatch(/<strong[^>]*>Test a shorter edit\.<\/strong> Measure the change\./);
  });

  it("renders a duplicate reel once and uses a shared cover once per section", () => {
    const first = { ...data.reels[0], thumbnailUrl: "https://images.example.com/cover.jpg?utm_source=one" };
    const second = { ...first, id: "reel-2", reelUrl: "https://www.instagram.com/reel/test_2/", metrics: { views: 100 },
      thumbnailUrl: "https://IMAGES.EXAMPLE.COM/cover.jpg/?snk=two" };
    const duplicate = { ...first, id: "duplicate", reelUrl: "https://m.instagram.com/sam.rao/reels/test_1?igsh=share",
      metrics: { views: 10 } };
    const html = renderToStaticMarkup(createElement(BrandReportDocument, {
      data: { ...data, reels: [first, duplicate, second] },
      campaign: data.campaigns[0], content: defaultCampaignReportContent(),
    }));
    expect(html).toContain("<strong>1,334 views</strong>");
    expect(html.match(/data-view-progress/g)).toHaveLength(2);
    expect(html.match(/<img[^>]+cover\.jpg/g)).toHaveLength(2);
  });

  it("preserves authored cover copy and renders the summary as bullets in Tabular", () => {
    const html = renderToStaticMarkup(createElement(BrandReportDocument, {
      data, campaign: data.campaigns[0], layout: "tabular",
      content: {
        ...defaultCampaignReportContent(), eventLabel: "Custom event", reportTitle: "Custom campaign",
        subtitle: "Custom subtitle", summaryText: "• First result\n- Second result",
      },
    }));
    expect(html).toContain("Custom event");
    expect(html).toContain("Custom campaign");
    expect(html).toContain("Custom subtitle");
    expect(html).toContain("<li>First result</li><li>Second result</li>");

    const pongalHtml = renderToStaticMarkup(createElement(BrandReportDocument, {
      data,
      campaign: data.campaigns[0],
      content: { ...defaultCampaignReportContent(), eventLabel: "pongal" },
      colors: { primaryColor: "#fef3c7", secondaryColor: "#1d4ed8", fontColor: "#0f172a" },
    }));
    expect(pongalHtml).toContain(">pongal<");
    expect(pongalHtml).toContain("Launch Influencer Campaign");
    expect(pongalHtml).toContain("--report-primary:#fef3c7");
    expect(pongalHtml).toContain("--report-secondary:#1d4ed8");
    expect(pongalHtml).toContain("--report-font:#0f172a");
  });

  it("uses the compact creator cards in Tabular and indicates metrics that were not reported", () => {
    const content = defaultCampaignReportContent();
    const html = renderToStaticMarkup(createElement(BrandReportDocument, { data, campaign: data.campaigns[0], content, layout: "tabular" }));
    expect(html).toContain("brand-creator-scorecards");
    expect(html).toContain("grid-cols-3 gap-2.5");
    expect(html).toContain("aspect-[7/5]");
    expect(html).toContain("Launch Campaign");
    expect(html).toContain("1,234 views · 9 saves · 7 shares.");

    const missing = { ...data, reels: data.reels.map((reel) => ({ ...reel, metrics: { views: 512 } })) };
    const missingHtml = renderToStaticMarkup(createElement(BrandReportDocument, { data: missing, campaign: data.campaigns[0], content }));
    expect(missingHtml.match(/title="Not reported"/g)).toHaveLength(5);
    expect(missingHtml).toContain("512 views.");
  });
});

describe("Instagram thumbnail lookup", () => {
  it("shares one lookup across equivalent reel URLs and reuses an existing cover", async () => {
    vi.stubEnv("META_ACCESS_TOKEN", "");
    const fetch = vi.fn().mockResolvedValueOnce(new Response(
      '<meta property="og:url" content="https://www.instagram.com/reel/Shared/">' +
      '<meta property="og:image" content="https://scontent.cdninstagram.com/shared.jpg?signature=abc"></head>',
      { headers: { "Content-Type": "text/html" } },
    ));
    vi.stubGlobal("fetch", fetch);
    const thumbnails = await resolveMissingReelThumbnails([
      { id: "one", reelUrl: "https://instagram.com/reels/Shared?snk=foo", handle: "" },
      { id: "two", reelUrl: "https://m.instagram.com/creator/p/Shared/", handle: "Creator" },
      { id: "three", reelUrl: "https://instagram.com/reel/Saved?utm_source=foo", handle: "" },
      { id: "four", reelUrl: "https://instagram.com/creator/reel/Saved/", handle: "creator", thumbnailUrl: "https://example.com/saved.jpg" },
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(thumbnails.get("one")).toBe("https://scontent.cdninstagram.com/shared.jpg?signature=abc");
    expect(thumbnails.get("two")).toBe(thumbnails.get("one"));
    expect(thumbnails.get("three")).toBe("https://example.com/saved.jpg");
  });
  it("never fetches an untrusted origin and requests a canonical permalink with redirects disabled", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(
      '<meta content="https://www.instagram.com/reel/test_1/" property="og:url">' +
      '<meta property="og:image" content="https://scontent.cdninstagram.com/image.jpg?a=1&amp;b=2"></head>',
      { headers: { "Content-Type": "text/html" } },
    ));
    vi.stubGlobal("fetch", fetch);
    expect(await resolveReelThumbnail("https://instagram.com.example.net/reel/test_1/")).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(await resolveReelThumbnail("https://instagram.com/reel/test_1/?igsh=tracking"))
      .toBe("https://scontent.cdninstagram.com/image.jpg?a=1&b=2");
    expect(fetch).toHaveBeenCalledWith("https://www.instagram.com/reel/test_1/", expect.objectContaining({ redirect: "error" }));
  });

  it("resolves thumbnails from /{META_IG_USER_ID}/media using thumbnail_url or media_url and handles errors gracefully", async () => {
    const prevToken = process.env.META_ACCESS_TOKEN;
    const prevUser = process.env.META_IG_USER_ID;
    process.env.META_ACCESS_TOKEN = "test-meta-token";
    process.env.META_IG_USER_ID = "17841400000000";

    try {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        Response.json({
          data: [
            {
              id: "1",
              shortcode: "test_meta_1",
              permalink: "https://www.instagram.com/reel/test_meta_1/",
            },
            {
              id: "1",
              thumbnail_url: "https://scontent.cdninstagram.com/thumb_1.jpg",
            },
            {
              id: "2",
              shortcode: "test_meta_2",
              permalink: "https://www.instagram.com/reel/test_meta_2/",
              media_url: "https://scontent.cdninstagram.com/media_2.jpg",
            },
          ],
        }),
      );
      vi.stubGlobal("fetch", fetchMock);
      expect(await resolveReelThumbnail("https://www.instagram.com/reel/test_meta_1/"))
        .toBe("https://scontent.cdninstagram.com/thumb_1.jpg");
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/17841400000000/media?fields="),
        expect.objectContaining({ headers: { Authorization: "Bearer test-meta-token" } }),
      );

      // Falls back to media_url when thumbnail_url is omitted
      fetchMock.mockResolvedValueOnce(
        Response.json({
          data: [
            {
              id: "2",
              shortcode: "test_meta_2",
              permalink: "https://www.instagram.com/reel/test_meta_2/",
              media_url: "https://scontent.cdninstagram.com/media_2.jpg",
            },
          ],
        }),
      );
      expect(await resolveReelThumbnail("https://www.instagram.com/reel/test_meta_2/"))
        .toBe("https://scontent.cdninstagram.com/media_2.jpg");

      // Expired token or API error falls back gracefully without throwing
      fetchMock.mockResolvedValueOnce(Response.json({ error: { code: 190, message: "Expired" } }, { status: 401 }));
      fetchMock.mockRejectedValueOnce(new Error("blocked"));
      expect(await resolveReelThumbnail("https://www.instagram.com/reel/missing_1/")).toBeUndefined();
    } finally {
      process.env.META_ACCESS_TOKEN = prevToken;
      process.env.META_IG_USER_ID = prevUser;
    }
  });

  it("treats blocked pages and network failures as missing thumbnails", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 })).mockRejectedValueOnce(new Error("timeout"));
    vi.stubGlobal("fetch", fetch);
    await expect(resolveReelThumbnail("https://instagram.com/reel/test_1/")).resolves.toBeUndefined();
    await expect(resolveReelThumbnail("https://instagram.com/reel/test_1/")).resolves.toBeUndefined();
  });
});
