import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign } from "@/lib/services/campaigns";
import { campaignPerformance } from "@/lib/services/posts";
import { ServiceError } from "@/lib/services/errors";
import { PerformanceWorkspace, type PerformanceRowItem } from "./performance-workspace";

export const metadata = { title: "Performance" };

export default function PerformancePage({
  params,
  searchParams,
}: PageProps<"/campaigns/[id]/performance">) {
  return (
    <ThunderLoadingBoundary>
      <Perf params={params} searchParams={searchParams} />
    </ThunderLoadingBoundary>
  );
}

async function Perf({
  params,
  searchParams,
}: {
  params: PageProps<"/campaigns/[id]/performance">["params"];
  searchParams: PageProps<"/campaigns/[id]/performance">["searchParams"];
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const basis = sp.basis === "payout" ? "payout" : "client";
  const { db, workspace } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  const rows = (await campaignPerformance(db, workspace.id, id)) as unknown as PerformanceRowItem[];

  return (
    <PerformanceWorkspace
      campaignId={id}
      campaignName={campaign.name}
      brandId={campaign.brand_id}
      brandName={campaign.brand?.name}
      basis={basis}
      rows={rows}
    />
  );
}
