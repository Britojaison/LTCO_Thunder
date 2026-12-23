import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign } from "@/lib/services/campaigns";
import { brandProducts, listDeals, listStages } from "@/lib/services/deals";
import { loadCreatorCardImages } from "@/lib/services/influencers";
import { ServiceError } from "@/lib/services/errors";
import { btnPrimary } from "@/components/ui";
import { CampaignTabs } from "../../campaign-tabs";
import { QuickAdd } from "../../quick-add";
import { Board } from "./board";

export const metadata = { title: "Pipeline" };

export default function PipelinePage({ params }: PageProps<"/campaigns/[id]/pipeline">) {
  return <ThunderLoadingBoundary><Pipeline params={params} /></ThunderLoadingBoundary>;
}

async function Pipeline({ params }: { params: PageProps<"/campaigns/[id]/pipeline">["params"] }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  const [stages, deals, products] = await Promise.all([
    listStages(db, workspace.id),
    listDeals(db, workspace.id, id),
    brandProducts(db, workspace.id, campaign.brand_id),
  ]);
  const creatorIds = [...new Set(deals.map((d) => d.influencer?.id).filter((x): x is string => Boolean(x)))];
  const images = await loadCreatorCardImages(db, workspace.id, creatorIds);
  const avatarUrls: Record<string, string> = {};
  for (const [cid, img] of Object.entries(images)) {
    const src = img.portrait || img.instagram;
    if (src) avatarUrls[cid] = src;
  }

  return (
    <section className="space-y-3">
      {/* Row 1: Action pill (left) · Campaign title (center) · Brand (right) */}
      <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-3 md:items-end">
        <div className="flex flex-wrap items-center gap-3 md:justify-self-start">
          <Link href={`/campaigns/${id}/add`} className={btnPrimary}>
            Add from databank
          </Link>
        </div>

        <h1 className="text-center text-2xl font-medium leading-none tracking-normal text-[#18181B] sm:text-[32px] md:justify-self-center">
          {campaign.name}
        </h1>

        <div className="flex items-center gap-2.5 md:justify-self-end">
          <Link
            href={`/brands/${campaign.brand_id}`}
            className="text-sm font-medium leading-none text-[#18181B] transition hover:text-[#FA7929] sm:text-base"
          >
            {campaign.brand?.name}
          </Link>
        </div>
      </div>

      {/* Row 2: Tabs */}
      <CampaignTabs id={id} active="pipeline" compact />

      {/* Row 3: Quick add */}
      <div>
        <QuickAdd products={products} campaignId={id} />
      </div>

      {/* Row 4: 8 stage boards */}
      <Board campaignId={id} stages={stages} deals={deals} avatarUrls={avatarUrls} />
    </section>
  );
}
