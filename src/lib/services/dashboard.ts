import "server-only";
import type { Db } from "@/lib/supabase/server";
import { getMemberRole, type MemberRole } from "./imports";

/**
 * Toggle for the experimental Financial Overview card on /dashboard.
 * Set NEXT_PUBLIC_DASHBOARD_FINANCIAL_OVERVIEW="false" to disable without code changes.
 */
export const ENABLE_DASHBOARD_FINANCIAL_OVERVIEW =
  process.env.NEXT_PUBLIC_DASHBOARD_FINANCIAL_OVERVIEW !== "false";

export type DashboardCampaignRow = {
  id: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  brand_id: string | null;
  created_at?: string | null;
};

export type DashboardDealRow = {
  id: string;
  campaign_id: string;
  due_date: string | null;
  posting_date: string | null;
  payment_status: string | null;
  created_at?: string | null;
  stage?: { kind?: string | null } | Array<{ kind?: string | null }> | null;
  client_price?: number | null;
  payout?: number | null;
  amount_paid?: number | null;
};

export type DashboardStatusSlice = {
  key: "planning" | "live" | "pending_closure" | "completed";
  label: string;
  count: number;
  color: string;
  href: string;
};

export type DashboardFinancialPeriod = "this_month" | "last_month" | "all_time";

export type DashboardFinancialBucket = {
  dealCount: number;
  comparableDealCount: number;
  missingClientPrice: number;
  missingPayout: number;
  costToClient: number;
  costToAgency: number;
  profit: number | null;
  profitPct: number | null;
};

export type DashboardSummary = {
  metrics: {
    activeCampaigns: number | null;
    totalInfluencers: number | null;
    activeBrands: number | null;
    publishedReels: number | null;
  };
  attention: {
    overdueDeliverables: number;
    overdueHref: string;
    pendingPayoutCount: number;
    pendingPayoutAmount: number | null;
    campaignsAwaitingClosure: number;
  };
  campaignOverview: {
    total: number;
    statuses: DashboardStatusSlice[];
  };
  financialOverview: {
    enabled: boolean;
    authorized: boolean;
    data: Record<DashboardFinancialPeriod, DashboardFinancialBucket> | null;
  };
  partialErrors: {
    campaigns: boolean;
    influencers: boolean;
    reels: boolean;
    deals: boolean;
    financials: boolean;
  };
};

export function canViewDashboardFinancials(role: MemberRole): boolean {
  return role !== "viewer";
}

function one<T>(v: T | T[] | null | undefined): T | undefined {
  return Array.isArray(v) ? v[0] : (v ?? undefined);
}

export function isReelPostRecord(post: { format?: string | null; url?: string | null }): boolean {
  return post.format === "reel" || /instagram\.com\/(?:[^/]+\/)?reel\//i.test(post.url ?? "");
}

export function isAwaitingClosure(status: string, endDate: string | null, today: string): boolean {
  return status === "live" && endDate !== null && endDate < today;
}

