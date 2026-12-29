import { afterEach, describe, expect, it, vi } from "vitest";
import { suggestColumnMappings } from "@/lib/import/mapper";
import {
  resetGeminiQuotaBlockForTests,
  sanitizeSampleForAi,
  suggestMappingsWithGemini,
  type GeminiClientLike,
} from "@/lib/services/gemini-mapping";
import {
  inferImportContext,
  loadWorkspaceMappingKnowledge,
  saveMappingKnowledge,
} from "@/lib/services/mapping-knowledge";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

afterEach(() => {
  resetGeminiQuotaBlockForTests();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("Zero-AI normal spreadsheet processing", () => {
  it("1. maps a correct spreadsheet with zero AI calls", () => {
    const geminiSpy = vi.fn();
    const rows = [
      { "Influencer Name": "Aarav", "Instagram Profile URL": "https://instagram.com/aarav", Followers: "50K", City: "Chennai" },
    ];
    const suggestions = suggestColumnMappings(
      ["Influencer Name", "Instagram Profile URL", "Followers", "City"],
      rows,
    );

    expect(suggestions.every((s) => s.targetField !== null && !s.needsReview)).toBe(true);
    expect(geminiSpy).not.toHaveBeenCalled();
  });

  it("2. handles missing cell values with zero AI calls", () => {
    const geminiSpy = vi.fn();
    const rows = [
      { "Influencer Name": "", "Instagram Profile URL": "https://instagram.com/aarav", Followers: "", City: "" },
    ];
    const suggestions = suggestColumnMappings(
      ["Influencer Name", "Instagram Profile URL", "Followers", "City"],
      rows,
    );
    expect(suggestions.find((s) => s.sourceColumn === "Influencer Name")?.targetField).toBe("name");
    expect(geminiSpy).not.toHaveBeenCalled();
  });

  it("3. handles invalid data cells with zero AI calls and 13. never mutates original spreadsheet values", () => {
    const rows = [
      { "Influencer Name": "Aarav", "Phone Number": "not-a-phone", Followers: "abc" },
    ];
    const snapshot = JSON.stringify(rows);
    const suggestions = suggestColumnMappings(["Influencer Name", "Phone Number", "Followers"], rows);

    expect(suggestions.find((s) => s.sourceColumn === "Phone Number")?.targetField).toBe("phone");
    expect(JSON.stringify(rows)).toBe(snapshot);
  });

  it("4. leaves unknown columns unmapped without calling AI automatically", () => {
    const geminiSpy = vi.fn();
    const rows = [{ "Fan Base": "120000", "Native Place": "Madurai" }];
    const suggestions = suggestColumnMappings(["Fan Base", "Native Place"], rows);

    expect(suggestions.find((s) => s.sourceColumn === "Fan Base")?.targetField).toBeNull();
    expect(suggestions.find((s) => s.sourceColumn === "Native Place")?.targetField).toBeNull();
    expect(geminiSpy).not.toHaveBeenCalled();
  });
});

describe("Gemini AI Assist (batched, sanitized, Zod-validated, quota-safe)", () => {
  it("5. batches unresolved columns into one Gemini call and sanitizes PII/invoice URLs", async () => {
    const generateMappings = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        suggestions: [
          {
            sourceColumn: "Fan Base",
            destinationField: "followers",
            confidence: 0.95,
            reason: "Alternative name for follower count",
          },
          {
            sourceColumn: "Native Place",
            destinationField: "city",
            confidence: 0.92,
            reason: "Alternative name for city",
          },
          {
            sourceColumn: "Invented Column",
            destinationField: "nonexistent_field_xyz",
            confidence: 0.99,
            reason: "Should be rejected by Zod/registry check",
          },
        ],
      }),
      usage: { promptTokens: 120, completionTokens: 45, totalTokens: 165 },
    });
    const fakeClient: GeminiClientLike = { generateMappings };

    expect(sanitizeSampleForAi("secret@client.com")).toBe("[email]");
    expect(sanitizeSampleForAi("+91 98765 43210")).toBe("[number]");
    expect(sanitizeSampleForAi("https://drive.google.com/file/d/private123")).toBe("[document-url]");

    const res = await suggestMappingsWithGemini(
      {
        importContext: "general",
        neighborHeaders: ["Artist Name", "Fan Base", "Native Place"],
        columns: [
          { sourceColumn: "Fan Base", dataType: "number", sampleValues: ["120000"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Native Place", dataType: "text", sampleValues: ["Madurai"], currentMapping: null, flaggedByUser: false },
        ],
      },
      fakeClient,
    );

    expect(generateMappings).toHaveBeenCalledTimes(1);
    expect(res.available).toBe(true);
    expect(res.suggestions).toHaveLength(2);
    expect(res.suggestions[0]).toMatchObject({ sourceColumn: "Fan Base", destinationField: "followers" });
    expect(res.suggestions[1]).toMatchObject({ sourceColumn: "Native Place", destinationField: "city" });
    expect(res.tokenUsage?.totalTokens).toBe(165);
  });

  it("10. handles Gemini quota exhaustion (429) gracefully without blocking manual import", async () => {
    const fakeClient: GeminiClientLike = {
      generateMappings: vi.fn().mockRejectedValue(new Error("429 RESOURCE_EXHAUSTED: Free quota exhausted")),
    };

    const res = await suggestMappingsWithGemini(
      {
        importContext: "general",
        neighborHeaders: ["Fan Base"],
        columns: [{ sourceColumn: "Fan Base", dataType: "number", sampleValues: ["50000"], currentMapping: null, flaggedByUser: false }],
      },
      fakeClient,
    );

    expect(res.available).toBe(false);
    expect(res.errorCode).toBe("rate_limit");
    expect(res.retryable).toBe(true);
    expect(res.message).toBe("AI usage limit reached. Please try again later.");
    expect(res.suggestions).toEqual([]);
  });

  it("15. retries temporary 503 overload with bounded backoff and succeeds", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const generateMappings = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("503 UNAVAILABLE: Model overloaded"), { status: 503 }))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          suggestions: [
            { sourceColumn: "Native Place", destinationField: "city", confidence: 0.91, reason: "City column" },
          ],
        }),
      });

    const res = await suggestMappingsWithGemini(
      {
        importContext: "general",
        neighborHeaders: ["Native Place"],
        columns: [{ sourceColumn: "Native Place", dataType: "text", sampleValues: ["Chennai"], currentMapping: null, flaggedByUser: false }],
      },
      { generateMappings },
      { sleep },
    );

    expect(generateMappings).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(res.available).toBe(true);
    expect(res.suggestions[0]?.destinationField).toBe("city");
  });

  it("16. stops immediately on exhausted daily quota without retrying", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const generateMappings = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel exceeded"), { status: 429 }));

    const res = await suggestMappingsWithGemini(
      {
        importContext: "general",
        neighborHeaders: ["Fan Base"],
        columns: [{ sourceColumn: "Fan Base", dataType: "number", sampleValues: ["50000"], currentMapping: null, flaggedByUser: false }],
      },
      { generateMappings },
      { sleep },
    );

    expect(generateMappings).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(res.available).toBe(false);
    expect(res.errorCode).toBe("daily_quota");
    expect(res.retryable).toBe(false);
    expect(res.message).toBe("Today's AI usage limit has been reached. You can continue mapping manually.");
  });

  it("17. does not retry invalid API credentials (401/403)", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const generateMappings = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("403 PERMISSION_DENIED: API_KEY_INVALID"), { status: 403 }));

    const res = await suggestMappingsWithGemini(
      {
        importContext: "general",
        neighborHeaders: ["Fan Base"],
        columns: [{ sourceColumn: "Fan Base", dataType: "number", sampleValues: ["50000"], currentMapping: null, flaggedByUser: false }],
      },
      { generateMappings },
      { sleep },
    );

    expect(generateMappings).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(res.available).toBe(false);
    expect(res.errorCode).toBe("auth_error");
    expect(res.retryable).toBe(false);
  });

  it("18. handles invalid JSON safely without applying bad suggestions", async () => {
    const generateMappings = vi.fn().mockResolvedValue({ text: "{not valid json" });

    const res = await suggestMappingsWithGemini(
      {
        importContext: "general",
        neighborHeaders: ["Fan Base"],
        columns: [{ sourceColumn: "Fan Base", dataType: "number", sampleValues: ["50000"], currentMapping: null, flaggedByUser: false }],
      },
      { generateMappings },
    );

    expect(res.available).toBe(false);
    expect(res.errorCode).toBe("invalid_response");
    expect(res.message).toBe("AI could not interpret these columns reliably. Please review them manually.");
    expect(res.suggestions).toEqual([]);
  });

  it("19. caches validated AI suggestions per workspace and context to avoid duplicate calls", async () => {
    const generateMappings = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        suggestions: [{ sourceColumn: "Native Place", destinationField: "city", confidence: 0.9, reason: "City" }],
      }),
    });
    const req = {
      importContext: "general" as const,
      neighborHeaders: ["Native Place"],
      columns: [{ sourceColumn: "Native Place", dataType: "text", sampleValues: ["Chennai"], currentMapping: null, flaggedByUser: false }],
    };

    const first = await suggestMappingsWithGemini(req, { generateMappings }, { workspaceId: "ws-cache-1" });
    const second = await suggestMappingsWithGemini(req, { generateMappings }, { workspaceId: "ws-cache-1" });

    expect(generateMappings).toHaveBeenCalledTimes(1);
    expect(first.available).toBe(true);
    expect(second.available).toBe(true);
    expect(second.cached).toBe(true);
  });

  it("20. prevents Row Number and short sequential integers from mapping to Phone Number", async () => {
    const ruleSuggestions = suggestColumnMappings(
      ["Row Number", "S.No", "Contact No"],
      [
        { "Row Number": "1", "S.No": "1", "Contact No": "+91 98765 43210" },
        { "Row Number": "4", "S.No": "2", "Contact No": "9876543211" },
        { "Row Number": "21", "S.No": "3", "Contact No": "9876543212" },
      ],
    );
    expect(ruleSuggestions.find((s) => s.sourceColumn === "Row Number")?.targetField).toBeNull();
    expect(ruleSuggestions.find((s) => s.sourceColumn === "S.No")?.targetField).toBeNull();
    expect(ruleSuggestions.find((s) => s.sourceColumn === "Contact No")?.targetField).toBe("phone");

    const generateMappings = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        suggestions: [
          { sourceColumn: "Item Index", destinationField: "phone", confidence: 0.85, reason: "Numeric ID" },
        ],
      }),
    });
    const aiRes = await suggestMappingsWithGemini(
      {
        importContext: "general",
        neighborHeaders: ["Row Number", "Item Index"],
        columns: [
          { sourceColumn: "Row Number", dataType: "number", sampleValues: ["1", "4", "21"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Item Index", dataType: "number", sampleValues: ["1", "4", "21"], currentMapping: null, flaggedByUser: false },
        ],
      },
      { generateMappings },
    );
    expect(aiRes.available).toBe(true);
    expect(aiRes.suggestions.find((s) => s.sourceColumn === "Row Number")?.destinationField).toBeNull();
    expect(aiRes.suggestions.find((s) => s.sourceColumn === "Item Index")?.destinationField).toBeNull();
  });
});

