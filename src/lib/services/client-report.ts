import "server-only";
import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { memberName, type Member } from "./campaigns";
import { ServiceError, fromDb } from "./errors";
import { reportConfigSchema } from "./report-config";

export type ClientReportSummary = {
  campaign_id: string;
  campaign_name: string;
  brand_name: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  poc: string | null;
  objective: string | null;
  total_influencers: number;
  total_followers: number;
  total_client_budget: number;
};

export type ClientReportLineItem = {
  influencer_id: string;
  name: string;
  handle: string;
  profile_url: string;
  platform: "instagram" | "youtube" | "facebook" | "other";
  followers: number | null;
  location: string | null;
  tier: string | null;
  cost_to_client: number | null;
  deliverables: {
    reel: number;
    story: number;
    carousel: number;
    collab: number;
    items: { format: string; count: number }[];
  };
  post_url: string | null;
  deliverable_status: string;
};

export type CampaignClientReportPayload = {
  campaign_summary: ClientReportSummary;
  influencers: ClientReportLineItem[];
};

const one = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

/**
 * Ensures an initial Client Report row exists in `reports_thunder` for a campaign.
 * Safe to call repeatedly (no-op if one already exists).
 */
export async function ensureInitialCampaignReport(
  db: Db,
  workspaceId: string,
  userId: string,
  campaignId: string,
  title?: string | null,
): Promise<string | null> {
  if (!z.uuid().safeParse(campaignId).success) return null;
  try {
    const { data: existing, error: checkErr } = await db
      .from("reports_thunder")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("campaign_id", campaignId)
      .limit(1)
      .maybeSingle();
    if (checkErr) return null;
    if (existing?.id) return existing.id as string;

    const { data: inserted, error: insertErr } = await db
      .from("reports_thunder")
      .insert({
        workspace_id: workspaceId,
        campaign_id: campaignId,
        config: reportConfigSchema.parse({}),
        status: "ready",
        title: title?.trim() || null,
        created_by: userId,
      })
      .select("id")
      .single();
    if (insertErr) return null;
    return (inserted?.id as string) ?? null;
  } catch {
    return null;
  }
}

/**
 * Dynamically aggregates a client-safe Campaign Client Report from campaigns, brands,
 * deals, influencers, stages, and optional posts. Never selects or exposes internal
 * agency cost (payout), profit, margin, or internal payment notes.
 */
export async function getCampaignClientReport(
  db: Db,
  workspaceId: string,
  campaignId: string,
): Promise<CampaignClientReportPayload> {
  if (!z.uuid().safeParse(campaignId).success) {
    throw new ServiceError("Campaign not found", "not_found");
  }

  const { data: camp, error: campErr } = await db
    .from("campaigns_thunder")
    .select(
      "id, name, status, start_date, end_date, objective, brand:brands_thunder(name), poc:workspace_members_thunder(full_name, email)",
    )
    .eq("workspace_id", workspaceId)
    .eq("id", campaignId)
    .is("deleted_at", null)
    .maybeSingle();
  fromDb(campErr, "Loading campaign report");
  if (!camp) throw new ServiceError("Campaign not found", "not_found");

  const { data: dealRows, error: dealsErr } = await db
    .from("deals_thunder")
    .select(
      "id, influencer_id, client_price, deliverables, influencer:influencers_thunder(id, name, handle, profile_url, youtube_channel_url, facebook_profile_url, followers, city, platform_tiers), stage:pipeline_stages_thunder(name, kind)",
    )
    .eq("workspace_id", workspaceId)
    .eq("campaign_id", campaignId)
    .is("deleted_at", null)
    .order("created_at");
  fromDb(dealsErr, "Loading campaign influencers");

  const activeDeals = (dealRows ?? []).filter((d) => {
    const stage = one(d.stage as unknown as { name?: string; kind?: string } | { name?: string; kind?: string }[]);
    return stage?.kind !== "dropped";
  });

  const dealIds = activeDeals.map((d) => d.id as string);
  const postByDeal = new Map<string, string>();
  if (dealIds.length > 0) {
    const { data: postRows } = await db
      .from("posts_thunder")
      .select("deal_id, url, posted_at")
      .eq("workspace_id", workspaceId)
      .in("deal_id", dealIds)
      .is("deleted_at", null)
      .order("posted_at", { ascending: false, nullsFirst: false });
    for (const p of postRows ?? []) {
      const dId = p.deal_id as string;
      if (!postByDeal.has(dId) && typeof p.url === "string" && p.url) {
        postByDeal.set(dId, p.url);
      }
    }
  }

  const influencers: ClientReportLineItem[] = [];
  let totalFollowers = 0;
  let totalClientBudget = 0;

  for (const d of activeDeals) {
    const inf = one(
      d.influencer as unknown as
        | {
            id?: string;
            name?: string;
            handle?: string;
            profile_url?: string | null;
            youtube_channel_url?: string | null;
            facebook_profile_url?: string | null;
            followers?: number | null;
            city?: string | null;
            platform_tiers?: { overall?: string | null } | null;
          }
        | undefined,
    );
    if (!inf?.id) continue;

    const stage = one(d.stage as unknown as { name?: string; kind?: string } | undefined);
    const items = Array.isArray(d.deliverables) ? (d.deliverables as { format: string; count: number }[]) : [];
    const countOf = (fmt: string) =>
      items.reduce((sum, item) => (item.format === fmt ? sum + Number(item.count || 0) : sum), 0);

    const handle = (inf.handle ?? "").replace(/^@/, "");
    const platform: ClientReportLineItem["platform"] = handle || inf.profile_url
      ? "instagram"
      : inf.youtube_channel_url
        ? "youtube"
        : inf.facebook_profile_url
          ? "facebook"
          : "other";
    const profileUrl =
      inf.profile_url ||
      (handle ? `https://www.instagram.com/${handle}/` : "") ||
      inf.youtube_channel_url ||
      inf.facebook_profile_url ||
      "";

    const followers = inf.followers !== null && inf.followers !== undefined ? Number(inf.followers) : null;
    const costToClient = d.client_price !== null && d.client_price !== undefined ? Number(d.client_price) : null;

    if (followers !== null) totalFollowers += followers;
    if (costToClient !== null) totalClientBudget += costToClient;

    influencers.push({
      influencer_id: inf.id,
      name: inf.name ?? "",
      handle,
      profile_url: profileUrl,
      platform,
      followers,
      location: inf.city ?? null,
      tier: inf.platform_tiers?.overall ?? null,
      cost_to_client: costToClient,
      deliverables: {
        reel: countOf("reel"),
        story: countOf("story"),
        carousel: countOf("carousel"),
        collab: countOf("collab"),
        items,
      },
      post_url: postByDeal.get(d.id as string) ?? null,
      deliverable_status: stage?.name ?? "Shortlisted",
    });
  }

  const brand = one(camp.brand as unknown as { name?: string } | undefined);
  const poc = one(camp.poc as unknown as Member | undefined);

  return {
    campaign_summary: {
      campaign_id: camp.id as string,
      campaign_name: camp.name as string,
      brand_name: brand?.name ?? "",
      status: camp.status as string,
      start_date: (camp.start_date as string | null) ?? null,
      end_date: (camp.end_date as string | null) ?? null,
      poc: memberName(poc),
      objective: (camp.objective as string | null) ?? null,
      total_influencers: influencers.length,
      total_followers: totalFollowers,
      total_client_budget: totalClientBudget,
    },
    influencers,
  };
}
