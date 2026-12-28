import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { requireImportPermission } from "@/lib/services/imports";
import {
  forgetMappingKnowledge,
  listMappingKnowledge,
  saveKnowledgeEntrySchema,
  saveMappingKnowledge,
} from "@/lib/services/mapping-knowledge";

const saveBatchSchema = z.object({
  remember: z.boolean().default(true),
  entries: z.array(saveKnowledgeEntrySchema).min(1).max(50),
});

export async function GET() {
  try {
    const { db, workspace } = await requireWorkspaceForApi();
    const items = await listMappingKnowledge(db, workspace.id);
    return NextResponse.json({ items });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    await requireImportPermission(db, workspace.id, user.id);

    const body = await request.json().catch(() => null);
    const parsed = saveBatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid mapping knowledge payload." },
        { status: 400 },
      );
    }

    if (!parsed.data.remember) {
      return NextResponse.json({ saved: 0, remembered: false });
    }

    const res = await saveMappingKnowledge(db, workspace.id, user.id, parsed.data.entries);
    return NextResponse.json({ ...res, remembered: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    await requireImportPermission(db, workspace.id, user.id);

    const id = new URL(request.url).searchParams.get("id") ?? "";
    await forgetMappingKnowledge(db, workspace.id, id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
