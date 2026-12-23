import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import {
  aiAssistRequestSchema,
  suggestMappingsWithGemini,
  type AiAssistResponse,
} from "@/lib/services/gemini-mapping";
import { requireImportPermission } from "@/lib/services/imports";

// Prevent duplicate concurrent Gemini requests for the same workspace + column signature
const inFlightByWorkspace = new Map<string, Promise<AiAssistResponse>>();
const recentCallsByWorkspace = new Map<string, number>();

export async function POST(request: NextRequest) {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    await requireImportPermission(db, workspace.id, user.id);

    const body = await request.json().catch(() => null);
    const parsed = aiAssistRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid AI Assist request." },
        { status: 400 },
      );
    }

    const sig = `${workspace.id}:${parsed.data.columns.map((c) => c.sourceColumn).sort().join("|")}`;
    const existingFlight = inFlightByWorkspace.get(sig);
    if (existingFlight) {
      const res = await existingFlight;
      return NextResponse.json(res);
    }

    const lastAt = recentCallsByWorkspace.get(workspace.id) ?? 0;
    if (Date.now() - lastAt < 1500) {
      return NextResponse.json(
        {
          available: false,
          message: "Please wait a moment before requesting AI assistance again.",
          suggestions: [],
        },
        { status: 429 },
      );
    }

    recentCallsByWorkspace.set(workspace.id, Date.now());
    const promise = suggestMappingsWithGemini(parsed.data, undefined, { workspaceId: workspace.id }).finally(() => {
      inFlightByWorkspace.delete(sig);
    });
    inFlightByWorkspace.set(sig, promise);

    const result = await promise;
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
