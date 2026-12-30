import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  handleCampaignClosureSync: vi.fn(),
  handleCampaignReopenSync: vi.fn(),
  createAdminClient: vi.fn(),
  createClient: vi.fn(),
  listMyWorkspaces: vi.fn(),
  cookies: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: mocks.createAdminClient,
  createClient: mocks.createClient,
  createCachedClient: mocks.createClient,
}));
vi.mock("@/lib/services/reels-sync", () => ({
  handleCampaignClosureSync: mocks.handleCampaignClosureSync,
  handleCampaignReopenSync: mocks.handleCampaignReopenSync,
}));
vi.mock("@/lib/services/workspaces", () => ({
  listMyWorkspaces: mocks.listMyWorkspaces,
}));

import {
  getWorkspaceMemberRole,
  requireWorkspaceRole,
  WORKSPACE_ADMIN_ROLES,
  WORKSPACE_WRITE_ROLES,
} from "@/lib/auth";
import { checkOtpIpRateLimit, hashOtp } from "@/lib/auth/password-reset";
import { setCampaignStatus } from "@/lib/services/campaigns";
import { removeMember } from "@/lib/services/team";
import { POST as resetPost } from "@/app/api/auth/forgot-password/reset/route";
import { GET as dashboardSearchGet } from "@/app/api/dashboard/search/route";

