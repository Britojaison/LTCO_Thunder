import { Suspense } from "react";
import { requireWorkspace } from "@/lib/auth";
import { listOpenCampaigns } from "@/lib/services/campaigns";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { QuickAddClient } from "./quick-add-client";

export const metadata = { title: "Quick Add" };

export default function QuickAddPage() {
  return (
    <ThunderLoadingBoundary message="Loading Quick Add...">
      <Suspense fallback={null}>
        <QuickAddContent />
      </Suspense>
    </ThunderLoadingBoundary>
  );
}

async function QuickAddContent() {
  const { db, workspace } = await requireWorkspace();

  const [campaigns, influencersRes, recentInflRes, recentPostsRes] = await Promise.all([
    listOpenCampaigns(db, workspace.id).catch(() => []),
    db
      .from("influencers_thunder")
      .select("id, name, handle")
      .eq("workspace_id", workspace.id)
      .is("deleted_at", null)
      .order("name")
      .limit(100),
    db
      .from("influencers_thunder")
      .select("id, name, handle, created_at")
      .eq("workspace_id", workspace.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(4),
    db
      .from("posts_thunder")
      .select("id, url, created_at, deal:deals_thunder(campaign_id)")
      .eq("workspace_id", workspace.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(4),
  ]);

  const influencers = (influencersRes.data ?? []) as Array<{
    id: string;
    name: string;
    handle: string;
  }>;

  const recentInfluencers = (
    (recentInflRes.data ?? []) as Array<{ id: string; name: string; handle: string }>
  ).map((i) => ({
    id: i.id,
    kind: "influencer" as const,
    title: i.name,
    subtitle: `@${i.handle}`,
    href: `/influencers/${i.id}`,
  }));

  const recentReels = (
    (recentPostsRes.data ?? []) as Array<{
      id: string;
      url: string;
      deal?: { campaign_id?: string } | Array<{ campaign_id?: string }> | null;
    }>
  ).map((p) => {
    const deal = Array.isArray(p.deal) ? p.deal[0] : p.deal;
    return {
      id: p.id,
      kind: "reel" as const,
      title: p.url.replace(/^https?:\/\/(www\.)?/, ""),
      subtitle: "Campaign Reel",
      href: deal?.campaign_id ? `/campaigns/${deal.campaign_id}/reels` : "/reels",
    };
  });

  return (
    <QuickAddClient
      campaigns={campaigns.map((c) => ({ id: c.id, name: c.name }))}
      influencers={influencers}
      recent={[...recentInfluencers, ...recentReels].slice(0, 6)}
    />
  );
}
