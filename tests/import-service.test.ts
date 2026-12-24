import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { influencerInput, normalizeHandle } from "@/lib/services/influencers";
import {
  buildJobReportCsv,
  cancelImportJob,
  executeImportJob,
  getMemberRole,
  getImportJobDetails,
  listImportJobs,
  prepareImportPreview,
  rollbackImportJob,
} from "@/lib/services/imports";
import type { Db } from "@/lib/supabase/server";

/**
 * Stateful in-memory Supabase mock matching Thunder's table contracts,
 * testing idempotency, partial failures, cancellation, permission checks,
 * safe rollback (skipping subsequently modified records), and existing influencer regression.
 */
function createMockDb(role: "owner" | "admin" | "member" | "viewer" = "admin") {
  const tables: Record<string, Record<string, unknown>[]> = {
    workspace_members_thunder: [{ workspace_id: "ws-1", user_id: "user-1", role }],
    influencers_thunder: [],
    campaigns_thunder: [],
    deals_thunder: [],
    posts_thunder: [],
    import_jobs_thunder: [],
    import_row_results_thunder: [],
    import_audit_records_thunder: [],
    import_mapping_templates_thunder: [],
  };
  const nextUuid = () => crypto.randomUUID();

  class QueryBuilder {
    private filters: ((r: Record<string, unknown>) => boolean)[] = [];
    private op: "select" | "insert" | "update" = "select";
    private payload: unknown = null;
    private isHead = false;
    private singleMode: "single" | "maybe" | null = null;
    private orderBy: { col: string; asc: boolean } | null = null;
    private limitNum: number | null = null;
    private offset = 0;

    constructor(private table: string) {}

    select(_cols?: string, opts?: { count?: string; head?: boolean }) {
      if (opts?.head) this.isHead = true;
      return this;
    }
    insert(data: Record<string, unknown> | Record<string, unknown>[]) {
      this.op = "insert";
      this.payload = data;
      return this;
    }
    update(data: Record<string, unknown>) {
      this.op = "update";
      this.payload = data;
      return this;
    }
    eq(col: string, val: unknown) {
      this.filters.push((r) => r[col] === val);
      return this;
    }
    ilike(col: string, val: string) {
      this.filters.push((r) => String(r[col] ?? "").toLowerCase() === val.toLowerCase());
      return this;
    }
    in(col: string, vals: unknown[]) {
      this.filters.push((r) => vals.includes(r[col]));
      return this;
    }
    is(col: string, val: unknown) {
      this.filters.push((r) => (r[col] ?? null) === val);
      return this;
    }
    gte(col: string, val: string) {
      this.filters.push((r) => String(r[col] ?? "") >= val);
      return this;
    }
    order(col: string, opts?: { ascending?: boolean }) {
      this.orderBy = { col, asc: opts?.ascending ?? true };
      return this;
    }
    range(from: number, to: number) {
      this.offset = from;
      this.limitNum = to - from + 1;
      return this;
    }
    limit(n: number) {
      this.limitNum = n;
      return this;
    }
    single() {
      this.singleMode = "single";
      return this.exec();
    }
    maybeSingle() {
      this.singleMode = "maybe";
      return this.exec();
    }
    then<TResult1 = unknown, TResult2 = never>(
      onfulfilled?: ((value: { data: unknown; error: unknown; count?: number }) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return this.exec().then(onfulfilled, onrejected);
    }

    private async exec(): Promise<{ data: unknown; error: unknown; count?: number }> {
      const store = tables[this.table];
      const now = new Date().toISOString();

      if (this.op === "insert") {
        const items = Array.isArray(this.payload) ? this.payload : [this.payload as Record<string, unknown>];
        const inserted: Record<string, unknown>[] = [];
        for (const item of items) {
          if (this.table === "influencers_thunder" && item.handle) {
            const clash = store.find(
              (r) => r.workspace_id === item.workspace_id && r.handle === item.handle && !r.deleted_at,
            );
            if (clash) return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
          }
          if (this.table === "import_jobs_thunder" && item.idempotency_key) {
            const clash = store.find(
              (r) => r.workspace_id === item.workspace_id && r.idempotency_key === item.idempotency_key,
            );
            if (clash) return { data: null, error: { code: "23505", message: "duplicate idempotency key" } };
          }
          const rec: Record<string, unknown> = structuredClone({
            id: nextUuid(),
            created_at: now,
            updated_at: now,
            deleted_at: null,
            ...item,
          });
          store.push(rec);
          inserted.push(structuredClone(rec));
        }
        const out = this.singleMode ? inserted[0] ?? null : inserted;
        return { data: out, error: null };
      }

      const matched = store.filter((r) => this.filters.every((fn) => fn(r)));

      if (this.op === "update") {
        const patch = this.payload as Record<string, unknown>;
        const bumpTime = new Date(Date.now() + 1000).toISOString();
        for (const r of matched) {
          Object.assign(r, structuredClone(patch), { updated_at: bumpTime });
        }
        const out = this.singleMode ? matched[0] ?? null : matched;
        return { data: structuredClone(out), error: null };
      }

      if (this.isHead) {
        return { data: null, error: null, count: matched.length };
      }

      const sorted = [...matched];
      if (this.orderBy) {
        const { col, asc } = this.orderBy;
        sorted.sort((a, b) => (String(a[col] ?? "") < String(b[col] ?? "") ? (asc ? -1 : 1) : (asc ? 1 : -1)));
      }
      const sliced = this.limitNum !== null ? sorted.slice(this.offset, this.offset + this.limitNum) : sorted;
      if (this.singleMode === "single" || this.singleMode === "maybe") {
        return { data: structuredClone(sliced[0] ?? null), error: null };
      }
      return { data: structuredClone(sliced), error: null };
    }
  }

  return {
    db: { from: (t: string) => new QueryBuilder(t) } as unknown as Db,
    tables,
  };
}

describe("Backend Import Execution, Idempotency, Permissions & Rollback", () => {
  it.each([
    { excludedRowNumbers: [], expectedStatus: "duplicate_post_linked" },
    { excludedRowNumbers: [1], expectedStatus: "created" },
    { excludedRowNumbers: [2], expectedStatus: "excluded" },
  ])("processes an acknowledged duplicate post with exclusions $excludedRowNumbers", async ({ excludedRowNumbers, expectedStatus }) => {
    const { db, tables } = createMockDb("admin");
    const result = await executeImportJob(db, "ws-1", "user-1", "admin@thunder.test", {
      sourceType: "csv",
      duplicateStrategy: "merge",
      rows: [
        { Name: "Sam", IG: "@sam", Post: "https://www.instagram.com/reel/Shared/" },
        { Name: "Sam", IG: "@sam", Post: "https://m.instagram.com/sam/reels/Shared?snk=share, https://www.instagram.com/p/Another/" },
      ],
      mapping: { Name: "name", IG: "handle", Post: "sample_posts" },
      warningRowNumbers: [2],
      excludedRowNumbers,
    });

    expect(result).toMatchObject({ created: 1, failed: 0 });
    const expected = ["https://www.instagram.com/reel/Shared/"];
    if (!excludedRowNumbers.includes(2)) expected.push("https://www.instagram.com/p/Another/");
    expect(tables.influencers_thunder[0].sample_posts).toEqual(expected);
    expect(tables.import_row_results_thunder.find((row) => row.row_number === 2)?.status).toBe(expectedStatus);
  });

  it("keeps legacy workspace memberships import-capable when the role column is absent", async () => {
    const { db, tables } = createMockDb();
    delete tables.workspace_members_thunder[0].role;

    await expect(getMemberRole(db, "ws-1", "user-1")).resolves.toBe("admin");
  });

  it("skips unresolved same-name influencers and merges media aliases without inserting a second record", async () => {
    const { db, tables } = createMockDb();
    tables.influencers_thunder.push({
      id: "existing-sam", workspace_id: "ws-1", name: "Sam Rao", handle: "sam",
      sample_posts: [], other_profiles: [], platform_account_ids: {},
    });
    const result = await executeImportJob(db, "ws-1", "user-1", "admin@thunder.test", {
      sourceType: "excel",
      duplicateStrategy: "merge",
      rows: [
        { Name: "  Sam   Rao  ", IG: "", Reel: "AssetMatch1" },
        { Name: "Sam Rao", IG: "@SAM", Reel: "https://m.instagram.com/reels/AssetMatch1?igsh=legacy" },
        { Name: "SAM RAO", IG: "", Reel: "Unreviewed2" },
      ],
      mapping: { Name: "name", IG: "handle", Reel: "sample_posts" },
    });
    expect(result).toMatchObject({ created: 0, merged: 1, skipped: 2 });
    expect(tables.influencers_thunder).toHaveLength(1);
    expect(tables.influencers_thunder[0].sample_posts).toEqual(["https://www.instagram.com/p/AssetMatch1/"]);
    expect(tables.import_row_results_thunder.find((row) => row.row_number === 3)?.status).toBe("potential_duplicate");
  });

  it("matches a reel already linked to an influencer after the first page of campaign posts", async () => {
    const { db, tables } = createMockDb();
    tables.influencers_thunder.push({ id: "existing-sam", workspace_id: "ws-1", name: "Sam", handle: "sam" });
    tables.deals_thunder.push({ id: "deal-sam", workspace_id: "ws-1", influencer_id: "existing-sam" });
    for (let i = 0; i < 1000; i++) {
      tables.posts_thunder.push({ id: String(i).padStart(5, "0"), workspace_id: "ws-1", deal_id: "unrelated", url: `https://instagram.com/p/Filler${i}/` });
    }
    tables.posts_thunder.push({ id: "last-post", workspace_id: "ws-1", deal_id: "deal-sam", url: "https://instagr.am/reel/TraceCode1/" });
    const preview = await prepareImportPreview(db, "ws-1", "user-1", {
      rows: [{ Reel: "TraceCode1" }], mapping: { Reel: "sample_posts" },
    });
    expect(preview.rows[0]).toMatchObject({ classification: "existing", matchedInfluencerId: "existing-sam" });
  });

  it("executes partial imports, blocks repeated idempotent submissions, and exports safe reports", async () => {
    const { db, tables } = createMockDb("admin");
    const rows = [
      { Name: "Valid Creator", IG: "@valid_one", Followers: "25K", Email: "valid@test.com" },
      { Name: "Invalid Creator", IG: "https://instagram.com/reel/bad", Followers: "10K", Email: "bad" },
    ];
    const mapping = { Name: "name", IG: "handle", Followers: "followers", Email: "email" } as const;

    const res = await executeImportJob(db, "ws-1", "user-1", "admin@thunder.test", {
      idempotencyKey: "idem-123",
      sourceType: "csv",
      fileName: "creators.csv",
      duplicateStrategy: "merge",
      rows,
      mapping,
    });

    expect(res.status).toBe("partially_completed");
    expect(res.created).toBe(1);
    expect(res.failed).toBe(1);
    expect(tables.influencers_thunder).toHaveLength(1);

    // Repeated submission with same idempotencyKey returns existing job without creating duplicates
    const retry = await executeImportJob(db, "ws-1", "user-1", "admin@thunder.test", {
      idempotencyKey: "idem-123",
      sourceType: "csv",
      fileName: "creators.csv",
      duplicateStrategy: "merge",
      rows,
      mapping,
    });
    expect(retry.idempotentHit).toBe(true);
    expect(retry.jobId).toBe(res.jobId);
    expect(tables.influencers_thunder).toHaveLength(1);

    const history = await listImportJobs(db, "ws-1");
    expect(history).toHaveLength(1);

    const details = await getImportJobDetails(db, "ws-1", res.jobId);
    expect(details.rows).toHaveLength(2);

    const failedCsv = await buildJobReportCsv(db, "ws-1", res.jobId, "failed");
    expect(failedCsv).toContain("Invalid Creator");
    expect(failedCsv).not.toContain("Valid Creator");
  });

  it("enforces viewer permissions and safely rolls back unmodified records while preserving later edits", async () => {
    const viewerMock = createMockDb("viewer");
    await expect(
      executeImportJob(viewerMock.db, "ws-1", "user-1", "viewer@thunder.test", {
        sourceType: "csv",
        duplicateStrategy: "merge",
        rows: [{ Name: "Test", IG: "@test" }],
        mapping: { Name: "name", IG: "handle" },
      }),
    ).rejects.toThrow(/permission/i);

    const { db, tables } = createMockDb("admin");
    const exec = await executeImportJob(db, "ws-1", "user-1", "admin@thunder.test", {
      sourceType: "csv",
      duplicateStrategy: "merge",
      rows: [
        { Name: "Untouched Creator", IG: "@untouched_one" },
        { Name: "Edited Later Creator", IG: "@edited_later" },
      ],
      mapping: { Name: "name", IG: "handle" },
    });
    expect(exec.created).toBe(2);

    // Simulate another teammate editing the second influencer after import
    const secondInf = tables.influencers_thunder.find((r) => r.handle === "edited_later")!;
    secondInf.city = "Chennai";
    secondInf.updated_at = "2099-01-01T00:00:00.000Z";

    const rb = await rollbackImportJob(db, "ws-1", "user-1", exec.jobId);
    expect(rb.revertedCreates).toBe(1);
    expect(rb.skippedModified).toBe(1);

    const untouched = tables.influencers_thunder.find((r) => r.handle === "untouched_one")!;
    expect(untouched.deleted_at).not.toBeNull();
    expect(secondInf.deleted_at).toBeNull();
    expect(secondInf.city).toBe("Chennai");
  });

  it("supports cancelling a pending/processing job and keeps existing influencer validation intact", async () => {
    const { db, tables } = createMockDb("admin");
    tables.import_jobs_thunder.push({
      id: "00000001-0000-4000-8000-000000000099",
      workspace_id: "ws-1",
      status: "processing",
      created_at: new Date().toISOString(),
    });
    const cancelled = await cancelImportJob(db, "ws-1", "user-1", "00000001-0000-4000-8000-000000000099");
    expect(cancelled.status).toBe("cancelled");

    // Existing influencer regression check
    expect(normalizeHandle("https://instagram.com/Test.User/")).toBe("test.user");
    const parsed = influencerInput.safeParse({
      name: "Test User",
      handle: "@test.user",
      open_to_barter: false,
      languages: ["english"],
      niche_tags: ["food"],
      content_styles: [],
      formats: ["reel"],
      sample_posts: [
        "https://MEDIA.example.com/Photo.JPG/?UTM_source=ig",
        "https://media.example.com/Photo.JPG?snk=share",
        "https://media.example.com/photo.JPG",
      ],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.sample_posts).toEqual(["https://media.example.com/Photo.JPG", "https://media.example.com/photo.JPG"]);
  });

  it("merges linked potential_duplicate reel-only rows into the confirmed existing influencer without creating duplicates", async () => {
    const { db, tables } = createMockDb("admin");
    tables.influencers_thunder.push({
      id: "inf-mansi",
      workspace_id: "ws-1",
      name: "Mansi",
      handle: "khana_peena_recipe",
      city: null,
      followers: null,
      avg_reel_views: null,
      sample_posts: ["https://MEDIA.example.com/photo.jpg/?srtk=legacy", "https://media.example.com/photo.jpg?utm_source=legacy"],
      other_profiles: [],
      platform_account_ids: {},
      niche_tags: [],
      languages: [],
      content_styles: [],
      formats: [],
      tags: [],
      platform_tiers: {},
      open_to_barter: false,
      enrichment_required: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    });

    const res = await executeImportJob(db, "ws-1", "user-1", "admin@thunder.test", {
      sourceType: "csv",
      duplicateStrategy: "merge",
      rows: [
        { Name: "Mansi", Link: "https://www.instagram.com/reel/MansiReel1/", City: "Delhi NCR", Views: "2.3M" },
        { Name: "Mansi", Link: "https://www.instagram.com/p/MansiPhoto2/" },
      ],
      mapping: { Name: "name", Link: "sample_posts", City: "city", Views: "avg_reel_views" },
      confirmedDuplicateMatches: { 1: "inf-mansi", 2: "inf-mansi" },
    });

    expect(res.merged).toBe(2);
    expect(res.created).toBe(0);
    expect(tables.influencers_thunder).toHaveLength(1);
    const updated = tables.influencers_thunder[0];
    expect(updated.handle).toBe("khana_peena_recipe");
    expect(updated.city).toBe("Delhi NCR");
    expect(updated.avg_reel_views).toBe(2_300_000);
    const expected = ["https://media.example.com/photo.jpg", "https://www.instagram.com/reel/MansiReel1/", "https://www.instagram.com/p/MansiPhoto2/"];
    expect(updated.sample_posts).toEqual(expected);

    await executeImportJob(db, "ws-1", "user-1", "admin@thunder.test", {
      sourceType: "csv",
      duplicateStrategy: "update",
      rows: [{ Name: "Mansi", Link: "https://m.instagram.com/khana_peena_recipe/reels/MansiReel1?snk=reimport" }],
      mapping: { Name: "name", Link: "sample_posts" },
    });
    expect(tables.influencers_thunder).toHaveLength(1);
    expect(updated.sample_posts).toEqual(expected);
  });
});
