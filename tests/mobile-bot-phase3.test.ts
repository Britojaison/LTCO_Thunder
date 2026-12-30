import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  checkMobileBotRateLimit,
  resetMobileBotRateLimitForTests,
} from "@/lib/mobile/bot/rate-limit";
import { ServiceError } from "@/lib/services/errors";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  requireWorkspaceForApi: vi.fn(),
  loadMobileBotSession: vi.fn(),
  saveMobileBotSession: vi.fn(),
  handleMobileBotTurn: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("@/lib/auth", () => ({
  requireWorkspaceForApi: mocks.requireWorkspaceForApi,
  requireWorkspaceRole: vi.fn().mockResolvedValue("admin"),
  WORKSPACE_WRITE_ROLES: ["owner", "admin", "member"],
}));

vi.mock("@/lib/services/mobile-bot", () => ({
  loadMobileBotSession: mocks.loadMobileBotSession,
  saveMobileBotSession: mocks.saveMobileBotSession,
}));

vi.mock("@/lib/mobile/bot/server-engine", () => ({
  handleMobileBotTurn: mocks.handleMobileBotTurn,
}));

import { GET, POST } from "@/app/api/mobile/bot/route";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

describe("Thunder Mobile PWA Phase 3 — API Security, Rate Limiting & Diagnostics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMobileBotRateLimitForTests();
    mocks.requireWorkspaceForApi.mockResolvedValue({
      db: {},
      user: { id: USER_ID, name: "Brito", email: "brito@agency.com" },
      workspace: { id: WS_ID, name: "Thunder Agency" },
      workspaces: [{ id: WS_ID, name: "Thunder Agency" }],
    });
    mocks.loadMobileBotSession.mockResolvedValue({
      persisted: true,
      session: {
        activeWorkflow: null,
        currentState: "idle",
        pendingData: {},
        history: [],
        messages: [],
        lastActivityAt: "2026-12-29T09:00:00.000Z",
      },
    });
    mocks.saveMobileBotSession.mockResolvedValue(true);
    mocks.handleMobileBotTurn.mockResolvedValue({
      session: {
        activeWorkflow: null,
        currentState: "idle",
        pendingData: {},
        history: [],
        messages: [],
        lastActivityAt: "2026-12-29T09:00:01.000Z",
      },
      newMessages: [{ id: "m1", sender: "bot", kind: "success", text: "Done", timestamp: "2026-12-29T09:00:01.000Z" }],
    });
  });

  it("enforces sliding-window per-user rate limiting", () => {
    const start = 1_700_000_000_000;
    for (let i = 0; i < 40; i++) {
      expect(checkMobileBotRateLimit(USER_ID, start + i * 100).allowed).toBe(true);
    }
    const blocked = checkMobileBotRateLimit(USER_ID, start + 5_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Resets after 60s window passes
    expect(checkMobileBotRateLimit(USER_ID, start + 61_000).allowed).toBe(true);
  });

  it("returns 401 when unauthenticated, 400 on invalid payload, 429 when rate-limited, and 200 with Cache-Control: no-store on valid turn", async () => {
    mocks.requireWorkspaceForApi.mockRejectedValueOnce(new ServiceError("Sign in required", "unauthorized"));
    const unauthRes = await GET(new NextRequest("http://localhost/api/mobile/bot"));
    expect(unauthRes.status).toBe(401);

    // GET with explicit workspaceId restores target workspace session and rejects unauthorized workspaceId
    const WS_B = "88888888-8888-4888-8888-888888888888";
    mocks.requireWorkspaceForApi.mockResolvedValue({
      db: {},
      user: { id: USER_ID, name: "Brito", email: "brito@agency.com" },
      workspace: { id: WS_ID, name: "Thunder Agency" },
      workspaces: [
        { id: WS_ID, name: "Thunder Agency" },
        { id: WS_B, name: "Second Workspace" },
      ],
    });
    mocks.loadMobileBotSession.mockResolvedValueOnce({
      persisted: true,
      session: {
        activeWorkflow: "add_influencer",
        currentState: "add_influencer_awaiting_url",
        pendingData: {},
        history: [],
        messages: [{ id: "m-a", sender: "bot", kind: "text", text: "Paste link", timestamp: "2026-12-29T09:00:00.000Z" }],
        lastActivityAt: "2026-12-29T09:00:00.000Z",
      },
    });
    const wsARes = await GET(new NextRequest(`http://localhost/api/mobile/bot?workspaceId=${WS_ID}`));
    expect(wsARes.status).toBe(200);
    const wsABody = (await wsARes.json()) as { workspaceId: string; session: { currentState: string } };
    expect(wsABody.workspaceId).toBe(WS_ID);
    expect(wsABody.session.currentState).toBe("add_influencer_awaiting_url");

    const wsUnauthRes = await GET(new NextRequest("http://localhost/api/mobile/bot?workspaceId=99999999-9999-4999-8999-999999999999"));
    expect(wsUnauthRes.status).toBe(403);

    const badReq = new NextRequest("http://localhost/api/mobile/bot", {
      method: "POST",
      body: JSON.stringify({ kind: "invalid_kind", text: "hi" }),
    });
    const badRes = await POST(badReq);
    expect(badRes.status).toBe(400);

    const oversizedReq = new NextRequest("http://localhost/api/mobile/bot", {
      method: "POST",
      body: JSON.stringify({ kind: "text", text: "x".repeat(2500) }),
    });
    const oversizedRes = await POST(oversizedReq);
    expect(oversizedRes.status).toBe(400);

    const okReq = new NextRequest("http://localhost/api/mobile/bot", {
      method: "POST",
      body: JSON.stringify({ kind: "action", text: "/start" }),
    });
    const okRes = await POST(okReq);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
    expect(mocks.saveMobileBotSession).toHaveBeenCalledTimes(1);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/campaigns", "layout");

    // Trigger 429 after 40 requests
    for (let i = 0; i < 39; i++) {
      await POST(
        new NextRequest("http://localhost/api/mobile/bot", {
          method: "POST",
          body: JSON.stringify({ kind: "action", text: "/start" }),
        }),
      );
    }
    const limitedRes = await POST(
      new NextRequest("http://localhost/api/mobile/bot", {
        method: "POST",
        body: JSON.stringify({ kind: "action", text: "/help" }),
      }),
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("retry-after")).toBeTruthy();
  });

  it("never leaks internal Postgres/Supabase error strings in 500 responses", async () => {
    mocks.loadMobileBotSession.mockRejectedValueOnce(
      new Error('relation "public.mobile_bot_conversations_thunder" does not exist in supabase postgres'),
    );
    const res = await POST(
      new NextRequest("http://localhost/api/mobile/bot", {
        method: "POST",
        body: JSON.stringify({ kind: "action", text: "/start" }),
      }),
    );
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).not.toMatch(/postgres|supabase|relation/i);
  });

  it("refuses silent in-memory fallback in production when mobile_bot_conversations_thunder is missing", async () => {
    const actualMobileBot = await vi.importActual<typeof import("@/lib/services/mobile-bot")>(
      "@/lib/services/mobile-bot",
    );
    const prevEnv = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "production");
    try {
      const missingTableDb = {
        from() {
          const chain: Record<string, unknown> = {
            select() { return chain; },
            eq() { return chain; },
            maybeSingle() {
              return Promise.resolve({
                data: null,
                error: { code: "PGRST205", message: "Could not find the table 'thunder.mobile_bot_conversations_thunder'" },
              });
            },
            upsert() {
              return Promise.resolve({
                data: null,
                error: { code: "42P01", message: 'relation "thunder.mobile_bot_conversations_thunder" does not exist' },
              });
            },
          };
          return chain;
        },
      };

      await expect(
        actualMobileBot.loadMobileBotSession(missingTableDb as never, WS_ID, USER_ID, "Brito", "b@a.com"),
      ).rejects.toThrow("Conversation storage is temporarily unavailable. Please try again.");

      await expect(
        actualMobileBot.saveMobileBotSession(missingTableDb as never, WS_ID, USER_ID, {
          activeWorkflow: null,
          currentState: "idle",
          pendingData: {},
          history: [],
          messages: [],
          lastActivityAt: "2026-12-29T09:00:00.000Z",
        }),
      ).rejects.toThrow("Conversation storage is temporarily unavailable. Please try again.");
    } finally {
      vi.stubEnv("NODE_ENV", prevEnv ?? "test");
    }
  });
});
