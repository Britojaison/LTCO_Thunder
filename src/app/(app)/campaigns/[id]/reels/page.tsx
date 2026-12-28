import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign } from "@/lib/services/campaigns";
import { listWorkspaceReels } from "@/lib/services/reels";
import { ServiceError } from "@/lib/services/errors";
import { btnPrimary } from "@/components/ui";
import { RefreshPostsButton } from "@/components/instagram";
import { CampaignTabs } from "../../campaign-tabs";
import { ReelsClient } from "../../../reels/reels-client";
import { CampaignImportReelsModal } from "./campaign-import-reels-modal";

export const metadata = { title: "Campaign Reels" };

export default function CampaignReelsPage({ params }: PageProps<"/campaigns/[id]/reels">) {
  return (
    <ThunderLoadingBoundary>
      <CampaignReelsLoader params={params} />
    </ThunderLoadingBoundary>
  );
}

async function CampaignReelsLoader({
  params,
}: {
  params: PageProps<"/campaigns/[id]/reels">["params"];
}) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  const reelsData = await listWorkspaceReels(db, workspace.id, { campaignId: id });

  return (
    <section className="space-y-6">
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3 md:items-end">
        <div className="flex flex-wrap items-center gap-3 md:justify-self-start">
          <Link href={`/campaigns/${id}/add`} className={btnPrimary}>
            Add influencer
          </Link>
          <CampaignImportReelsModal
            campaignId={id}
            campaignName={campaign.name}
            campaignStatus={campaign.status}
          />
          <RefreshPostsButton campaignId={id} label="Refresh posts" compact />
        </div>

        <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-[#18181B] sm:text-[36px] md:justify-self-center">
          {campaign.name}
        </h1>

        <div className="flex items-center gap-2.5 md:justify-self-end">
          {campaign.brand?.name && (
            <Link
              href={`/brands/${campaign.brand_id}`}
              className="text-sm font-medium leading-none text-[#18181B] transition hover:text-[#FA7929] sm:text-base"
            >
              {campaign.brand.name}
            </Link>
          )}
        </div>
      </div>

      <CampaignTabs id={id} active="reels" compact reelsCount={reelsData.reels.length} />

      <ReelsClient
        data={reelsData}
        lockedCampaignId={id}
        campaignStatus={campaign.status}
        emptyStateMessage="No reels recorded for this campaign yet."
      />
    </section>
  );
}
