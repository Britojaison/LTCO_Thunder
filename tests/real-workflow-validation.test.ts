import { describe, expect, it, vi } from "vitest";
import { parseUploadedBytes } from "@/lib/import/parser";
import { mappingRecordFromSuggestions, suggestColumnMappings } from "@/lib/import/mapper";
import { validateMappedDatasetCells } from "@/lib/import/cell-validator";
import { analyzeImportDataset } from "@/lib/import/pipeline";
import { executeImportJob } from "@/lib/services/imports";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

describe("Real workflow destination-based validation (08_invalid_data.csv)", () => {
  it("flags every invalid cell in Step 2 (including beyond first 3 rows) and blocks invalid rows during server execution", async () => {
    const csv = [
      "Influencer Name,Instagram Profile URL,Followers,Email Address,Cost to Influencer,Cost to Client,Profit,Payment Status,Invoice Link",
      "Valid Creator 1,https://instagram.com/valid_one,85K,valid1@example.com,10000,15000,5000,Paid,https://inv.example/1",
      "Bad Followers 1,https://instagram.com/bad_f1,many,bad1@example.com,10000,15000,5000,Paid,https://inv.example/2",
      "Valid Zero Creator,https://instagram.com/valid_zero,0,valid0@example.com,0,5000,5000,Pending,",
      "Bad Followers 2,https://instagram.com/bad_f2,abc,bad2@example.com,10000,15000,5000,Paid,https://inv.example/4",
      "Bad Followers 3,https://instagram.com/bad_f3,-500,bad3@example.com,10000,15000,5000,Paid,https://inv.example/5",
      "Bad IG & Cost,google.com,12000,bad-email,-200,15000,15200,Paid,not-a-url",
    ].join("\n");

    // 1. Upload & parse
    const parsed = parseUploadedBytes("08_invalid_data.csv", new TextEncoder().encode(csv));
    expect(parsed.rows).toHaveLength(6);

    // 2. Deterministic mapping
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    const mapping = mappingRecordFromSuggestions(suggestions);
    expect(mapping["Followers"]).toBe("followers");

    // 3. Step 2 full-data destination validation (validates ALL 6 rows, not just first 3)
    const step2Validation = validateMappedDatasetCells(parsed.rows, mapping);
    const followersSummary = step2Validation.issuesByColumn["Followers"];
    expect(followersSummary.errorCount).toBe(3);
    expect(followersSummary.issues.map((i) => [i.rowNumber, i.value])).toEqual([
      [2, "many"],
      [4, "abc"],
      [5, "-500"],
    ]);
    expect(step2Validation.issuesByColumn["Instagram Profile URL"].errorCount).toBe(1);
    expect(step2Validation.issuesByColumn["Email Address"].errorCount).toBe(1);
    expect(step2Validation.issuesByColumn["Cost to Influencer"].errorCount).toBe(1);
    expect(step2Validation.issuesByColumn["Invoice Link"].errorCount).toBe(1);

    // Revalidates dynamically when user maps another column
    const remapped = { ...mapping, "Cost to Influencer": "followers" as const };
    const revalidated = validateMappedDatasetCells(parsed.rows, remapped);
    expect(revalidated.issuesByColumn["Cost to Influencer"].errorCount).toBe(1);

    // 4. Preview & row-level validation
    const analysis = analyzeImportDataset(parsed.rows, mapping, [], {});
    expect(analysis.rows[0].classification).toBe("new");
    expect(analysis.rows[1].classification).toBe("invalid");
    expect(analysis.rows[2].classification).toBe("new"); // 0 followers & 0 cost are valid
    expect(analysis.rows[3].classification).toBe("invalid");
    expect(analysis.rows[4].classification).toBe("invalid");
    expect(analysis.rows[5].classification).toBe("invalid");

    // 5. Server execution: only valid rows (rows 1 and 3) are inserted; invalid rows (2, 4, 5, 6) are rejected
    const insertedInfluencers: Array<Record<string, unknown>> = [];
    const mockDb = {
      from: (table: string) => {
        if (table === "workspace_members_thunder") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { role: "admin" }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "import_jobs_thunder") {
          return {
            select: () => ({
              eq: () => ({
                gte: async () => ({ count: 0, error: null }),
              }),
            }),
            insert: () => ({
              select: () => ({
                single: async () => ({ data: { id: "job-1" }, error: null }),
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: async () => ({ error: null }),
              }),
            }),
          };
        }
        if (table === "influencers_thunder") {
          const emptyListResult = {
            order: () => emptyListResult,
            range: async () => ({ data: [], error: null }),
            limit: async () => ({ data: [], error: null }),
            then: (resolve: (v: { data: unknown[]; error: null }) => void) => resolve({ data: [], error: null }),
          };
          return {
            select: () => ({
              eq: () => ({
                is: () => emptyListResult,
              }),
            }),
            insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
              const list = Array.isArray(payload) ? payload : [payload];
              insertedInfluencers.push(...list);
              const created = list.map((r, idx) => ({
                id: `inf-${insertedInfluencers.length - list.length + idx + 1}`,
                name: r.name,
                handle: r.handle,
              }));
              return {
                select: () => ({
                  single: async () => ({ data: created[0], error: null }),
                  then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
                    resolve({ data: created, error: null }),
                }),
              };
            },
          };
        }
        if (table === "import_row_results_thunder") {
          return {
            insert: async () => ({ error: null }),
          };
        }
        const emptyChain: Record<string, unknown> = {
          eq: () => emptyChain,
          is: () => emptyChain,
          order: () => emptyChain,
          range: async () => ({ data: [], error: null }),
          limit: async () => ({ data: [], error: null }),
          maybeSingle: async () => ({ data: null, error: null }),
          then: (resolve: (v: { data: unknown[]; error: null }) => void) => resolve({ data: [], error: null }),
        };
        return {
          select: () => emptyChain,
          insert: async () => ({ error: null }),
          update: () => emptyChain,
        };
      },
    } as unknown as Db;

    const execResult = await executeImportJob(mockDb, "ws-1", "user-1", "u@example.com", {
      sourceType: "csv",
      fileName: "08_invalid_data.csv",
      duplicateStrategy: "merge",
      rows: parsed.rows,
      mapping,
    });

    expect(execResult.created).toBe(2);
    expect(execResult.failed).toBe(4);
    expect(insertedInfluencers.map((r) => r.handle)).toEqual(["valid_one", "valid_zero"]);
  });
});
