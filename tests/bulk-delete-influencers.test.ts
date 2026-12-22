import { describe, expect, it, vi } from "vitest";
import { bulkSoftDeleteInfluencers, countActiveLinksForInfluencers } from "@/lib/services/influencers";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";

describe("bulkSoftDeleteInfluencers & countActiveLinksForInfluencers", () => {
  it("counts linked deals and reels for selected influencers", async () => {
    const dealsChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockResolvedValue({ data: [{ id: "deal-1" }, { id: "deal-2" }], error: null }),
    };
    const postsChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockResolvedValue({ count: 5, error: null }),
    };
    const db = {
      from: vi.fn().mockReturnValueOnce(dealsChain).mockReturnValueOnce(postsChain),
    } as unknown as Db;

    const counts = await countActiveLinksForInfluencers(db, "ws-1", [UUID_1, UUID_2]);
    expect(counts).toEqual({ linkedDeals: 2, linkedReels: 5 });
  });

  it("soft-deletes distinct valid influencer IDs in the workspace", async () => {
    const chain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: vi.fn().mockResolvedValue({ data: [{ id: UUID_1 }, { id: UUID_2 }], error: null }),
    };
    const db = { from: vi.fn().mockReturnValue(chain) } as unknown as Db;

    const deleted = await bulkSoftDeleteInfluencers(db, "ws-1", [UUID_1, UUID_2, UUID_1, "not-a-uuid"]);
    expect(deleted).toBe(2);
    expect(chain.in).toHaveBeenCalledWith("id", [UUID_1, UUID_2]);
  });
});
