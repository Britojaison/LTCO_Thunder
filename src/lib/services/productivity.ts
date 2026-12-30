import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb } from "./errors";

export type RecentViewEntityType = "campaign" | "influencer" | "brand";

export type RecentViewItem = {
  id: string;
  entityType: RecentViewEntityType;
  entityId: string;
  title: string;
  subtitle: string | null;
  href: string;
  viewedAt: string;
};

function isMissingProductivityTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /user_pinned_campaigns_thunder|user_favourite_influencers_thunder|user_recent_views_thunder/i.test(
      error.message ?? "",
    )
  );
}

export async function listPinnedCampaignIds(
  db: Db,
  workspaceId: string,
  userId: string,
): Promise<string[]> {
  const { data, error } = await db
    .from("user_pinned_campaigns_thunder")
    .select("campaign_id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .order("pinned_at", { ascending: false });

  if (isMissingProductivityTable(error)) return [];
  fromDb(error, "Loading pinned campaigns");
  return (data ?? []).map((r) => r.campaign_id as string);
}

export async function togglePinCampaign(
  db: Db,
  workspaceId: string,
  userId: string,
  campaignId: string,
): Promise<{ pinned: boolean }> {
  if (!z.uuid().safeParse(campaignId).success) {
    throw new ServiceError("Invalid campaign ID.", "validation");
  }

  const { data: existing, error: selErr } = await db
    .from("user_pinned_campaigns_thunder")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("campaign_id", campaignId)
    .maybeSingle();
  if (isMissingProductivityTable(selErr)) {
    throw new ServiceError(
      "Campaign pinning requires applying database migration 20261230000041_phase2_1_productivity.sql.",
      "db",
    );
  }
  fromDb(selErr, "Checking pinned campaign");

  if (existing?.id) {
    const { error: delErr } = await db
      .from("user_pinned_campaigns_thunder")
      .delete()
      .eq("id", existing.id)
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId);
    fromDb(delErr, "Unpinning campaign");
    return { pinned: false };
  }

  const { error: insErr } = await db
    .from("user_pinned_campaigns_thunder")
    .insert({ workspace_id: workspaceId, user_id: userId, campaign_id: campaignId });
  if (insErr?.code === "23505") return { pinned: true };
  fromDb(insErr, "Pinning campaign");
  return { pinned: true };
}

export async function listFavouriteInfluencerIds(
  db: Db,
  workspaceId: string,
  userId: string,
): Promise<string[]> {
  const { data, error } = await db
    .from("user_favourite_influencers_thunder")
    .select("influencer_id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (isMissingProductivityTable(error)) return [];
  fromDb(error, "Loading favourite influencers");
  return (data ?? []).map((r) => r.influencer_id as string);
}

export async function toggleFavouriteInfluencer(
  db: Db,
  workspaceId: string,
  userId: string,
  influencerId: string,
): Promise<{ favourited: boolean }> {
  if (!z.uuid().safeParse(influencerId).success) {
    throw new ServiceError("Invalid influencer ID.", "validation");
  }

  const { data: existing, error: selErr } = await db
    .from("user_favourite_influencers_thunder")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("influencer_id", influencerId)
    .maybeSingle();
  fromDb(selErr, "Checking favourite influencer");

  if (existing?.id) {
    const { error: delErr } = await db
      .from("user_favourite_influencers_thunder")
      .delete()
      .eq("id", existing.id)
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId);
    fromDb(delErr, "Removing favourite influencer");
    return { favourited: false };
  }

  const { error: insErr } = await db
    .from("user_favourite_influencers_thunder")
    .insert({ workspace_id: workspaceId, user_id: userId, influencer_id: influencerId });
  if (insErr?.code === "23505") return { favourited: true };
  fromDb(insErr, "Saving favourite influencer");
  return { favourited: true };
}

export async function recordRecentView(
  db: Db,
  workspaceId: string,
  userId: string,
  entityType: RecentViewEntityType,
  entityId: string,
): Promise<void> {
  if (!z.uuid().safeParse(entityId).success) return;
  const { error } = await db
    .from("user_recent_views_thunder")
    .upsert(
      {
        workspace_id: workspaceId,
        user_id: userId,
        entity_type: entityType,
        entity_id: entityId,
        viewed_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,user_id,entity_type,entity_id" },
    );
  if (isMissingProductivityTable(error)) return;
  fromDb(error, "Recording recent view");
}

export async function listRecentViews(
  db: Db,
  workspaceId: string,
  userId: string,
  limit = 8,
): Promise<RecentViewItem[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 8);
  const { data: rows, error } = await db
    .from("user_recent_views_thunder")
    .select("id, entity_type, entity_id, viewed_at")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .order("viewed_at", { ascending: false })
    .limit(safeLimit * 2);

  if (isMissingProductivityTable(error)) return [];
  fromDb(error, "Loading recent views");

  const entries = (rows ?? []) as Array<{
    id: string;
    entity_type: RecentViewEntityType;
    entity_id: string;
    viewed_at: string;
  }>;
  if (entries.length === 0) return [];

  const campIds = entries.filter((e) => e.entity_type === "campaign").map((e) => e.entity_id);
  const infIds = entries.filter((e) => e.entity_type === "influencer").map((e) => e.entity_id);
  const brandIds = entries.filter((e) => e.entity_type === "brand").map((e) => e.entity_id);

  const [campsRes, infsRes, brandsRes] = await Promise.all([
    campIds.length
      ? db
          .from("campaigns_thunder")
          .select("id, name, status")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .in("id", campIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; status: string }> }),
    infIds.length
      ? db
          .from("influencers_thunder")
          .select("id, name, handle")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .in("id", infIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; handle: string | null }> }),
    brandIds.length
      ? db
          .from("brands_thunder")
          .select("id, name, category")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .in("id", brandIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; category: string | null }> }),
  ]);

  const campMap = new Map((campsRes.data ?? []).map((c) => [c.id, c]));
  const infMap = new Map((infsRes.data ?? []).map((i) => [i.id, i]));
  const brandMap = new Map((brandsRes.data ?? []).map((b) => [b.id, b]));

  const items: RecentViewItem[] = [];
  for (const row of entries) {
    if (items.length >= safeLimit) break;
    if (row.entity_type === "campaign") {
      const c = campMap.get(row.entity_id);
      if (!c) continue;
      items.push({
        id: row.id,
        entityType: "campaign",
        entityId: c.id,
        title: c.name,
        subtitle: `Campaign · ${c.status}`,
        href: `/campaigns/${c.id}`,
        viewedAt: row.viewed_at,
      });
    } else if (row.entity_type === "influencer") {
      const inf = infMap.get(row.entity_id);
      if (!inf) continue;
      items.push({
        id: row.id,
        entityType: "influencer",
        entityId: inf.id,
        title: inf.name,
        subtitle: inf.handle ? `@${inf.handle}` : "Influencer",
        href: `/influencers/${inf.id}`,
        viewedAt: row.viewed_at,
      });
    } else if (row.entity_type === "brand") {
      const b = brandMap.get(row.entity_id);
      if (!b) continue;
      items.push({
        id: row.id,
        entityType: "brand",
        entityId: b.id,
        title: b.name,
        subtitle: b.category || "Brand",
        href: `/brands/${b.id}`,
        viewedAt: row.viewed_at,
      });
    }
  }
  return items;
}

export async function clearRecentViews(
  db: Db,
  workspaceId: string,
  userId: string,
): Promise<void> {
  const { error } = await db
    .from("user_recent_views_thunder")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId);
  if (isMissingProductivityTable(error)) return;
  fromDb(error, "Clearing recent views");
}
