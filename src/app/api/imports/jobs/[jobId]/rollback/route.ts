import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { rollbackImportJob } from "@/lib/services/imports";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  try {
    const { jobId } = await params;
    const { db, workspace, user } = await requireWorkspaceForApi();
    const summary = await rollbackImportJob(db, workspace.id, user.id, jobId);
    return NextResponse.json(summary);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
