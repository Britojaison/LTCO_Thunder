import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getBrand } from "@/lib/services/brands";
import { getMemberRole } from "@/lib/services/imports";
import { signedUrls } from "@/lib/services/storage";
import { ServiceError } from "@/lib/services/errors";
import { ConfirmButton } from "@/components/confirm-button";
import { Card } from "@/components/ui";
import { BrandForm } from "../../brand-form";
import { deleteBrandAction, updateBrandAction } from "../../actions";

export const metadata = { title: "Edit brand" };

export default function EditBrandPage({ params }: PageProps<"/brands/[id]/edit">) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Edit brand</h1>
      <ThunderLoadingBoundary><Edit params={params} /></ThunderLoadingBoundary>
    </section>
  );
}

async function Edit({ params }: { params: PageProps<"/brands/[id]/edit">["params"] }) {
  const { id } = await params;
  const { db, workspace, user } = await requireWorkspace();
  const [brand, role] = await Promise.all([
    getBrand(db, workspace.id, id).catch((e) => {
      if (e instanceof ServiceError && e.code === "not_found") notFound();
      throw e;
    }),
    getMemberRole(db, workspace.id, user.id).catch(() => "member" as const),
  ]);
  const urls = await signedUrls(db, [brand.logo_path]);
  const canManage = role !== "viewer";

  return (
    <div className="space-y-6">
      <BrandForm
        action={updateBrandAction.bind(null, id)}
        initial={brand}
        logoUrl={brand.logo_path ? urls[brand.logo_path] : undefined}
        cancelHref={`/brands/${id}`}
        submitLabel="Save changes"
      />
      {canManage && (
        <Card title="Danger zone" className="max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[#18181B]">Delete brand</p>
              <p className="text-xs text-[#64748B]">
                Soft-deletes this brand from your workspace. Existing campaign records are preserved.
              </p>
            </div>
            <ConfirmButton
              label="Delete brand"
              confirmText={`Delete ${brand.name}? This will remove it from your active brands list.`}
              action={deleteBrandAction.bind(null, id)}
            />
          </div>
        </Card>
      )}
    </div>
  );
}
