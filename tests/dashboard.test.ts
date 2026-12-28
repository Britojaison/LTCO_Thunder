import { describe, expect, it, vi } from "vitest";
import {
  canViewDashboardFinancials,
  computeDashboardFinancials,
  computeDashboardMetricsAndOverview,
  loadDashboardSummary,
  type DashboardCampaignRow,
  type DashboardDealRow,
} from "@/lib/services/dashboard";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

const TODAY = "2026-12-24";

const sampleCampaigns: DashboardCampaignRow[] = [
  { id: "c-live-1", status: "live", start_date: "2026-12-01", end_date: "2026-12-31", brand_id: "b-1" },
  { id: "c-live-2", status: "live", start_date: "2026-12-05", end_date: "2026-12-29", brand_id: "b-1" },
  { id: "c-closure", status: "live", start_date: "2026-11-01", end_date: "2026-12-10", brand_id: "b-2" },
  { id: "c-plan", status: "planning", start_date: "2027-01-05", end_date: "2027-01-20", brand_id: "b-3" },
  { id: "c-done", status: "completed", start_date: "2026-10-01", end_date: "2026-10-25", brand_id: "b-4" },
  { id: "c-arch", status: "archived", start_date: "2026-08-01", end_date: "2026-08-20", brand_id: "b-5" },
];

const sampleDeals: DashboardDealRow[] = [
  // Overdue open deal in live campaign, unpaid payout
  {
    id: "d-1",
    campaign_id: "c-live-1",
    due_date: "2026-12-20",
    posting_date: "2026-12-18",
    payment_status: "pending",
    client_price: 100_000,
    payout: 60_000,
    stage: { kind: "open" },
  },
  // Done deal past due_date -> NOT overdue; partly_paid (5k already paid) -> 20k unpaid
  {
    id: "d-2",
    campaign_id: "c-live-2",
    due_date: "2026-12-15",
    posting_date: "2026-12-16",
    payment_status: "partly_paid",
    client_price: 50_000,
    payout: 25_000,
    amount_paid: 5_000,
    stage: { kind: "done" },
  },
  // Dropped deal -> excluded from overdue, payouts, and financials
  {
    id: "d-3",
    campaign_id: "c-live-1",
    due_date: "2026-12-10",
    posting_date: "2026-12-11",
    payment_status: "pending",
    client_price: 40_000,
    payout: 20_000,
    stage: { kind: "dropped" },
  },
  // Last month deal (paid, missing payout)
  {
    id: "d-4",
    campaign_id: "c-closure",
    due_date: "2026-11-15",
    posting_date: "2026-11-20",
    payment_status: "paid",
    client_price: 80_000,
    payout: null,
    stage: { kind: "done" },
  },
];

describe("dashboard metrics and overview", () => {
  it("computes workspace metric cards, attention items, and campaign status distribution accurately", () => {
    const result = computeDashboardMetricsAndOverview({
      campaigns: sampleCampaigns,
      deals: sampleDeals,
      totalInfluencers: 42,
      publishedReels: 19,
      today: TODAY,
      includeFinancialAmounts: true,
    });

    expect(result.metrics).toEqual({
      activeCampaigns: 3, // c-live-1, c-live-2, c-closure (excludes planning/completed/archived)
      totalInfluencers: 42,
      activeBrands: 2, // b-1 and b-2 (distinct brands with live campaigns)
      publishedReels: 19,
    });

    expect(result.attention).toEqual({
      overdueDeliverables: 1, // only d-1 (d-2 is done, d-3 is dropped)
      overdueHref: "/campaigns/c-live-1",
      pendingPayoutCount: 2, // d-1 (60k) + d-2 (25k - 5k paid = 20k)
      pendingPayoutAmount: 80_000,
      campaignsAwaitingClosure: 1, // c-closure
    });

    expect(result.campaignOverview.total).toBe(5); // excludes archived
    expect(result.campaignOverview.statuses.map((s) => [s.key, s.count])).toEqual([
      ["live", 2],
      ["pending_closure", 1],
      ["planning", 1],
      ["completed", 1],
    ]);
  });

  it("computes financial overview across periods and preserves missing-payout tracking", () => {
    const fin = computeDashboardFinancials(sampleCampaigns, sampleDeals, TODAY);

    expect(fin.this_month).toEqual({
      dealCount: 2, // d-1 + d-2 (d-3 dropped)
      comparableDealCount: 2,
      missingClientPrice: 0,
      missingPayout: 0,
      costToClient: 150_000,
      costToAgency: 85_000,
      profit: 65_000,
      profitPct: 43.3,
    });

    expect(fin.last_month).toEqual({
      dealCount: 1, // d-4
      comparableDealCount: 0, // d-4 is missing payout so profit is not falsely computed
      missingClientPrice: 0,
      missingPayout: 1,
      costToClient: 80_000,
      costToAgency: 0,
      profit: null,
      profitPct: null,
    });

    expect(fin.all_time.dealCount).toBe(3);
    expect(fin.all_time.comparableDealCount).toBe(2);
    expect(fin.all_time.missingPayout).toBe(1);
    expect(fin.all_time.costToClient).toBe(230_000);
    expect(fin.all_time.costToAgency).toBe(85_000);
    expect(fin.all_time.profit).toBe(65_000);
  });

  it("enforces viewer permission so financial queries and payout amounts are withheld", async () => {
    expect(canViewDashboardFinancials("owner")).toBe(true);
    expect(canViewDashboardFinancials("admin")).toBe(true);
    expect(canViewDashboardFinancials("member")).toBe(true);
    expect(canViewDashboardFinancials("viewer")).toBe(false);

    let dealsSelectedCols = "";
    const makeTableQuery = (table: string) => {
      const chain = {
        select: vi.fn((cols: string) => {
          if (table === "deals_thunder") dealsSelectedCols = cols;
          return chain;
        }),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        neq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { role: "viewer" }, error: null }),
        then: (resolve: (v: unknown) => void) => {
          if (table === "campaigns_thunder") {
            return Promise.resolve({ data: sampleCampaigns.slice(0, 1), error: null }).then(resolve);
          }
          if (table === "influencers_thunder") {
            return Promise.resolve({ count: 10, error: null }).then(resolve);
          }
          if (table === "posts_thunder") {
            return Promise.resolve({ data: [{ id: "p1", format: "reel", url: "https://instagram.com/reel/abc" }], error: null }).then(resolve);
          }
          if (table === "deals_thunder") {
            return Promise.resolve({ data: [sampleDeals[0]], error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return chain;
    };

    const db = { from: vi.fn((table: string) => makeTableQuery(table)) } as unknown as Db;
    const summary = await loadDashboardSummary(db, "ws-1", "user-1", TODAY);

    expect(dealsSelectedCols).not.toContain("client_price");
    expect(dealsSelectedCols).not.toContain("payout");
    expect(summary.financialOverview.authorized).toBe(false);
    expect(summary.financialOverview.data).toBeNull();
    expect(summary.attention.pendingPayoutAmount).toBeNull();
    expect(summary.metrics.activeCampaigns).toBe(1);
    expect(summary.metrics.totalInfluencers).toBe(10);
    expect(summary.metrics.publishedReels).toBe(1);
  });
});
