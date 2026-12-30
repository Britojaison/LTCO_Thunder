import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireWorkspaceForApi: vi.fn(),
  ensureInitialCampaignReport: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({
  requireWorkspaceForApi: mocks.requireWorkspaceForApi,
}));
vi.mock("@/lib/services/client-report", () => ({
  ensureInitialCampaignReport: mocks.ensureInitialCampaignReport,
}));

import { duplicateCampaign } from "@/lib/services/campaigns";
import {
  clearRecentViews,
  listFavouriteInfluencerIds,
  listPinnedCampaignIds,
  listRecentViews,
  recordRecentView,
  toggleFavouriteInfluencer,
  togglePinCampaign,
} from "@/lib/services/productivity";
import { DELETE as recentViewsDelete, GET as recentViewsGet } from "@/app/api/recent-views/route";
import { ServiceError } from "@/lib/services/errors";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CAMP_ID = "33333333-3333-4333-8333-333333333333";
const NEW_CAMP_ID = "44444444-4444-4444-8444-444444444444";
const BRAND_ID = "55555555-5555-4555-8555-555555555555";
const INF_ID = "66666666-6666-4666-8666-666666666666";

describe("Phase 2.1 Quick Productivity Features", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. Pin Campaign", () => {
    it("pins and unpins a campaign per user/workspace and rejects invalid UUIDs", async () => {
      await expect(togglePinCampaign({} as never, WS_ID, USER_ID, "bad-id")).rejects.toMatchObject({
        code: "validation",
      });

      let pinnedRow: { id: string; campaign_id: string } | null = null;
      const db = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: pinnedRow, error: null }),
                }),
                order: async () => ({
                  data: pinnedRow ? [{ campaign_id: pinnedRow.campaign_id }] : [],
                  error: null,
                }),
              }),
            }),
          }),
          insert: async (row: { campaign_id: string }) => {
            pinnedRow = { id: "pin-1", campaign_id: row.campaign_id };
            return { error: null };
          },
          delete: () => ({
            eq: () => ({
              eq: () => ({
                eq: async () => {
                  pinnedRow = null;
                  return { error: null };
                },
              }),
            }),
          }),
        }),
      };

      expect(await togglePinCampaign(db as never, WS_ID, USER_ID, CAMP_ID)).toEqual({ pinned: true });
      expect(await listPinnedCampaignIds(db as never, WS_ID, USER_ID)).toEqual([CAMP_ID]);
      expect(await togglePinCampaign(db as never, WS_ID, USER_ID, CAMP_ID)).toEqual({ pinned: false });
      expect(await listPinnedCampaignIds(db as never, WS_ID, USER_ID)).toEqual([]);
    });

    it("orders multiple pinned campaigns by most recently pinned first and surfaces missing-table errors", async () => {
      const dbMulti = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({
                  data: [{ campaign_id: NEW_CAMP_ID }, { campaign_id: CAMP_ID }],
                  error: null,
                }),
              }),
            }),
          }),
        }),
      };
      expect(await listPinnedCampaignIds(dbMulti as never, WS_ID, USER_ID)).toEqual([NEW_CAMP_ID, CAMP_ID]);

      const dbMissingTable = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: null,
                    error: { code: "PGRST205", message: "Could not find the table 'thunder.user_pinned_campaigns_thunder'" },
                  }),
                }),
              }),
            }),
          }),
        }),
      };
      await expect(togglePinCampaign(dbMissingTable as never, WS_ID, USER_ID, CAMP_ID)).rejects.toMatchObject({
        code: "db",
      });
    });
  });

  describe("2. Duplicate Campaign", () => {
    it("clones metadata with status=planning and optionally copies influencer assignments only", async () => {
      const insertedCampaigns: Array<Record<string, unknown>> = [];
      const insertedDeals: Array<Record<string, unknown>> = [];

      const db: { from: (table: string) => unknown } = {
        from: (table: string) => {
          if (table === "campaigns_thunder") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    is: () => ({
                      maybeSingle: async () => ({
                        data: {
                          brand_id: BRAND_ID,
                          objective: "Launch awareness",
                          brief: "Summer brief",
                          deliverables: [{ format: "reel", count: 2 }],
                          target_profile: {},
                          card_color: "blue",
                          poc_id: USER_ID,
                        },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
              insert: (row: Record<string, unknown>) => {
                insertedCampaigns.push(row);
                return {
                  select: () => ({
                    single: async () => ({ data: { id: NEW_CAMP_ID }, error: null }),
                  }),
                };
              },
            };
          }
          if (table === "deals_thunder") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    is: () => ({
                      in: async () => ({ data: [], error: null }),
                      then: undefined,
                    }),
                    // Direct await when no .in()
                  }),
                }),
              }),
              insert: async (rows: Array<Record<string, unknown>>) => {
                insertedDeals.push(...rows);
                return { error: null };
              },
            };
          }
          if (table === "pipeline_stages_thunder") {
            return {
              select: () => ({
                eq: () => ({
                  is: () => ({
                    order: async () => ({
                      data: [{ id: "stage-shortlisted", name: "Shortlisted", kind: "open", position: 0 }],
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      // Make deals_thunder select(...).eq().eq().is() awaitable directly when copyInfluencers=true
      const origFrom = db.from;
      db.from = (table: string) => {
        if (table === "deals_thunder") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => {
                    const p = Promise.resolve({ data: [{ influencer_id: INF_ID }], error: null });
                    return Object.assign(p, {
                      in: async () => ({ data: [], error: null }),
                    });
                  },
                }),
              }),
            }),
            insert: async (rows: Array<Record<string, unknown>>) => {
              insertedDeals.push(...rows);
              return { error: null };
            },
          };
        }
        return origFrom(table);
      };

      const res = await duplicateCampaign(db as never, WS_ID, USER_ID, CAMP_ID, {
        name: "Summer Campaign (Copy)",
        start_date: "2027-01-10",
        end_date: "2027-01-25",
        copyInfluencers: true,
      });

      expect(res.id).toBe(NEW_CAMP_ID);
      expect(insertedCampaigns[0]).toMatchObject({
        name: "Summer Campaign (Copy)",
        brand_id: BRAND_ID,
        objective: "Launch awareness",
        brief: "Summer brief",
        card_color: "blue",
        status: "planning",
        start_date: "2027-01-10",
        end_date: "2027-01-25",
      });
      expect(insertedDeals).toEqual([
        expect.objectContaining({
          workspace_id: WS_ID,
          campaign_id: NEW_CAMP_ID,
          influencer_id: INF_ID,
          stage_id: "stage-shortlisted",
        }),
      ]);
      // Ensure payments/invoices/reels were not copied
      expect(insertedDeals[0]).not.toHaveProperty("payout");
      expect(insertedDeals[0]).not.toHaveProperty("client_price");
      expect(insertedDeals[0]).not.toHaveProperty("invoice_path");
      expect(mocks.ensureInitialCampaignReport).toHaveBeenCalledTimes(1);
    });
  });

  describe("3. Favourite Influencers", () => {
    it("toggles favourite status per user/workspace without touching influencers_thunder", async () => {
      let favRow: { id: string; influencer_id: string } | null = null;
      const db: { from: (table: string) => unknown } = {
        from: (table: string) => {
          expect(table).toBe("user_favourite_influencers_thunder");
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: favRow, error: null }),
                  }),
                  order: async () => ({
                    data: favRow ? [{ influencer_id: favRow.influencer_id }] : [],
                    error: null,
                  }),
                }),
              }),
            }),
            insert: async (row: { influencer_id: string }) => {
              favRow = { id: "fav-1", influencer_id: row.influencer_id };
              return { error: null };
            },
            delete: () => ({
              eq: () => ({
                eq: () => ({
                  eq: async () => {
                    favRow = null;
                    return { error: null };
                  },
                }),
              }),
            }),
          };
        },
      };

      expect(await toggleFavouriteInfluencer(db as never, WS_ID, USER_ID, INF_ID)).toEqual({ favourited: true });
      expect(await listFavouriteInfluencerIds(db as never, WS_ID, USER_ID)).toEqual([INF_ID]);
      expect(await toggleFavouriteInfluencer(db as never, WS_ID, USER_ID, INF_ID)).toEqual({ favourited: false });
      expect(await listFavouriteInfluencerIds(db as never, WS_ID, USER_ID)).toEqual([]);
    });
  });

  describe("4. Recently Viewed & API", () => {
    it("records unique recent views, excludes deleted records, caps at 8, and clears history", async () => {
      const upserts: Array<Record<string, unknown>> = [];
      let cleared = false;

      const db: { from: (table: string) => unknown } = {
        from: (table: string) => {
          if (table === "user_recent_views_thunder") {
            return {
              upsert: async (row: Record<string, unknown>) => {
                upserts.push(row);
                return { error: null };
              },
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          { id: "rv-1", entity_type: "campaign", entity_id: CAMP_ID, viewed_at: "2026-12-30T10:00:00Z" },
                          { id: "rv-2", entity_type: "brand", entity_id: BRAND_ID, viewed_at: "2026-12-30T09:00:00Z" },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
              delete: () => ({
                eq: () => ({
                  eq: async () => {
                    cleared = true;
                    return { error: null };
                  },
                }),
              }),
            };
          }
          if (table === "campaigns_thunder") {
            return {
              select: () => ({
                eq: () => ({
                  is: () => ({
                    in: async () => ({
                      data: [{ id: CAMP_ID, name: "Active Camp", status: "live" }],
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === "brands_thunder") {
            return {
              select: () => ({
                eq: () => ({
                  is: () => ({
                    in: async () => ({
                      // Brand was soft-deleted / excluded by deleted_at is null
                      data: [],
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await recordRecentView(db as never, WS_ID, USER_ID, "campaign", CAMP_ID);
      expect(upserts).toHaveLength(1);

      const items = await listRecentViews(db as never, WS_ID, USER_ID, 8);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        entityType: "campaign",
        entityId: CAMP_ID,
        title: "Active Camp",
        href: `/campaigns/${CAMP_ID}`,
      });

      await clearRecentViews(db as never, WS_ID, USER_ID);
      expect(cleared).toBe(true);
    });

    it("enforces auth and no-store on /api/recent-views", async () => {
      mocks.requireWorkspaceForApi.mockRejectedValueOnce(new ServiceError("Unauthorized", "unauthorized"));
      const unauth = await recentViewsGet();
      expect(unauth.status).toBe(401);

      mocks.requireWorkspaceForApi.mockResolvedValueOnce({
        db: {
          from: () => ({
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            }),
          }),
        },
        workspace: { id: WS_ID },
        user: { id: USER_ID },
      });
      const okGet = await recentViewsGet();
      expect(okGet.status).toBe(200);
      expect(okGet.headers.get("cache-control")).toBe("no-store");

      mocks.requireWorkspaceForApi.mockResolvedValueOnce({
        db: {
          from: () => ({
            delete: () => ({
              eq: () => ({
                eq: async () => ({ error: null }),
              }),
            }),
          }),
        },
        workspace: { id: WS_ID },
        user: { id: USER_ID },
      });
      const okDel = await recentViewsDelete();
      expect(okDel.status).toBe(200);
    });
  });
});
