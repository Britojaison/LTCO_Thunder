import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CampaignsPage from "@/app/(app)/campaigns/page";
import { listCampaigns, type Financials } from "@/lib/services/campaigns";

vi.mock("@/lib/auth", () => ({
  requireWorkspace: async () => ({ db: {}, workspace: { id: "workspace" }, user: { id: "user" } }),
}));
vi.mock("@/lib/services/campaigns", () => ({
  listCampaigns: vi.fn(),
  pipelineMix: async () => new Map([["ongoing", { total: 18, working: 5, confirmed: 4, done: 8, dropped: 1 }]]),
  campaignInfluencersMap: async () =>
    new Map([
      [
        "ongoing",
        [
          { id: "inf-1", name: "Asha Rao", handle: "asha_rao" },
          { id: "inf-2", name: "Dev Kapoor", handle: "dev_kapoor" },
          { id: "inf-3", name: "Meera Nair", handle: "meera_nair" },
          { id: "inf-4", name: "Rohan Verma", handle: "rohan_verma" },
          { id: "inf-5", name: "Tara Singh", handle: "tara_singh" },
        ],
      ],
    ]),
  campaignReelCountMap: async () => new Map([["ongoing", 8]]),
  memberName: vi.fn(),
}));
vi.mock("@/lib/services/team", () => ({ listMembers: async () => [] }));
vi.mock("@/lib/services/storage", () => ({ signedUrls: async () => ({}) }));

const fin: Financials = {
  influencer_count: 0, missing_client_price: 0, missing_payout: 0,
  cost_to_client: 0, cost_to_agency: 0, profit: 0, profit_pct: null,
};
const campaign = {
  status: "live" as const, start_date: "2026-11-01", brand_id: "brand", brand: "Example",
  brand_logo: null, card_color: null, poc_id: null, poc: null, fin,
};
const campaigns = [
  { ...campaign, id: "closing", name: "Skyr 4P UGC", start_date: null, end_date: "2026-11-04" },
  { ...campaign, id: "ending-today", name: "Ends today", end_date: "2026-12-01" },
  {
    ...campaign, id: "ongoing", name: "Ongoing creator campaign with a longer title",
    end_date: "2026-12-15", poc: "Anandita Kapoor",
    fin: { ...fin, influencer_count: 18, cost_to_client: 1_250_000, profit: 250_000, profit_pct: 20 },
  },
];

async function renderDashboard(status?: string) {
  const searchParams = Promise.resolve(status ? { status } : {});
  const stream = await renderToReadableStream(createElement(CampaignsPage, { params: Promise.resolve({}), searchParams }));
  await stream.allReady;
  return new Response(stream).text();
}

describe("Campaign dashboard cards", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T18:30:00Z"));
    vi.mocked(listCampaigns).mockResolvedValue(campaigns);
  });
  afterEach(() => vi.useRealTimers());

  it("groups elapsed campaigns for review inside the two-column grid", async () => {
    const html = await renderDashboard();
    const active = html.match(/<section[^>]*><h2[^>]*>Active &amp; Ongoing[\s\S]*?<\/section>/)?.[0];
    const review = html.match(/<section[^>]*><h2[^>]*>Pending Closure \/ Review[\s\S]*?<\/section>/)?.[0];

    expect(active).toContain("Ends today");
    expect(active).toContain("Ongoing");
    expect(active).not.toContain("Skyr 4P UGC");
    expect(review).toContain("Skyr 4P UGC");
    expect(review).toContain(">Ended<");
    expect(review).toContain("Ended 27 days ago");
    expect(review).toContain("md:grid-cols-2");
    expect(html).not.toContain("Campaigns this month");
    expect(html).not.toContain("Live campaigns");
    expect(html).not.toContain("Snapshots due");
    expect(html).not.toContain("snapshot due");
  });

  it("keeps the active and pending-closure filters consistent with the section headings", async () => {
    const active = await renderDashboard("live");
    expect(active).toContain('href="/campaigns/ending-today"');
    expect(active).not.toContain('href="/campaigns/closing"');

    const review = await renderDashboard("pending_closure");
    expect(listCampaigns).toHaveBeenLastCalledWith({}, "workspace", { status: "live", pocId: "" });
    expect(review).toContain('href="/campaigns/closing"');
    expect(review).not.toContain('href="/campaigns/ending-today"');
  });
});
