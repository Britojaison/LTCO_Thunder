import { NextResponse } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { clearRecentViews, listRecentViews } from "@/lib/services/productivity";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    const items = await listRecentViews(db, workspace.id, user.id, 8);
    return NextResponse.json({ items }, { headers: NO_STORE });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE() {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    await clearRecentViews(db, workspace.id, user.id);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
