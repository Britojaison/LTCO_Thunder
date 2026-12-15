import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { getBrand } from "@/lib/services/brands";
import { loadBrandReport } from "@/lib/services/brand-reports";
import { getCampaign } from "@/lib/services/campaigns";
import { ServiceError } from "@/lib/services/errors";
import { BrandReportWorkspace } from "@/app/(app)/brands/[id]/report/workspace";

export const metadata = { title: "Client report" };

export default function ReportPage({ params }: PageProps<"/campaigns/[id]/report">) {
  return <ThunderLoadingBoundary><Report params={params} /></ThunderLoadingBoundary>;
}

async function Report({ params }: { params: PageProps<"/campaigns/[id]/report">["params"] }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  let campaign: Awaited<ReturnType<typeof getCampaign>> | null = null;
  try {
    campaign = await getCampaign(db, workspace.id, id);
  } catch (e) {
    if (!(e instanceof ServiceError && e.code === "not_found")) throw e;
  }

  if (!campaign) {
    return (
      <section className="glass-card mx-auto max-w-xl p-6 text-center space-y-3">
        <h1 className="text-xl font-semibold text-slate-900">Campaign not found</h1>
        <p className="text-sm text-slate-600">
          This campaign may have been deleted or belongs to a different workspace.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link href="/campaigns" className="rounded-xl bg-[#ff5a1f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e64a13]">
            Back to Campaigns
          </Link>
          <Link href="/reports" className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            View Reports
          </Link>
        </div>
      </section>
    );
  }

  const brand = await getBrand(db, workspace.id, campaign.brand_id);
  const brandData = await loadBrandReport(db, workspace.id, brand.id, brand.logo_path);

  return (
    <BrandReportWorkspace
      key={id}
      brandId={brand.id}
      campaignId={id}
      campaignHeader={{
        name: campaign.name,
        brandId: campaign.brand_id,
        brandName: campaign.brand?.name ?? brand.name,
      }}
      data={{ ...brandData, brandName: brand.name }}
      initialTemplate={brand.reportTemplate}
      canSaveTemplate={brand.canSaveReportTemplate}
    />
  );
}
