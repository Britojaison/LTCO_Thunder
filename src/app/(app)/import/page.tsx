import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { isGoogleSheetsApiConfigured } from "@/lib/import/google-sheets";
import { DEFAULT_MAX_FILE_BYTES, DEFAULT_MAX_ROWS } from "@/lib/import/parser";
import {
  getMemberRole,
  listImportJobs,
  listMappingTemplates,
} from "@/lib/services/imports";
import { listBrands } from "@/lib/services/brands";
import { listCampaigns, memberName } from "@/lib/services/campaigns";
import { listMembers } from "@/lib/services/team";
import { ImportWizard } from "./import-wizard";

export const metadata = { title: "Import Campaign" };

export default function Page({ searchParams }: PageProps<"/import">) {
  return (
    <ThunderLoadingBoundary message="Loading import workspace…">
      <ImportPageContent searchParams={searchParams} />
    </ThunderLoadingBoundary>
  );
}

async function ImportPageContent({
  searchParams,
}: {
  searchParams: PageProps<"/import">["searchParams"];
}) {
  const sp = await searchParams;
  const preselectedCampaignId = typeof sp.campaignId === "string" ? sp.campaignId : undefined;
  const { db, workspace, user } = await requireWorkspace();
  const [templates, jobs, role, brands, campaigns, team] = await Promise.all([
    listMappingTemplates(db, workspace.id).catch(() => []),
    listImportJobs(db, workspace.id).catch((err) => {
      console.error("[import/page] Failed to load import history:", err);
      return [];
    }),
    getMemberRole(db, workspace.id, user.id).catch(() => "admin" as const),
    listBrands(db, workspace.id).catch(() => []),
    listCampaigns(db, workspace.id).catch(() => []),
    listMembers(db, workspace.id).catch(() => []),
  ]);

  return (
    <ImportWizard
      initialTemplates={templates}
      initialJobs={jobs}
      brands={brands.map((b) => ({ id: b.id, name: b.name }))}
      campaigns={campaigns.map((c) => ({
        id: c.id as string,
        name: c.name as string,
        brandName: (c.brand as { name?: string } | null)?.name ?? null,
        status: (c.status as string) ?? "planning",
      }))}
      preselectedCampaignId={preselectedCampaignId}
      members={team.map((m) => ({ user_id: m.user_id, name: memberName(m)! }))}
      currentUserId={user.id}
      userRole={role}
      googleApiConfigured={isGoogleSheetsApiConfigured()}
      maxFileBytes={DEFAULT_MAX_FILE_BYTES}
      maxRows={DEFAULT_MAX_ROWS}
    />
  );
}