export function getMonthPrefix(baseDate: string, offsetMonths = 0): string {
  const [yStr, mStr] = baseDate.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1 + offsetMonths;
  const d = new Date(Date.UTC(year, monthIdx, 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function computeDashboardMetricsAndOverview(input: {
  campaigns: DashboardCampaignRow[];
  deals: DashboardDealRow[];
  totalInfluencers: number | null;
  publishedReels: number | null;
  today: string;
  includeFinancialAmounts: boolean;
}) {
  const { campaigns, deals, totalInfluencers, publishedReels, today, includeFinancialAmounts } = input;
  const nonArchived = campaigns.filter((c) => c.status !== "archived");
  const campaignMap = new Map(nonArchived.map((c) => [c.id, c]));

  let planningCount = 0;
  let liveOngoingCount = 0;
  let pendingClosureCount = 0;
  let completedCount = 0;
  const activeBrandIds = new Set<string>();

  for (const c of nonArchived) {
    if (c.status === "planning") {
      planningCount++;
    } else if (c.status === "live") {
      if (c.brand_id) activeBrandIds.add(c.brand_id);
      if (isAwaitingClosure(c.status, c.end_date, today)) {
        pendingClosureCount++;
      } else {
        liveOngoingCount++;
      }
    } else if (c.status === "completed") {
      completedCount++;
    }
  }

  const activeCampaigns = liveOngoingCount + pendingClosureCount;

  const statuses: DashboardStatusSlice[] = [
    { key: "live", label: "Live (ongoing)", count: liveOngoingCount, color: "#15803D", href: "/campaigns?status=live" },
    { key: "pending_closure", label: "Pending closure / Review", count: pendingClosureCount, color: "#D97706", href: "/campaigns?status=pending_closure" },
    { key: "planning", label: "Planning", count: planningCount, color: "#2563EB", href: "/campaigns?status=planning" },
    { key: "completed", label: "Completed", count: completedCount, color: "#64748B", href: "/campaigns?status=completed" },
  ];

  let overdueDeliverables = 0;
  const overdueCampaignIds = new Set<string>();
  let pendingPayoutCount = 0;
  let pendingPayoutAmount = 0;

  for (const d of deals) {
    const campaign = campaignMap.get(d.campaign_id);
    if (!campaign) continue;
    const stageKind = one(d.stage)?.kind ?? "open";
    if (stageKind === "dropped") continue;

    if (
      (campaign.status === "planning" || campaign.status === "live") &&
      stageKind === "open" &&
      d.due_date !== null &&
      d.due_date < today
    ) {
      overdueDeliverables++;
      overdueCampaignIds.add(campaign.id);
    }

    if (d.payment_status === "pending" || d.payment_status === "partly_paid") {
      const payoutVal = d.payout === null || d.payout === undefined ? null : Number(d.payout);
      const paidVal = d.amount_paid === null || d.amount_paid === undefined ? 0 : Number(d.amount_paid);
      if (includeFinancialAmounts) {
        if (payoutVal !== null && payoutVal > 0) {
          const unpaid = Math.max(0, payoutVal - paidVal);
          if (unpaid > 0) {
            pendingPayoutCount++;
            pendingPayoutAmount += unpaid;
          }
        }
      } else {
        pendingPayoutCount++;
      }
    }
  }

  const overdueHref =
    overdueCampaignIds.size === 1
      ? `/campaigns/${Array.from(overdueCampaignIds)[0]}`
      : "/campaigns?status=live";

  return {
    metrics: {
      activeCampaigns,
      totalInfluencers,
      activeBrands: activeBrandIds.size,
      publishedReels,
    },
    attention: {
      overdueDeliverables,
      overdueHref,
      pendingPayoutCount,
      pendingPayoutAmount: includeFinancialAmounts ? pendingPayoutAmount : null,
      campaignsAwaitingClosure: pendingClosureCount,
    },
    campaignOverview: {
      total: planningCount + liveOngoingCount + pendingClosureCount + completedCount,
      statuses,
    },
  };
}

function summarizeDealsBucket(deals: DashboardDealRow[]): DashboardFinancialBucket {
  let dealCount = 0;
  let comparableDealCount = 0;
  let missingClientPrice = 0;
  let missingPayout = 0;
  let costToClient = 0;
  let costToAgency = 0;
  let comparableClient = 0;
  let comparableAgency = 0;

  for (const d of deals) {
    dealCount++;
    const cp = d.client_price === null || d.client_price === undefined ? null : Number(d.client_price);
    const po = d.payout === null || d.payout === undefined ? null : Number(d.payout);
    if (cp === null) missingClientPrice++;
    else costToClient += cp;
    if (po === null) missingPayout++;
    else costToAgency += po;

    if (cp !== null && po !== null) {
      comparableDealCount++;
      comparableClient += cp;
      comparableAgency += po;
    }
  }

  const profit = comparableDealCount > 0 ? comparableClient - comparableAgency : null;
  const profitPct =
    comparableDealCount > 0 && comparableClient > 0
      ? Math.round(((comparableClient - comparableAgency) / comparableClient) * 1000) / 10
      : null;

  return {
    dealCount,
    comparableDealCount,
    missingClientPrice,
    missingPayout,
    costToClient,
    costToAgency,
    profit,
    profitPct,
  };
}

export function computeDashboardFinancials(
  campaigns: DashboardCampaignRow[],
  deals: DashboardDealRow[],
  today: string,
): Record<DashboardFinancialPeriod, DashboardFinancialBucket> {
  const activeCampaignMap = new Map(
    campaigns.filter((c) => c.status !== "archived").map((c) => [c.id, c]),
  );
  const eligibleDeals = deals.filter((d) => {
    if (!activeCampaignMap.has(d.campaign_id)) return false;
    const stageKind = one(d.stage)?.kind ?? "open";
    return stageKind !== "dropped";
  });

  const thisMonthPrefix = getMonthPrefix(today, 0);
  const lastMonthPrefix = getMonthPrefix(today, -1);

  const dealDateOf = (d: DashboardDealRow): string => {
    const campaign = activeCampaignMap.get(d.campaign_id);
    const raw = d.posting_date ?? campaign?.start_date ?? d.created_at ?? "";
    return raw.slice(0, 7);
  };

  return {
    this_month: summarizeDealsBucket(eligibleDeals.filter((d) => dealDateOf(d) === thisMonthPrefix)),
    last_month: summarizeDealsBucket(eligibleDeals.filter((d) => dealDateOf(d) === lastMonthPrefix)),
    all_time: summarizeDealsBucket(eligibleDeals),
  };
}

/**
 * Loads workspace-scoped dashboard metrics with section-level fault isolation
 * and server-enforced financial permissions.
 */
export async function loadDashboardSummary(
  db: Db,
  workspaceId: string,
  userId: string,
  todayOverride?: string,
): Promise<DashboardSummary> {
  const today = todayOverride ?? new Date().toISOString().slice(0, 10);

  const rolePromise = getMemberRole(db, workspaceId, userId).catch((): MemberRole => "viewer");

  const campaignsPromise = db
    .from("campaigns_thunder")
    .select("id, status, start_date, end_date, brand_id, created_at")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .neq("status", "archived");

  const influencersPromise = db
    .from("influencers_thunder")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null);

  const postsPromise = db
    .from("posts_thunder")
    .select("id, format, url")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null);

  const role = await rolePromise;
  const authorized = canViewDashboardFinancials(role);
  const showFinancials = ENABLE_DASHBOARD_FINANCIAL_OVERVIEW && authorized;

  const dealCols = authorized
    ? "id, campaign_id, due_date, posting_date, payment_status, created_at, client_price, payout, amount_paid, stage:pipeline_stages_thunder(kind)"
    : "id, campaign_id, due_date, posting_date, payment_status, created_at, stage:pipeline_stages_thunder(kind)";

  const dealsPromise = db
    .from("deals_thunder")
    .select(dealCols)
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null);

  const [campaignsRes, influencersRes, postsRes, dealsRes] = await Promise.all([
    campaignsPromise,
    influencersPromise,
    postsPromise,
    dealsPromise,
  ]);

  const campaigns = campaignsRes.error ? [] : ((campaignsRes.data ?? []) as unknown as DashboardCampaignRow[]);
  const totalInfluencers = influencersRes.error ? null : (influencersRes.count ?? 0);
  const posts = postsRes.error ? [] : ((postsRes.data ?? []) as Array<{ id: string; format: string | null; url: string | null }>);
  const publishedReels = postsRes.error ? null : posts.filter(isReelPostRecord).length;
  const deals = dealsRes.error ? [] : ((dealsRes.data ?? []) as unknown as DashboardDealRow[]);

  const computed = computeDashboardMetricsAndOverview({
    campaigns,
    deals,
    totalInfluencers,
    publishedReels,
    today,
    includeFinancialAmounts: authorized,
  });

  const financialData =
    showFinancials && !campaignsRes.error && !dealsRes.error
      ? computeDashboardFinancials(campaigns, deals, today)
      : null;

  return {
    metrics: {
      activeCampaigns: campaignsRes.error ? null : computed.metrics.activeCampaigns,
      totalInfluencers: computed.metrics.totalInfluencers,
      activeBrands: campaignsRes.error ? null : computed.metrics.activeBrands,
      publishedReels: computed.metrics.publishedReels,
    },
    attention: computed.attention,
    campaignOverview: computed.campaignOverview,
    financialOverview: {
      enabled: ENABLE_DASHBOARD_FINANCIAL_OVERVIEW,
      authorized,
      data: financialData,
    },
    partialErrors: {
      campaigns: Boolean(campaignsRes.error),
      influencers: Boolean(influencersRes.error),
      reels: Boolean(postsRes.error),
      deals: Boolean(dealsRes.error),
      financials: showFinancials && (Boolean(campaignsRes.error) || Boolean(dealsRes.error)),
    },
  };
}
