import "server-only";
import type { Db } from "@/lib/supabase/server";
import { buildWelcomeMessage, formatWelcomeFirstName } from "@/lib/mobile/bot/engine";
import type {
  BotHistoryEntry,
  BotMessage,
  BotPersistedSession,
  BotWorkflowName,
  BotWorkflowState,
} from "@/lib/mobile/bot/types";
import { ServiceError, fromDb } from "./errors";

const MAX_STORED_MESSAGES = 40;
const inMemoryFallbackSessions = new Map<string, BotPersistedSession>();

function allowMemoryFallback(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    process.env.NODE_ENV === "development" ||
    process.env.MOBILE_BOT_ALLOW_MEMORY_FALLBACK === "true"
  );
}

function fallbackKey(workspaceId: string, userId: string): string {
  return `${workspaceId}:${userId}`;
}

function isMissingBotTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /mobile_bot_conversations_thunder/i.test(error.message ?? "")
  );
}

export function createEmptyPersistedSession(userName: string, email?: string | null): BotPersistedSession {
  const firstName = formatWelcomeFirstName(userName, email);
  const nowIso = new Date().toISOString();
  return {
    activeWorkflow: null,
    currentState: "idle",
    pendingData: {},
    history: [],
    messages: [buildWelcomeMessage(firstName, nowIso)],
    lastActivityAt: nowIso,
  };
}

export async function loadMobileBotSession(
  db: Db,
  workspaceId: string,
  userId: string,
  userName: string,
  email?: string | null,
): Promise<{ session: BotPersistedSession; persisted: boolean }> {
  const { data, error } = await db
    .from("mobile_bot_conversations_thunder")
    .select("active_workflow, current_state, pending_data, history, messages, last_activity_at")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();

  if (isMissingBotTable(error)) {
    if (allowMemoryFallback()) {
      console.warn("[mobile-bot] Using local dev/test memory fallback (migration 20261229000037 not applied yet)");
      const cached = inMemoryFallbackSessions.get(fallbackKey(workspaceId, userId));
      return {
        session: cached ?? createEmptyPersistedSession(userName, email),
        persisted: false,
      };
    }
    console.error("[mobile-bot] Missing thunder.mobile_bot_conversations_thunder table", {
      code: error?.code ?? null,
      workspaceId,
      userId,
    });
    throw new ServiceError("Conversation storage is temporarily unavailable. Please try again.", "db");
  }
  fromDb(error, "Loading bot conversation");

  if (!data) {
    return { session: createEmptyPersistedSession(userName, email), persisted: true };
  }

  const messages = Array.isArray(data.messages) && data.messages.length > 0
    ? (data.messages as BotMessage[])
    : [buildWelcomeMessage(formatWelcomeFirstName(userName, email), new Date().toISOString())];

  return {
    persisted: true,
    session: {
      activeWorkflow: (data.active_workflow as BotWorkflowName | null) ?? null,
      currentState: (data.current_state as BotWorkflowState) ?? "idle",
      pendingData:
        data.pending_data && typeof data.pending_data === "object"
          ? (data.pending_data as Record<string, unknown>)
          : {},
      history: Array.isArray(data.history) ? (data.history as BotHistoryEntry[]) : [],
      messages: messages.slice(-MAX_STORED_MESSAGES),
      lastActivityAt: (data.last_activity_at as string) ?? new Date().toISOString(),
    },
  };
}

export async function saveMobileBotSession(
  db: Db,
  workspaceId: string,
  userId: string,
  session: BotPersistedSession,
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const payload = {
    workspace_id: workspaceId,
    user_id: userId,
    active_workflow: session.activeWorkflow,
    current_state: session.currentState,
    pending_data: session.pendingData,
    history: session.history.slice(-12),
    messages: session.messages.slice(-MAX_STORED_MESSAGES),
    last_activity_at: nowIso,
    updated_at: nowIso,
  };

  const { error } = await db
    .from("mobile_bot_conversations_thunder")
    .upsert(payload, { onConflict: "workspace_id,user_id" });

  if (isMissingBotTable(error)) {
    if (allowMemoryFallback()) {
      inMemoryFallbackSessions.set(fallbackKey(workspaceId, userId), {
        ...session,
        history: payload.history,
        messages: payload.messages,
        lastActivityAt: nowIso,
      });
      return false;
    }
    console.error("[mobile-bot] Missing thunder.mobile_bot_conversations_thunder table on save", {
      code: error?.code ?? null,
      workspaceId,
      userId,
    });
    throw new ServiceError("Conversation storage is temporarily unavailable. Please try again.", "db");
  }
  fromDb(error, "Saving bot conversation");
  return true;
}
