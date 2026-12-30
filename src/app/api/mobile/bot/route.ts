import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireWorkspaceForApi, requireWorkspaceRole, WORKSPACE_WRITE_ROLES } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { formatWelcomeFirstName } from "@/lib/mobile/bot/engine";
import { checkMobileBotRateLimit, logMobileBotDiagnostic } from "@/lib/mobile/bot/rate-limit";
import { handleMobileBotTurn, type BotTurnRequest } from "@/lib/mobile/bot/server-engine";
import type { BotRuntimeContext } from "@/lib/mobile/bot/types";
import { ServiceError } from "@/lib/services/errors";
import { loadMobileBotSession, saveMobileBotSession } from "@/lib/services/mobile-bot";

const NO_STORE = { "Cache-Control": "no-store" };
const SLOW_REQUEST_MS = 2000;

const botTurnSchema = z.object({
  kind: z.enum(["text", "action", "selection", "form"]),
  text: z.string().max(2000).optional(),
  value: z.string().max(500).optional(),
  formValues: z.record(z.string().max(80), z.string().max(500)).optional(),
  expectedState: z.string().max(80).optional(),
  workspaceId: z.uuid().optional(),
});

export async function GET(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const { db, user, workspace, workspaces } = await requireWorkspaceForApi();
    const requestedWsId = request.nextUrl.searchParams.get("workspaceId")?.trim();
    let targetWorkspace = workspace;

    if (requestedWsId) {
      const matched = workspaces.find((w) => w.id === requestedWsId);
      if (!matched) {
        return NextResponse.json(
          { error: "You don't have access to that workspace.", code: "forbidden" },
          { status: 403, headers: NO_STORE },
        );
      }
      targetWorkspace = matched;
    }

    const { session } = await loadMobileBotSession(
      db,
      targetWorkspace.id,
      user.id,
      user.name ?? "",
      user.email,
    );
    const durationMs = Date.now() - startedAt;
    if (durationMs > SLOW_REQUEST_MS) {
      logMobileBotDiagnostic({
        level: "warn",
        action: "get_session_slow",
        workspaceId: targetWorkspace.id,
        userId: user.id,
        durationMs,
      });
    }
    return NextResponse.json(
      { workspaceId: targetWorkspace.id, workspaceName: targetWorkspace.name, session },
      { headers: NO_STORE },
    );
  } catch (error) {
    logMobileBotDiagnostic({
      level: "error",
      action: "get_session_failed",
      durationMs: Date.now() - startedAt,
      code: error instanceof ServiceError ? error.code : "internal_error",
    });
    return apiErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const { db, user, workspace, workspaces } = await requireWorkspaceForApi();

    const rate = checkMobileBotRateLimit(user.id);
    if (!rate.allowed) {
      logMobileBotDiagnostic({
        level: "warn",
        action: "rate_limited",
        workspaceId: workspace.id,
        userId: user.id,
        status: 429,
      });
      return NextResponse.json(
        { error: "Too many requests. Please wait a moment and try again.", code: "rate_limit" },
        { status: 429, headers: { ...NO_STORE, "Retry-After": String(rate.retryAfterSeconds) } },
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsedBody = botTurnSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "Invalid bot request payload.", code: "validation" },
        { status: 400, headers: NO_STORE },
      );
    }

    const body = parsedBody.data as BotTurnRequest & { workspaceId?: string };
    const targetWorkspace = body.workspaceId
      ? workspaces.find((w) => w.id === body.workspaceId)
      : workspace;

    if (!targetWorkspace) {
      return NextResponse.json(
        { error: "You don't have access to that workspace.", code: "forbidden" },
        { status: 403, headers: NO_STORE },
      );
    }

    await requireWorkspaceRole({ db, user, workspace: targetWorkspace }, WORKSPACE_WRITE_ROLES);

    const { session: current } = await loadMobileBotSession(
      db,
      targetWorkspace.id,
      user.id,
      user.name ?? "",
      user.email,
    );

    const context: BotRuntimeContext = {
      userName: formatWelcomeFirstName(user.name, user.email),
      activeWorkspace: { id: targetWorkspace.id, name: targetWorkspace.name },
      workspaces: workspaces.map((w) => ({ id: w.id, name: w.name })),
    };

    const { session: updated, newMessages } = await handleMobileBotTurn(
      db,
      targetWorkspace.id,
      user.id,
      context,
      current,
      body,
    );

    await saveMobileBotSession(db, targetWorkspace.id, user.id, updated);

    if (newMessages.some((m) => m.kind === "success")) {
      revalidatePath("/campaigns", "layout");
      revalidatePath("/reels");
      revalidatePath("/influencers");
      revalidatePath("/dashboard");
    }

    const durationMs = Date.now() - startedAt;
    if (durationMs > SLOW_REQUEST_MS) {
      logMobileBotDiagnostic({
        level: "warn",
        action: `post_${body.kind}_slow`,
        workspaceId: targetWorkspace.id,
        userId: user.id,
        durationMs,
      });
    }

    return NextResponse.json(
      { session: updated, newMessages },
      { headers: NO_STORE },
    );
  } catch (error) {
    logMobileBotDiagnostic({
      level: "error",
      action: "post_turn_failed",
      durationMs: Date.now() - startedAt,
      code: error instanceof ServiceError ? error.code : "internal_error",
    });
    return apiErrorResponse(error);
  }
}