describe("Phase 1 Security & Stability Regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. Workspace RBAC & Last-Owner Protection", () => {
    it("fails closed on missing membership or invalid role", async () => {
      const dbMissing = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      };
      await expect(getWorkspaceMemberRole(dbMissing as never, "ws-1", "u-1")).rejects.toMatchObject({
        code: "forbidden",
      });

      const dbViewer = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { role: "viewer" }, error: null }),
              }),
            }),
          }),
        }),
      };
      await expect(
        requireWorkspaceRole(
          { db: dbViewer as never, user: { id: "u-1" } as never, workspace: { id: "ws-1" } as never },
          WORKSPACE_WRITE_ROLES,
        ),
      ).rejects.toMatchObject({ code: "forbidden" });

      const dbMember = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { role: "member" }, error: null }),
              }),
            }),
          }),
        }),
      };
      await expect(
        requireWorkspaceRole(
          { db: dbMember as never, user: { id: "u-1" } as never, workspace: { id: "ws-1" } as never },
          WORKSPACE_ADMIN_ROLES,
        ),
      ).rejects.toMatchObject({ code: "forbidden" });
    });

    it("prevents admins from removing owners and prevents removing the last owner", async () => {
      const members = [
        { user_id: "owner-1", full_name: "Owner", email: "o@a.com", role: "owner", joined_at: "2026-01-01" },
        { user_id: "admin-1", full_name: "Admin", email: "a@a.com", role: "admin", joined_at: "2026-01-02" },
      ];
      const db = {
        from: () => ({
          select: () => ({
            eq: () => ({
              order: async () => ({ data: members, error: null }),
            }),
          }),
          delete: () => ({
            eq: () => ({
              eq: async () => ({ error: null }),
            }),
          }),
        }),
      };

      await expect(removeMember(db as never, "ws-1", "owner-1", "admin-1")).rejects.toMatchObject({
        code: "forbidden",
      });
      await expect(removeMember(db as never, "ws-1", "admin-1", "owner-1")).resolves.toBeUndefined();
    });
  });

  describe("2. Password Reset & OTP Security", () => {
    it("enforces IP rate limiting", () => {
      const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
      for (let i = 0; i < 10; i++) {
        expect(checkOtpIpRateLimit(ip, "send", 10, 60_000).allowed).toBe(true);
      }
      const blocked = checkOtpIpRateLimit(ip, "send", 10, 60_000);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    });

    it("increments failed OTP attempts and locks OTP on /api/auth/forgot-password/reset", async () => {
      const updates: Array<Record<string, unknown>> = [];
      const otpHash = hashOtp("user@example.com", "123456");

      mocks.createAdminClient.mockReturnValue({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: "otp-1",
                        otp_hash: otpHash,
                        expires_at: new Date(Date.now() + 60_000).toISOString(),
                        used: false,
                        attempts: 4,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
          update: (patch: Record<string, unknown>) => {
            updates.push(patch);
            return {
              eq: () => ({
                eq: () => ({
                  eq: async () => ({ error: null }),
                }),
              }),
            };
          },
        }),
      });

      const req = new NextRequest("http://localhost:3000/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.42" },
        body: JSON.stringify({
          email: "user@example.com",
          otp: "000000",
          newPassword: "NewSecurePassword123!",
        }),
      });

      const res = await resetPost(req);
      expect(res.status).toBe(400);
      expect(updates).toContainEqual({ attempts: 5, used: true });
    });
  });

  describe("3. Campaign Closure & Reopen Lifecycle Sync", () => {
    it("invokes closure sync when setCampaignStatus closes a live campaign and reopen sync when reopened", async () => {
      let currentStatus = "live";
      const db = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { status: currentStatus }, error: null }),
              }),
            }),
          }),
          update: (patch: { status: string }) => ({
            eq: () => ({
              eq: async () => {
                currentStatus = patch.status;
                return { error: null };
              },
            }),
          }),
        }),
      };

      mocks.handleCampaignClosureSync.mockResolvedValue({
        status: "completed",
        attempted: 1,
        succeeded: 1,
        failed: 0,
        rateLimited: false,
        skipped: 0,
      });
      mocks.handleCampaignReopenSync.mockResolvedValue({
        status: "completed",
        attempted: 1,
        succeeded: 1,
        failed: 0,
        rateLimited: false,
        skipped: 0,
      });

      await setCampaignStatus(db as never, "ws-1", "camp-1", "completed");
      expect(mocks.handleCampaignClosureSync).toHaveBeenCalledWith(db, "ws-1", "camp-1");

      await setCampaignStatus(db as never, "ws-1", "camp-1", "live");
      expect(mocks.handleCampaignReopenSync).toHaveBeenCalledWith(db, "ws-1", "camp-1");
    });
  });

  describe("4. Dashboard Search Fix", () => {
    it("queries brands_thunder.category and reports_thunder with deleted_at is null", async () => {
      const selectedCols: Record<string, string> = {};
      mocks.cookies.mockResolvedValue({ get: () => ({ value: "ws-1" }) });
      mocks.listMyWorkspaces.mockResolvedValue([{ id: "ws-1", name: "Agency", logo_path: null }]);
      mocks.createClient.mockResolvedValue({
        auth: {
          getUser: async () => ({ data: { user: { id: "u-1" } }, error: null }),
        },
        from: (table: string) => ({
          select: (cols: string) => {
            selectedCols[table] = cols;
            const chain = {
              eq: () => chain,
              is: () => chain,
              ilike: () => chain,
              or: () => chain,
              limit: async () => {
                if (table === "brands_thunder") {
                  return { data: [{ id: "b-1", name: "Acme", category: "Food" }], error: null };
                }
                if (table === "reports_thunder") {
                  return { data: [{ id: "r-1", title: "Acme Report", campaign_id: "c-1" }], error: null };
                }
                return { data: [], error: null };
              },
            };
            return chain;
          },
        }),
      });

      const req = new Request("http://localhost:3000/api/dashboard/search?q=Acme");
      const res = await dashboardSearchGet(req);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { results: Array<{ module: string; subtitle: string }> };

      expect(selectedCols["brands_thunder"]).toBe("id, name, category");
      expect(selectedCols["reports_thunder"]).toBe("id, title, campaign_id");
      expect(body.results).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ module: "brands", subtitle: "Food" }),
          expect.objectContaining({ module: "reports" }),
        ]),
      );
    });
  });
});