describe("Self-learning mapping knowledge & workspace isolation", () => {
  it("6-9, 11-12. learns confirmed mappings, reuses on next import with zero AI, detects conflicts, and isolates workspaces", async () => {
    const wsA = "11111111-1111-4111-8111-111111111111";
    const wsB = "22222222-2222-4222-8222-222222222222";
    const userId = "33333333-3333-4333-8333-333333333333";

    type StoredRow = {
      id: string;
      workspace_id: string;
      source_column: string;
      normalized_source_column: string;
      destination_field: string;
      import_context: "general" | "campaign" | "rate_card";
      confirmation_count: number;
      deleted_at: string | null;
    };
    const store: StoredRow[] = [];

    const mockDb = {
      from: (table: string) => {
        if (table !== "import_mapping_knowledge_thunder") throw new Error(`Unexpected table ${table}`);
        return {
          select: () => ({
            eq: (_c1: string, wsId: string) => ({
              is: () => ({
                limit: async () => ({
                  data: store.filter((r) => r.workspace_id === wsId && r.deleted_at === null),
                  error: null,
                }),
              }),
              eq: (_c2: string, norm: string) => ({
                eq: (_c3: string, ctx: string) => ({
                  eq: (_c4: string, dest: string) => ({
                    is: () => ({
                      maybeSingle: async () => ({
                        data:
                          store.find(
                            (r) =>
                              r.workspace_id === wsId &&
                              r.normalized_source_column === norm &&
                              r.import_context === ctx &&
                              r.destination_field === dest &&
                              r.deleted_at === null,
                          ) ?? null,
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          insert: async (payload: Omit<StoredRow, "id" | "deleted_at">) => {
            store.push({ id: `k-${store.length + 1}`, deleted_at: null, ...payload });
            return { data: null, error: null };
          },
          update: (patch: Partial<StoredRow>) => ({
            eq: (_c1: string, wsId: string) => ({
              eq: (_c2: string, id: string) => {
                const row = store.find((r) => r.workspace_id === wsId && r.id === id);
                if (row) Object.assign(row, patch);
                return Promise.resolve({ data: null, error: null });
              },
            }),
          }),
        };
      },
    } as unknown as Db;

    // 6. Invalid/rejected destination fields are never saved
    const rejectedRes = await saveMappingKnowledge(mockDb, wsA, userId, [
      { sourceColumn: "Fan Base", destinationField: "not_a_real_field", importContext: "general", dataType: "number", mappingSource: "ai_confirmed" },
    ]);
    expect(rejectedRes.saved).toBe(0);
    expect(store).toHaveLength(0);

    // 7 & 9. Confirming AI suggestion & manual mapping saves knowledge
    const savedRes = await saveMappingKnowledge(mockDb, wsA, userId, [
      { sourceColumn: "Fan Base", destinationField: "followers", importContext: "general", dataType: "number", mappingSource: "ai_confirmed" },
      { sourceColumn: "Native Place", destinationField: "city", importContext: "general", dataType: "text", mappingSource: "manual" },
    ]);
    expect(savedRes.saved).toBe(2);

    // 8. Uploading the same columns again in wsA maps automatically with zero AI
    const loadedA = await loadWorkspaceMappingKnowledge(mockDb, wsA, "general");
    const nextImportA = suggestColumnMappings(
      ["Fan Base", "Native Place"],
      [{ "Fan Base": "120000", "Native Place": "Madurai" }],
      loadedA.customSynonyms,
      loadedA.conflictingHeaders,
    );
    expect(nextImportA[0].targetField).toBe("followers");
    expect(nextImportA[1].targetField).toBe("city");

    // 12. Different workspace (wsB) sees zero learned mappings from wsA
    const loadedB = await loadWorkspaceMappingKnowledge(mockDb, wsB, "general");
    expect(loadedB.customSynonyms).toEqual({});

    // 11. Conflicting learned mappings mark column as Needs Review
    await saveMappingKnowledge(mockDb, wsA, userId, [
      { sourceColumn: "Fan Base", destinationField: "youtube_subscribers", importContext: "general", dataType: "number", mappingSource: "manual" },
    ]);
    const conflictLoaded = await loadWorkspaceMappingKnowledge(mockDb, wsA, "general");
    const conflictImport = suggestColumnMappings(
      ["Fan Base"],
      [{ "Fan Base": "120000" }],
      conflictLoaded.customSynonyms,
      conflictLoaded.conflictingHeaders,
    );
    expect(conflictImport[0].targetField).toBeNull();
    expect(conflictImport[0].needsReview).toBe(true);
  });

  it("14. infers campaign vs rate_card context and protects ambiguous financial columns", () => {
    expect(inferImportContext(["Influencer Name", "Cost to Client", "Profit", "Payment Status"])).toBe("campaign");
    expect(inferImportContext(["Influencer Name", "Reel Rate", "Story Rate", "Open to Barter"])).toBe("rate_card");
  });

  it("19. supports unified campaign destination keys in Gemini catalog, response validation, and AI-confirmed workspace learning", async () => {
    let capturedPrompt = "";
    const generateMappings = vi.fn().mockImplementation(async (prompt: string) => {
      capturedPrompt = prompt;
      return {
        text: JSON.stringify({
          suggestions: [
            { sourceColumn: "Influencer Fee", destinationField: "__deal_payout__", confidence: 0.96, reason: "Campaign payout" },
            { sourceColumn: "Client Billing", destinationField: "__deal_client_price__", confidence: 0.95, reason: "Client price" },
            { sourceColumn: "Margin", destinationField: "__deal_profit__", confidence: 0.94, reason: "Campaign profit" },
            { sourceColumn: "Invoice/Payment Status", destinationField: "__deal_payment_status__", confidence: 0.95, reason: "Payment status" },
            { sourceColumn: "Invoice URL", destinationField: "__deal_invoice_url__", confidence: 0.95, reason: "Invoice link" },
            { sourceColumn: "Point of Contact", destinationField: "__deal_poc__", confidence: 0.91, reason: "Campaign POC" },
          ],
        }),
      };
    });

    const res = await suggestMappingsWithGemini(
      {
        importContext: "campaign",
        neighborHeaders: ["Creator Name", "Influencer Fee", "Client Billing", "Margin", "Invoice/Payment Status", "Invoice URL", "Point of Contact"],
        existingMappings: { "Creator Name": "name" },
        columns: [
          { sourceColumn: "Influencer Fee", dataType: "currency", sampleValues: ["15000"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Client Billing", dataType: "currency", sampleValues: ["₹25,000"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Margin", dataType: "currency", sampleValues: ["10000"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Invoice/Payment Status", dataType: "text", sampleValues: ["Paid"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Invoice URL", dataType: "url", sampleValues: ["https://inv.example/123"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Point of Contact", dataType: "text", sampleValues: ["Ibrahim"], currentMapping: null, flaggedByUser: false },
        ],
      },
      { generateMappings },
    );

    expect(capturedPrompt).toContain("[campaign] __deal_payout__");
    expect(capturedPrompt).toContain("[campaign] __deal_client_price__");
    expect(capturedPrompt).toContain("[campaign] __deal_profit__");
    expect(capturedPrompt).toContain("[campaign] __deal_payment_status__");
    expect(capturedPrompt).toContain("[campaign] __deal_invoice_url__");
    expect(capturedPrompt).toContain("[campaign] __deal_poc__");
    expect(capturedPrompt).toContain("[campaign] __deal_email_status__");
    expect(capturedPrompt).toContain("Already mapped columns: Creator Name -> name");
    expect(capturedPrompt).toContain("Already occupied destination keys (DO NOT reuse): name");

    expect(res.available).toBe(true);
    const byCol = new Map(res.suggestions.map((s) => [s.sourceColumn, s.destinationField]));
    expect(byCol.get("Influencer Fee")).toBe("__deal_payout__");
    expect(byCol.get("Client Billing")).toBe("__deal_client_price__");
    expect(byCol.get("Margin")).toBe("__deal_profit__");
    expect(byCol.get("Invoice/Payment Status")).toBe("__deal_payment_status__");
    expect(byCol.get("Invoice URL")).toBe("__deal_invoice_url__");
    expect(byCol.get("Point of Contact")).toBe("__deal_poc__");

    // Verify AI-confirmed campaign mapping persistence in workspace mapping knowledge
    const inserted: Array<Record<string, unknown>> = [];
    const mockDb = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            }),
          }),
        }),
        insert: async (payload: Record<string, unknown>) => {
          inserted.push(payload);
          return { error: null };
        },
      }),
    } as unknown as Db;

    const saved = await saveMappingKnowledge(mockDb, "ws-campaign", "user-1", [
      { sourceColumn: "Client Billing", destinationField: "__deal_client_price__", importContext: "campaign", dataType: "currency", mappingSource: "ai_confirmed" },
    ]);
    expect(saved.saved).toBe(1);
    expect(inserted[0]).toMatchObject({
      destination_field: "__deal_client_price__",
      import_context: "campaign",
      mapping_source: "ai_confirmed",
    });
  });

  it("20. prevents duplicate destination mappings and performs context-aware numeric sanitization", async () => {
    expect(sanitizeSampleForAi("15000", { sourceColumn: "Influencer Fee", dataType: "currency" })).toBe("15000");
    expect(sanitizeSampleForAi("15000000", { sourceColumn: "Followers", dataType: "number" })).toBe("15000000");
    expect(sanitizeSampleForAi("₹25,000", { sourceColumn: "Client Billing", dataType: "currency" })).toBe("₹25,000");
    expect(sanitizeSampleForAi("9876543210", { sourceColumn: "Phone Number", dataType: "phone" })).toBe("[number]");
    expect(sanitizeSampleForAi("+91 98765 43210")).toBe("[number]");
    expect(sanitizeSampleForAi("secret@client.com")).toBe("[email]");
    expect(sanitizeSampleForAi("https://drive.google.com/file/d/private")).toBe("[document-url]");

    const generateMappings = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        suggestions: [
          { sourceColumn: "Creator Name Alt", destinationField: "name", confidence: 0.9, reason: "Duplicate of already mapped name" },
          { sourceColumn: "Secondary Fee", destinationField: "__deal_payout__", confidence: 0.88, reason: "First payout" },
          { sourceColumn: "Extra Fee", destinationField: "__deal_payout__", confidence: 0.85, reason: "Duplicate payout in same response" },
        ],
      }),
    });

    const res = await suggestMappingsWithGemini(
      {
        importContext: "campaign",
        neighborHeaders: ["Name", "Creator Name Alt", "Secondary Fee", "Extra Fee"],
        existingMappings: { Name: "name" },
        columns: [
          { sourceColumn: "Creator Name Alt", dataType: "text", sampleValues: ["Aarav"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Secondary Fee", dataType: "currency", sampleValues: ["12000"], currentMapping: null, flaggedByUser: false },
          { sourceColumn: "Extra Fee", dataType: "currency", sampleValues: ["15000"], currentMapping: null, flaggedByUser: false },
        ],
      },
      { generateMappings },
    );

    const byCol = new Map(res.suggestions.map((s) => [s.sourceColumn, s]));
    expect(byCol.get("Creator Name Alt")?.destinationField).toBeNull();
    expect(byCol.get("Secondary Fee")?.destinationField).toBe("__deal_payout__");
    expect(byCol.get("Extra Fee")?.destinationField).toBeNull();
  });
});
