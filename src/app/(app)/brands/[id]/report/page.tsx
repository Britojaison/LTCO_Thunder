import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getBrand } from "@/lib/services/brands";
import { loadBrandReport } from "@/lib/services/brand-reports";
import { ServiceError } from "@/lib/services/errors";
import { BrandReportWorkspace } from "./workspace";

export const metadata = { title: "Client report" };

export default function BrandReportPage({ params }: PageProps<"/brands/[id]/report">) {
  return <Suspense fallback={<p className="text-sm text-slate-500">Loading client report…</p>}><Report params={params} /></Suspense>;
}

async function Report({ params }: { params: PageProps<"/brands/[id]/report">["params"] }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const brand = await getBrand(db, workspace.id, id).catch((error) => {
    if (error instanceof ServiceError && error.code === "not_found") notFound();
    throw error;
  });
  const data = await loadBrandReport(db, workspace.id, brand.id, brand.logo_path);
  return <BrandReportWorkspace key={brand.id} brandId={brand.id} data={{ ...data, brandName: brand.name }}
    initialTemplate={brand.reportTemplate} canSaveTemplate={brand.canSaveReportTemplate} />;
}
