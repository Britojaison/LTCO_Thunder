import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildDemographicBuckets,
  summarizeAudienceOverview,
} from "@/lib/audience-insights-types";

vi.mock("server-only", () => ({}));

import {
  disconnectInfluencerAudience,
  fetchAudienceDemographicsFromMeta,
  isMetaOAuthConfigured,
  syncInfluencerAudienceRow,
} from "@/lib/services/audience-insights";
import {
  decryptSecretToken,
  encryptSecretToken,
  hashOneTimeToken,
} from "@/lib/services/token-crypto";

describe("Audience Insights helpers & encryption", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("computes accurate percentages, preserves Unspecified gender, and ranks locations", () => {
    const countries = buildDemographicBuckets(
      [
        { dimension_values: ["US"], value: 20 },
        { dimension_values: ["IN"], value: 75 },
        { dimension_values: ["AE"], value: 5 },
      ],
      "country",
    );
    expect(countries[0]).toMatchObject({ key: "IN", label: "India", count: 75, percentage: 75 });
    expect(countries[1]).toMatchObject({ key: "US", count: 20, percentage: 20 });

    const genders = buildDemographicBuckets(
      [
        { dimension_values: ["F"], value: 60 },
        { dimension_values: ["M"], value: 35 },
        { dimension_values: ["U"], value: 5 },
      ],
      "gender",
    );
    expect(genders.map((g) => g.label)).toEqual(["Female", "Male", "Unspecified"]);
    expect(genders[2].percentage).toBe(5);

    const ages = buildDemographicBuckets(
      [
        { dimension_values: ["25-34"], value: 50 },
        { dimension_values: ["18-24"], value: 30 },
      ],
      "age",
    );
    expect(ages.map((a) => a.key)).toEqual(["18-24", "25-34"]);
  });

  it("detects Meta OAuth configuration from META_* or FACEBOOK_* env vars", () => {
    delete process.env.META_APP_ID;
    delete process.env.META_APP_SECRET;
    delete process.env.FACEBOOK_APP_ID;
    delete process.env.FACEBOOK_APP_SECRET;
    expect(isMetaOAuthConfigured()).toBe(false);

    process.env.META_APP_ID = "1564423834806785";
    process.env.META_APP_SECRET = "secret-value";
    expect(isMetaOAuthConfigured()).toBe(true);
  });

  it("encrypts and decrypts OAuth tokens server-side with AES-256-GCM", () => {
    process.env.META_TOKEN_ENCRYPTION_KEY = "test-encryption-secret-key";
    const cipher = encryptSecretToken("EAAG_test_secret_token");
    expect(cipher).not.toContain("EAAG_test_secret_token");
    expect(decryptSecretToken(cipher)).toBe("EAAG_test_secret_token");
    expect(hashOneTimeToken("abc")).toBe(hashOneTimeToken("abc"));
    expect(hashOneTimeToken("abc")).not.toBe(hashOneTimeToken("abcd"));
  });

  it("fetches followers, engaged, and reached demographics separately using v24.0 params", async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("breakdown=country")) {
        return new Response(
          JSON.stringify({
            data: [{ total_value: { breakdowns: [{ results: [{ dimension_values: ["IN"], value: 120 }] }] } }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("breakdown=city")) {
        return new Response(
          JSON.stringify({
            data: [{ total_value: { breakdowns: [{ results: [{ dimension_values: ["Bengaluru, Karnataka"], value: 45 }] }] } }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("breakdown=age")) {
        return new Response(
          JSON.stringify({
            data: [{ total_value: { breakdowns: [{ results: [{ dimension_values: ["25-34"], value: 80 }] }] } }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [{ total_value: { breakdowns: [{ results: [{ dimension_values: ["F"], value: 90 }] }] } }],
        }),
        { status: 200 },
      );
    });

    const res = await fetchAudienceDemographicsFromMeta("178414000", "tok-1");
    expect(urls.some((u) => u.includes("metric=follower_demographics") && !u.includes("timeframe="))).toBe(true);
    expect(urls.some((u) => u.includes("metric=engaged_audience_demographics") && u.includes("timeframe=this_month"))).toBe(true);
    expect(urls.some((u) => u.includes("metric=reached_audience_demographics") && u.includes("timeframe=this_month"))).toBe(true);

    const overview = summarizeAudienceOverview(res.follower_demographics);
    expect(overview.topCountry?.label).toBe("India");
    expect(overview.topCity?.label).toBe("Bengaluru, Karnataka");
    expect(overview.topAge?.label).toBe("25-34");
    expect(overview.topGender?.label).toBe("Female");
  });

  it("preserves existing insights on rate limit and disconnects cleanly", async () => {
    process.env.META_TOKEN_ENCRYPTION_KEY = "test-encryption-secret-key";
    const updates: Array<Record<string, unknown>> = [];
    const upserts: Array<Record<string, unknown>> = [];

    const mockDb = {
      from() {
        const chain = {
          update(patch: Record<string, unknown>) {
            updates.push(patch);
            return chain;
          },
          upsert(row: Record<string, unknown>) {
            upserts.push(row);
            return Promise.resolve({ error: null });
          },
          eq() {
            return chain;
          },
          then(resolve: (v: { error: null }) => void) {
            resolve({ error: null });
          },
        };
        return chain;
      },
    } as never;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 4, message: "Rate limit" } }), {
        status: 403,
        headers: { "Retry-After": "1800" },
      }),
    );

    const existingInsights = {
      follower_demographics: {
        metric: "follower_demographics" as const,
        period: "lifetime" as const,
        timeframe: "lifetime" as const,
        periodLabel: "Lifetime followers",
        syncedAt: "2026-12-17T03:30:00Z",
        unavailableReason: null,
        breakdowns: {
          country: [{ key: "IN", label: "India", count: 100, percentage: 100 }],
          city: [],
          age: [],
          gender: [],
        },
      },
    };

    const syncRes = await syncInfluencerAudienceRow(mockDb, {
      id: "row-1",
      workspace_id: "ws-1",
      influencer_id: "inf-1",
      ig_account_id: "178414000",
      encrypted_access_token: encryptSecretToken("valid-tok"),
      insights: existingInsights,
    });

    expect(syncRes.status).toBe("rate_limited");
    expect(syncRes.insights.follower_demographics?.breakdowns.country[0].label).toBe("India");
    expect(updates[0]).toMatchObject({ connection_status: "rate_limited", sync_status: "rate_limited" });

    await disconnectInfluencerAudience(mockDb, "ws-1", "inf-1");
    expect(upserts[0]).toMatchObject({
      connection_status: "disconnected",
      encrypted_access_token: null,
      ig_account_id: null,
      next_sync_at: null,
    });
  });
});
