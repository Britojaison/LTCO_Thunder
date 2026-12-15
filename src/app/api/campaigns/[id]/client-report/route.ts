import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { getCampaignClientReport } from "@/lib/services/client-report";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { db, workspace } = await requireWorkspaceForApi();
    const report = await getCampaignClientReport(db, workspace.id, id);
    return NextResponse.json(report);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
