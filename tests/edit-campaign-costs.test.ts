import { describe, expect, it } from "vitest";
import { updateCampaignDealCosts } from "@/lib/services/deals";
import { ServiceError } from "@/lib/services/errors";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const CAMP_ID = "44444444-4444-4444-8444-444444444444";
const DEAL_1 = "77777777-7777-4777-8777-777777777771";
const DEAL_2 = "77777777-7777-4777-8777-777777777772";
const DEAL_3 = "77777777-7777-4777-8777-777777777773";

function makeDealUpdateDb(existingIds: string[]) {
  const updates: Array<{ id: string; payload: Record<string, unknown> }> = [];
  const touchedTables: string[] = [];

  const db = {
    from(table: string) {
      touchedTables.push(table);
      let currentId = "";
      let currentPayload: Record<string, unknown> = {};
      const chain: Record<string, unknown> = {
        update(payload: Record<string, unknown>) {
          currentPayload = payload;
          return chain;
        },
        eq(col: string, val: string) {
          if (col === "id") currentId = val;
          return chain;
        },
        is() {
          return chain;
        },
        select() {
          return chain;
        },
        maybeSingle() {
          if (table === "deals_thunder" && existingIds.includes(currentId)) {
            updates.push({ id: currentId, payload: currentPayload });
            return Promise.resolve({ data: { id: currentId }, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
      };
      return chain;
    },
  };

  return { db: db as never, updates, touchedTables };
}

describe("Edit Campaign — Influencer Cost Management", () => {
  it("derives missing financial values, preserves empty/null values, and updates multiple campaign deals without touching influencer or post tables", async () => {
    const { db, updates, touchedTables } = makeDealUpdateDb([DEAL_1, DEAL_2, DEAL_3]);

    const updated = await updateCampaignDealCosts(db, WS_ID, CAMP_ID, [
      // Bot-added influencer with Cost to Client + Cost to Influencer (Profit derived)
      {
        dealId: DEAL_1,
        influencerName: "Bot Creator",
        costToClient: "50000",
        costToInfluencer: "30000",
        profit: "",
      },
      // Derived Cost to Influencer from Cost to Client + Profit
      {
        dealId: DEAL_2,
        influencerName: "Desktop Creator",
        costToClient: "40000",
        costToInfluencer: "",
        profit: "12000",
      },
      // Pending influencer: missing values stay null, not 0
      {
        dealId: DEAL_3,
        influencerName: "Pending Creator",
        costToClient: "",
        costToInfluencer: "",
        profit: "",
      },
    ]);

    expect(updated).toBe(3);
    expect(updates).toEqual([
      { id: DEAL_1, payload: { client_price: 50000, payout: 30000 } },
      { id: DEAL_2, payload: { client_price: 40000, payout: 28000 } },
      { id: DEAL_3, payload: { client_price: null, payout: null } },
    ]);
    expect(touchedTables.every((t) => t === "deals_thunder")).toBe(true);
  });

  it("rejects invalid or negative financial inputs before writing to the database", async () => {
    const { db, updates } = makeDealUpdateDb([DEAL_1]);

    await expect(
      updateCampaignDealCosts(db, WS_ID, CAMP_ID, [
        {
          dealId: DEAL_1,
          influencerName: "Aarav",
          costToClient: "-500",
          costToInfluencer: "200",
          profit: "",
        },
      ]),
    ).rejects.toThrow(ServiceError);

    await expect(
      updateCampaignDealCosts(db, WS_ID, CAMP_ID, [
        {
          dealId: DEAL_1,
          influencerName: "Aarav",
          costToClient: "abc",
          costToInfluencer: "200",
          profit: "",
        },
      ]),
    ).rejects.toThrow(ServiceError);

    expect(updates).toHaveLength(0);
  });

  it("rejects updates for deals outside the target campaign or workspace", async () => {
    const { db } = makeDealUpdateDb([DEAL_1]);

    await expect(
      updateCampaignDealCosts(db, WS_ID, CAMP_ID, [
        {
          dealId: DEAL_2,
          influencerName: "Other Campaign Creator",
          costToClient: "10000",
          costToInfluencer: "5000",
          profit: "",
        },
      ]),
    ).rejects.toThrow("Influencer deal not found in this campaign.");
  });
});
