import { describe, expect, it, vi } from "vitest";
import { runBatchedIgRefresh } from "@/lib/bulk-ig-refresh";
import { listInfluencersForIgRefresh } from "@/lib/services/influencers";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

describe("runBatchedIgRefresh", () => {
  it("processes targets in sequential batches with delays and reports incremental progress", async () => {
    const targets = [
      { id: "1", name: "Creator 1", handle: "creator1" },
      { id: "2", name: "Creator 2", handle: "creator2" },
      { id: "3", name: "Creator 3", handle: "creator3" },
      { id: "4", name: "Creator 4", handle: "creator4" },
      { id: "5", name: "Creator 5", handle: "creator5" },
    ];

    const callOrder: string[] = [];
    const sleeps: number[] = [];
    const progressSnapshots: Array<{ completed: number; total: number; succeeded: number; failedCount: number }> = [];

    const result = await runBatchedIgRefresh(
      targets,
      async (id) => {
        callOrder.push(id);
        return { ok: `Updated ${id}` };
      },
      {
        batchSize: 2,
        delayMs: 300,
        sleep: async (ms) => {
          sleeps.push(ms);
          callOrder.push(`sleep:${ms}`);
        },
        onProgress: (p) => {
          progressSnapshots.push({
            completed: p.completed,
            total: p.total,
            succeeded: p.succeeded,
            failedCount: p.failed.length,
          });
        },
      },
    );

    expect(result).toEqual({
      completed: 5,
      total: 5,
      succeeded: 5,
      failed: [],
    });
    expect(sleeps).toEqual([300, 300]);
    expect(callOrder).toEqual(["1", "2", "sleep:300", "3", "4", "sleep:300", "5"]);
    expect(progressSnapshots.at(-1)).toEqual({
      completed: 5,
      total: 5,
      succeeded: 5,
      failedCount: 0,
    });
  });

  it("continues after individual errors or thrown exceptions and tracks failed handles", async () => {
    const targets = [
      { id: "1", name: "Valid One", handle: "valid_one" },
      { id: "2", name: "Private Account", handle: "private_acct" },
      { id: "3", name: "Network Error", handle: "net_err" },
      { id: "4", name: "Valid Two", handle: "valid_two" },
    ];

    const result = await runBatchedIgRefresh(
      targets,
      async (id) => {
        if (id === "2") return { error: "Account is private or not a Creator/Business profile." };
        if (id === "3") throw new Error("Rate limit exceeded");
        return { ok: "Updated" };
      },
      {
        batchSize: 2,
        delayMs: 0,
      },
    );

    expect(result.completed).toBe(4);
    expect(result.total).toBe(4);
    expect(result.succeeded).toBe(2);
    expect(result.failed).toEqual([
      {
        id: "2",
        name: "Private Account",
        handle: "private_acct",
        error: "Account is private or not a Creator/Business profile.",
      },
      {
        id: "3",
        name: "Network Error",
        handle: "net_err",
        error: "Rate limit exceeded",
      },
    ]);
  });
});

describe("listInfluencersForIgRefresh", () => {
  it("loads only selected influencers that have a non-empty handle", async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      not: vi.fn().mockResolvedValue({
        data: [
          { id: "a", name: "Alpha", handle: "alpha_ig" },
          { id: "b", name: "Beta", handle: "   " },
          { id: "c", name: "Gamma", handle: null },
        ],
        error: null,
      }),
    };
    const db = { from: vi.fn().mockReturnValue(chain) } as unknown as Db;

    const targets = await listInfluencersForIgRefresh(db, "ws-1", {}, ["a", "b", "c"]);
    expect(targets).toEqual([{ id: "a", name: "Alpha", handle: "alpha_ig" }]);
    expect(chain.in).toHaveBeenCalledWith("id", ["a", "b", "c"]);
  });

  it("queries filtered influencers via search_influencers_thunder when no selection is given", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        { id: "1", name: "One", handle: "one_ig", total_count: 2 },
        { id: "2", name: "Two", handle: "", total_count: 2 },
      ],
      error: null,
    });
    const db = { rpc } as unknown as Db;

    const targets = await listInfluencersForIgRefresh(db, "ws-1", { niches: ["fashion"] });
    expect(targets).toEqual([{ id: "1", name: "One", handle: "one_ig" }]);
    expect(rpc).toHaveBeenCalledWith("search_influencers_thunder", {
      p_workspace_id: "ws-1",
      p_filters: { niches: ["fashion"] },
      p_sort: "fit",
      p_limit: 200,
      p_offset: 0,
    });
  });
});
