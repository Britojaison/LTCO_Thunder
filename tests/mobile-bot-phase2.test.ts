import { beforeEach, describe, expect, it, vi } from "vitest";
import { detectBotIntent } from "@/lib/mobile/bot/intent";
import type { BotPersistedSession, BotRuntimeContext } from "@/lib/mobile/bot/types";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  findByHandle: vi.fn(),
  createInfluencer: vi.fn(),
  lookupProfile: vi.fn(),
  instagramEnabled: vi.fn(() => false),
  refreshSelectedReelsFromInstagram: vi.fn(),
  listBrands: vi.fn(),
  listOpenCampaigns: vi.fn(),
  listCampaigns: vi.fn(),
  getCampaign: vi.fn(),
  createCampaign: vi.fn(),
  listStages: vi.fn(),
  addDealToStage: vi.fn(),
  addPost: vi.fn(),
  findWorkspaceReelByShortcode: vi.fn(),
}));

vi.mock("@/lib/services/influencers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/services/influencers")>("@/lib/services/influencers");
  return {
    ...actual,
    findByHandle: mocks.findByHandle,
    createInfluencer: mocks.createInfluencer,
  };
});

vi.mock("@/lib/services/instagram", () => ({
  instagramEnabled: mocks.instagramEnabled,
  lookupProfile: mocks.lookupProfile,
  refreshSelectedReelsFromInstagram: mocks.refreshSelectedReelsFromInstagram,
}));

vi.mock("@/lib/services/brands", () => ({
  listBrands: mocks.listBrands,
}));

vi.mock("@/lib/services/campaigns", async () => {
  const actual = await vi.importActual<typeof import("@/lib/services/campaigns")>("@/lib/services/campaigns");
  return {
    ...actual,
    listOpenCampaigns: mocks.listOpenCampaigns,
    listCampaigns: mocks.listCampaigns,
    getCampaign: mocks.getCampaign,
    createCampaign: mocks.createCampaign,
  };
});

vi.mock("@/lib/services/deals", () => ({
  listStages: mocks.listStages,
  addDealToStage: mocks.addDealToStage,
}));

vi.mock("@/lib/services/posts", () => ({
  addPost: mocks.addPost,
  findWorkspaceReelByShortcode: mocks.findWorkspaceReelByShortcode,
}));

import { handleMobileBotTurn } from "@/lib/mobile/bot/server-engine";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const BRAND_ID = "33333333-3333-4333-8333-333333333333";
const CAMP_ID = "44444444-4444-4444-8444-444444444444";
const INF_ID = "55555555-5555-4555-8555-555555555555";
const STAGE_ID = "66666666-6666-4666-8666-666666666666";
const DEAL_ID = "77777777-7777-4777-8777-777777777777";

const CONTEXT: BotRuntimeContext = {
  userName: "Brito",
  activeWorkspace: { id: WS_ID, name: "Thunder Agency" },
  workspaces: [
    { id: WS_ID, name: "Thunder Agency" },
    { id: "88888888-8888-4888-8888-888888888888", name: "Second Workspace" },
  ],
};

function makeEmptySession(): BotPersistedSession {
  return {
    activeWorkflow: null,
    currentState: "idle",
    pendingData: {},
    history: [],
    messages: [],
    lastActivityAt: "2026-12-29T06:00:00.000Z",
  };
}

function makeMockDb(opts?: {
  influencers?: Array<{ id: string; name: string; handle: string; followers: number | null; city?: string | null; engagement_rate?: number | null }>;
  existingDeal?: { id: string } | null;
  existingPost?: { id: string } | null;
  latestMetrics?: Record<string, number | null> | null;
}) {
  const infs = opts?.influencers ?? [
    { id: INF_ID, name: "Aarav Mehta", handle: "aarav.eats", followers: 85000, city: "Bengaluru", engagement_rate: 4.2 },
  ];

  const db = {
    from(table: string) {
      const chain: Record<string, unknown> = {
        select() { return chain; },
        eq() { return chain; },
        is() { return chain; },
        in() { return chain; },
        ilike() { return chain; },
        or() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        maybeSingle() {
          if (table === "influencers_thunder") return Promise.resolve({ data: infs[0] ?? null, error: null });
          if (table === "deals_thunder") return Promise.resolve({ data: opts?.existingDeal ?? null, error: null });
          if (table === "posts_thunder") return Promise.resolve({ data: opts?.existingPost ?? null, error: null });
          if (table === "post_latest_metrics_thunder") return Promise.resolve({ data: opts?.latestMetrics ?? null, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve: (val: { data: unknown; error: null }) => void) {
          if (table === "influencers_thunder") resolve({ data: infs, error: null });
          else resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };
  return db as never;
}

describe("Thunder Mobile Bot Phase 2 — Server FSM & Workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.instagramEnabled.mockReturnValue(false);
    mocks.listBrands.mockResolvedValue([{ id: BRAND_ID, name: "Tata" }]);
    mocks.listStages.mockResolvedValue([{ id: STAGE_ID, name: "Shortlisted", position: 0, kind: "open" }]);
    mocks.addDealToStage.mockResolvedValue({ dealId: DEAL_ID, created: true });
    mocks.addPost.mockResolvedValue({ postId: "99999999-9999-4999-8999-999999999999", sync: { status: "synced" } });
    mocks.refreshSelectedReelsFromInstagram.mockResolvedValue({
      processed: 1,
      updated: 1,
      failed: [],
      skipped: [],
      syncedAt: "2026-12-29T09:00:00.000Z",
    });
    mocks.findWorkspaceReelByShortcode.mockResolvedValue([]);
    mocks.createCampaign.mockResolvedValue(CAMP_ID);
    mocks.createInfluencer.mockResolvedValue(INF_ID);
  });

  it("validates Instagram URLs and rejects unsupported routes or non-Instagram domains", () => {
    expect(detectBotIntent("https://youtube.com/@creator").type).toBe("unsupported_url");
    expect(detectBotIntent("https://instagram.com/stories/user/123").type).toBe("unsupported_url");
    expect(detectBotIntent("https://instagram.com/explore/").type).toBe("unsupported_url");
    expect(detectBotIntent("https://www.instagram.com/savourydesserts/?igsh=abc")).toEqual({
      type: "instagram_profile",
      handle: "savourydesserts",
      url: "https://www.instagram.com/savourydesserts/",
    });
    expect(detectBotIntent("https://www.instagram.com/reel/DhZup0QsJvc/?igsh=xyz")).toEqual({
      type: "instagram_reel",
      code: "DhZup0QsJvc",
      url: "https://www.instagram.com/reel/DhZup0QsJvc/",
      kind: "reel",
    });
  });

  it("runs Add Influencer directly from pasted profile URL and detects existing duplicates", async () => {
    const db = makeMockDb();
    mocks.findByHandle.mockResolvedValueOnce({ id: INF_ID, name: "Aarav Mehta", handle: "aarav.eats" });

    const dupTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://instagram.com/aarav.eats",
    });
    expect(dupTurn.session.currentState).toBe("idle");
    expect(dupTurn.newMessages.at(-1)?.influencerCards?.[0].handle).toBe("aarav.eats");
    expect(mocks.createInfluencer).not.toHaveBeenCalled();

    // New influencer -> form -> confirm -> createInfluencer
    mocks.findByHandle.mockResolvedValue(null);
    const step1 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://instagram.com/new.creator?igsh=123",
    });
    expect(step1.session.currentState).toBe("add_influencer_form");

    const step2 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, step1.session, {
      kind: "form",
      formValues: { name: "New Creator", city: "Chennai", followers: "12000" },
      expectedState: "add_influencer_form",
    });
    expect(step2.session.currentState).toBe("add_influencer_confirm");

    const step3 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, step2.session, {
      kind: "action",
      value: "confirm_save_influencer",
      expectedState: "add_influencer_confirm",
    });
    expect(step3.session.currentState).toBe("idle");
    expect(step3.newMessages.at(-1)?.kind).toBe("success");
    expect(mocks.createInfluencer).toHaveBeenCalledTimes(1);
    expect(mocks.createInfluencer).toHaveBeenCalledWith(
      db,
      WS_ID,
      USER_ID,
      expect.objectContaining({ name: "New Creator", handle: "new.creator", followers: 12000 }),
    );
  });

  it("prompts for profile URL on /add_influencer, normalizes URLs, calls Business Discovery, handles fallback, supports @username, and rejects reel/unsupported URLs", async () => {
    const db = makeMockDb();
    mocks.findByHandle.mockResolvedValue(null);
    mocks.instagramEnabled.mockReturnValue(true);
    mocks.lookupProfile.mockResolvedValueOnce({
      instagram_account_id: "ig-123",
      handle: "ibuu",
      name: "Ibuu Official",
      bio: null,
      followers: 45000,
      media_count: 120,
      engagement_rate: 3.8,
      avg_reel_views: 12000,
    });

    const promptTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "action",
      text: "/add_influencer",
    });
    expect(promptTurn.session.currentState).toBe("add_influencer_awaiting_url");
    expect(promptTurn.newMessages.at(-1)?.text).toContain("Paste the Instagram profile link of the influencer you want to add.");
    expect(promptTurn.newMessages.at(-1)?.text).toContain("https://www.instagram.com/ibuu/");

    // Reject reel link within Add Influencer workflow
    const reelRejected = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, promptTurn.session, {
      kind: "text",
      text: "https://www.instagram.com/reel/DhZup0QsJvc/?igsh=xyz",
      expectedState: "add_influencer_awaiting_url",
    });
    expect(reelRejected.session.currentState).toBe("add_influencer_awaiting_url");
    expect(reelRejected.newMessages.at(-1)?.kind).toBe("error");
    expect(reelRejected.newMessages.at(-1)?.text).toContain("profile link");

    // Reject unsupported URL within Add Influencer workflow
    const badUrlRejected = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, promptTurn.session, {
      kind: "text",
      text: "https://youtube.com/@ibuu",
      expectedState: "add_influencer_awaiting_url",
    });
    expect(badUrlRejected.session.currentState).toBe("add_influencer_awaiting_url");
    expect(badUrlRejected.newMessages.at(-1)?.kind).toBe("error");

    // Accept profile URL with tracking parameters, normalize, pass extracted handle to lookupProfile, and go directly to confirmation when display name is returned
    const urlAccepted = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, promptTurn.session, {
      kind: "text",
      text: "https://www.instagram.com/ibuu/?igsh=abc&utm_source=ig_web_copy_link",
      expectedState: "add_influencer_awaiting_url",
    });
    expect(mocks.lookupProfile).toHaveBeenCalledWith("ibuu");
    expect(urlAccepted.session.currentState).toBe("add_influencer_confirm");
    expect(urlAccepted.session.pendingData.profileUrl).toBe("https://www.instagram.com/ibuu/");
    expect(urlAccepted.session.pendingData.name).toBe("Ibuu Official");
    expect(urlAccepted.newMessages.at(-1)?.text).toContain("Name: Ibuu Official");
    expect(urlAccepted.newMessages.at(-1)?.text).toContain("Instagram: @ibuu");
    expect(urlAccepted.newMessages.at(-1)?.text).toContain("Profile: https://www.instagram.com/ibuu/");

    // Optional Edit Details opens the prefilled form
    const editTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, urlAccepted.session, {
      kind: "action",
      value: "edit_influencer_details",
      expectedState: "add_influencer_confirm",
    });
    expect(editTurn.session.currentState).toBe("add_influencer_form");
    expect(editTurn.newMessages.at(-1)?.form?.fields.find((f) => f.name === "name")?.defaultValue).toBe("Ibuu Official");

    // Confirm & Save directly from retrieved confirmation saves with Business Discovery fields
    const savedDirect = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, urlAccepted.session, {
      kind: "action",
      value: "confirm_save_influencer",
      expectedState: "add_influencer_confirm",
    });
    expect(savedDirect.session.currentState).toBe("idle");
    expect(mocks.createInfluencer).toHaveBeenCalledWith(
      db,
      WS_ID,
      USER_ID,
      expect.objectContaining({
        name: "Ibuu Official",
        handle: "ibuu",
        followers: 45000,
        engagement_rate: 3.8,
        avg_reel_views: 12000,
      }),
    );

    // Support @username as alternative and fall back to username as default name when Business Discovery fails
    mocks.lookupProfile.mockRejectedValueOnce(new Error("Not a Business or Creator account"));
    const atUsernameTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, promptTurn.session, {
      kind: "text",
      text: "@ibuu",
      expectedState: "add_influencer_awaiting_url",
    });
    expect(mocks.lookupProfile).toHaveBeenLastCalledWith("ibuu");
    expect(atUsernameTurn.session.currentState).toBe("add_influencer_form");
    expect(atUsernameTurn.newMessages.at(-1)?.text).toContain("We couldn't retrieve this profile's details. You can continue manually.");
    expect(atUsernameTurn.newMessages.at(-1)?.form?.fields.find((f) => f.name === "name")?.defaultValue).toBe("ibuu");
  });

  it("runs Add Reel directly to existing campaign selection and blocks duplicate reel associations", async () => {
    const db = makeMockDb();
    mocks.listOpenCampaigns.mockResolvedValue([{ id: CAMP_ID, name: "Diwali Launch", brand: "Tata" }]);
    mocks.getCampaign.mockResolvedValue({ id: CAMP_ID, name: "Diwali Launch" });

    const s1 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://www.instagram.com/reel/DhZup0QsJvc/",
    });
    expect(s1.session.currentState).toBe("add_reel_select_campaign");
    expect(s1.newMessages.at(-1)?.selection?.options).toHaveLength(1);

    const s3 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s1.session, {
      kind: "selection",
      value: CAMP_ID,
      text: "Diwali Launch",
      expectedState: "add_reel_select_campaign",
    });
    expect(s3.session.currentState).toBe("add_reel_select_influencer");
    expect(s3.newMessages.at(-1)?.selection?.layout).toBe("grid");
    expect(s3.newMessages.at(-1)?.selection?.options[0]).toMatchObject({
      id: INF_ID,
      title: "Aarav Mehta",
      value: INF_ID,
    });
    expect(s3.newMessages.at(-1)?.selection?.options[0]?.subtitle).toContain("@aarav.eats");

    // /back from influencer selection restores the campaign selection prompt with actionable options
    const backFromInf = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s3.session, {
      kind: "action",
      text: "/back",
    });
    expect(backFromInf.session.currentState).toBe("add_reel_select_campaign");
    expect(backFromInf.newMessages.at(-1)?.selection?.options.length).toBeGreaterThan(0);
    expect(backFromInf.newMessages.at(-1)?.stepState).toBe("add_reel_select_campaign");

    const s4 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s3.session, {
      kind: "selection",
      value: INF_ID,
      text: "Aarav Mehta",
      expectedState: "add_reel_select_influencer",
    });
    expect(s4.session.currentState).toBe("add_reel_confirm");

    const s5 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s4.session, {
      kind: "action",
      value: "confirm_save_reel",
      text: "Confirm & Add Reel",
      expectedState: "add_reel_confirm",
    });
    expect(s5.session.currentState).toBe("idle");
    expect(mocks.addDealToStage).toHaveBeenCalledWith(db, WS_ID, USER_ID, CAMP_ID, INF_ID, STAGE_ID);
    expect(mocks.addPost).toHaveBeenCalledWith(
      db,
      WS_ID,
      USER_ID,
      DEAL_ID,
      expect.objectContaining({ url: "https://www.instagram.com/reel/DhZup0QsJvc/", format: "reel" }),
    );

    // When no campaigns exist, Add Reel shows the website creation message
    mocks.listOpenCampaigns.mockResolvedValueOnce([]);
    const noCampRes = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://www.instagram.com/reel/NoCampReel1/",
    });
    expect(noCampRes.session.currentState).toBe("idle");
    expect(noCampRes.newMessages.at(-1)?.text).toBe(
      "No campaigns available. Create a campaign on the Thunder website first.",
    );

    const dupDb = makeMockDb({ existingDeal: { id: DEAL_ID }, existingPost: { id: "post-1" } });
    mocks.findWorkspaceReelByShortcode.mockResolvedValueOnce([
      {
        postId: "post-1",
        url: "https://www.instagram.com/reel/DhZup0QsJvc/",
        shortcode: "DhZup0QsJvc",
        dealId: DEAL_ID,
        campaignId: CAMP_ID,
        campaignName: "Diwali Launch",
        influencerId: INF_ID,
        influencerName: "Aarav Mehta",
        influencerHandle: "aarav.eats",
      },
    ]);
    const dupCheck = await handleMobileBotTurn(dupDb, WS_ID, USER_ID, CONTEXT, s3.session, {
      kind: "selection",
      value: INF_ID,
    });
    expect(dupCheck.session.currentState).toBe("idle");
    expect(dupCheck.newMessages.at(-1)?.kind).toBe("warning");
  });

  it("detects duplicate reels immediately by shortcode across URL variations and before final save", async () => {
    const db = makeMockDb();

    // All URL variations normalize to the same shortcode ABC123
    const variations = [
      "https://www.instagram.com/reel/ABC123/",
      "https://instagram.com/reel/ABC123",
      "https://www.instagram.com/reels/ABC123/",
      "https://www.instagram.com/reel/ABC123/?igsh=xyz",
      "instagram.com/reel/ABC123",
    ];
    for (const variant of variations) {
      expect(detectBotIntent(variant)).toEqual({
        type: "instagram_reel",
        code: "ABC123",
        url: "https://www.instagram.com/reel/ABC123/",
        kind: "reel",
      });
    }

    mocks.findWorkspaceReelByShortcode.mockResolvedValue([
      {
        postId: "post-existing",
        url: "https://www.instagram.com/reel/ABC123/",
        shortcode: "ABC123",
        dealId: DEAL_ID,
        campaignId: CAMP_ID,
        campaignName: "Diwali Launch",
        influencerId: INF_ID,
        influencerName: "Aarav Mehta",
        influencerHandle: "aarav.eats",
      },
    ]);

    // Submitting a duplicate reel immediately warns without asking for campaign selection
    const dupImmediate = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://www.instagram.com/reels/ABC123/?igsh=xyz",
    });
    expect(mocks.findWorkspaceReelByShortcode).toHaveBeenCalledWith(
      db,
      WS_ID,
      "https://www.instagram.com/reel/ABC123/",
    );
    expect(dupImmediate.session.currentState).toBe("idle");
    const dupMsg = dupImmediate.newMessages.at(-1);
    expect(dupMsg?.kind).toBe("warning");
    expect(dupMsg?.text).toContain("This reel is already added to Diwali Launch.");
    expect(dupMsg?.text).toContain("Influencer: Aarav Mehta (@aarav.eats)");
    expect(dupMsg?.text).toContain("Reel: https://www.instagram.com/reel/ABC123/");
    expect(dupMsg?.actions?.map((a) => a.label)).toEqual(["Back to Welcome", "Cancel"]);

    // Concurrent duplicate detected right before saving in add_reel_confirm
    const confirmSession: BotPersistedSession = {
      activeWorkflow: "add_reel",
      currentState: "add_reel_confirm",
      pendingData: {
        reelUrl: "https://www.instagram.com/reel/ABC123/",
        campaignId: CAMP_ID,
        campaignName: "Diwali Launch",
        influencerId: INF_ID,
        influencerName: "Aarav Mehta",
        influencerHandle: "aarav.eats",
      },
      history: [],
      messages: [],
      lastActivityAt: "2026-12-29T06:00:00.000Z",
    };
    const dupConfirm = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, confirmSession, {
      kind: "action",
      value: "confirm_save_reel",
      expectedState: "add_reel_confirm",
    });
    expect(dupConfirm.session.currentState).toBe("idle");
    expect(dupConfirm.newMessages.at(-1)?.kind).toBe("warning");
    expect(dupConfirm.newMessages.at(-1)?.text).toContain("This reel is already added to Diwali Launch.");
    expect(mocks.addPost).not.toHaveBeenCalled();
  });

  it("safely resets legacy create_campaign sessions and ignores removed /create_campaign command", async () => {
    const db = makeMockDb();

    // /create_campaign is removed and silently ignored
    const removedCmd = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "/create_campaign",
    });
    expect(removedCmd.session.currentState).toBe("idle");
    expect(removedCmd.newMessages.filter((m) => m.sender === "bot")).toHaveLength(0);

    // Previously saved conversation in create_campaign_form resets cleanly to idle
    const legacySession = {
      ...makeEmptySession(),
      activeWorkflow: "create_campaign" as never,
      currentState: "create_campaign_form" as never,
    };
    const recovered = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, legacySession, {
      kind: "form",
      formValues: { name: "Legacy" },
    });
    expect(recovered.session.currentState).toBe("idle");
    expect(recovered.newMessages.at(-1)?.id).toMatch(/^bot-welcome-/);
    expect(mocks.createCampaign).not.toHaveBeenCalled();
  });

  it("handles interruptions, rejects stale actions, treats removed commands as errors, and consolidates lookup into Add Influencer", async () => {
    const db = makeMockDb();

    // /find_campaign and /find_influencer are removed from bot commands and silently ignored
    for (const removedCmd of ["/find_campaign", "/find_influencer"]) {
      const removed = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
        kind: "action",
        text: removedCmd,
      });
      expect(removed.newMessages.filter((m) => m.sender === "bot")).toHaveLength(0);
    }

    const addInf1 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "action",
      text: "/add_influencer",
    });
    expect(addInf1.session.currentState).toBe("add_influencer_awaiting_url");

    // Interruption check when starting /add_reel mid-workflow
    const interrupted = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, addInf1.session, {
      kind: "action",
      text: "/add_reel",
    });
    expect(interrupted.session.currentState).toBe("confirm_interrupt");

    // Stale expectedState is rejected cleanly AND restores the current actionable step below
    const stale = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, interrupted.session, {
      kind: "text",
      text: "https://instagram.com/aarav.eats",
      expectedState: "add_influencer_awaiting_url",
    });
    expect(stale.newMessages[0]?.kind).toBe("warning");
    expect(stale.newMessages.length).toBeGreaterThanOrEqual(2);
    expect(stale.session.currentState).toBe("confirm_interrupt");

    // All remaining commands work cleanly from idle
    for (const cmd of ["/add_influencer", "/add_reel", "/start"]) {
      const res = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
        kind: "action",
        text: cmd,
      });
      expect(res.newMessages.at(-1)?.kind).not.toBe("error");
    }

    // Removed commands (/clear, /clean, /help, /workspace) are silently ignored
    for (const removedCmd of ["/clear", "/clean", "/help", "/workspace"]) {
      const ignoredRes = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
        kind: "text",
        text: removedCmd,
      });
      expect(ignoredRes.newMessages.filter((m) => m.sender === "bot")).toHaveLength(0);
    }

    // Resume Add Influencer and verify existing influencer lookup displays profile card
    const resumed = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, interrupted.session, {
      kind: "action",
      value: "interrupt_continue",
      text: "Continue Current",
    });
    expect(resumed.session.currentState).toBe("add_influencer_awaiting_url");

    mocks.findByHandle.mockResolvedValueOnce({ id: INF_ID, name: "Aarav Mehta", handle: "aarav.eats" });
    const existingLookup = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, resumed.session, {
      kind: "text",
      text: "@aarav.eats",
    });
    expect(existingLookup.session.currentState).toBe("idle");
    expect(existingLookup.newMessages.at(-1)?.influencerCards).toHaveLength(1);
    expect(existingLookup.newMessages.at(-1)?.influencerCards?.[0].handle).toBe("aarav.eats");

    // /start resets the workspace conversation and shows a single welcome message with Add Influencer and Add Reel
    const restarted = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, interrupted.session, {
      kind: "text",
      text: "/start",
    });
    expect(restarted.session.currentState).toBe("idle");
    expect(restarted.session.activeWorkflow).toBeNull();
    expect(restarted.session.pendingData).toEqual({});
    expect(restarted.session.history).toEqual([]);
    expect(restarted.session.messages).toHaveLength(1);
    expect(restarted.session.messages[0]?.id).toMatch(/^bot-welcome-/);
    expect(restarted.session.messages[0]?.actions?.map((a) => a.label)).toEqual([
      "Add Influencer",
      "Add Reel",
    ]);
  });

  it("starts Add Influencer directly from @username in idle chat, detects duplicates, handles Business Discovery fallback, and ignores arbitrary text", async () => {
    const db = makeMockDb({
      influencers: [{ id: INF_ID, name: "Wilson", handle: "wils_pat", followers: 12000, city: null, engagement_rate: null }],
    });

    // Arbitrary text or invalid username in idle is silently ignored (no bot response generated)
    const plainText = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "hello thunder",
    });
    expect(plainText.session.currentState).toBe("idle");
    expect(plainText.newMessages.filter((m) => m.sender === "bot")).toHaveLength(0);
    expect(mocks.findByHandle).not.toHaveBeenCalled();

    const invalidHandle = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "@bad handle!",
    });
    expect(invalidHandle.session.currentState).toBe("idle");
    expect(invalidHandle.newMessages.filter((m) => m.sender === "bot")).toHaveLength(0);
    expect(mocks.findByHandle).not.toHaveBeenCalled();

    // Unsupported website & invalid Instagram URL messages
    const otherSite = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://youtube.com/@wils_pat",
    });
    expect(otherSite.newMessages.at(-1)?.text).toBe("Only Instagram profile and reel links are supported.");

    const badIg = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://instagram.com/explore/",
    });
    expect(badIg.newMessages.at(-1)?.text).toBe("Please check the Instagram link and try again.");

    // Unknown slash commands (/nandha, /abc) are silently ignored without interrupting active workflows
    const unknownIdle = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "/nandha",
    });
    expect(unknownIdle.session.currentState).toBe("idle");
    expect(unknownIdle.newMessages.filter((m) => m.sender === "bot")).toHaveLength(0);

    const activeSession = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "/add_influencer",
    });
    expect(activeSession.session.activeWorkflow).toBe("add_influencer");
    const stateBeforeUnknown = activeSession.session.currentState;

    const unknownDuringWorkflow = await handleMobileBotTurn(
      db,
      WS_ID,
      USER_ID,
      CONTEXT,
      activeSession.session,
      { kind: "text", text: "/abc" },
    );
    expect(unknownDuringWorkflow.session.activeWorkflow).toBe("add_influencer");
    expect(unknownDuringWorkflow.session.currentState).toBe(stateBeforeUnknown);
    expect(unknownDuringWorkflow.newMessages.filter((m) => m.sender === "bot")).toHaveLength(0);

    const cancelled = await handleMobileBotTurn(
      db,
      WS_ID,
      USER_ID,
      CONTEXT,
      unknownDuringWorkflow.session,
      { kind: "text", text: "/cancel" },
    );
    expect(cancelled.session.currentState).toBe("idle");
    expect(cancelled.newMessages.at(-1)?.text).toBe("Operation cancelled.");

    // Duplicate influencer detected directly from @wils_pat in idle
    mocks.findByHandle.mockResolvedValueOnce({ id: INF_ID, name: "Wilson", handle: "wils_pat" });
    const dupDirect = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "@wils_pat",
    });
    expect(mocks.findByHandle).toHaveBeenCalledWith(db, WS_ID, "wils_pat");
    expect(dupDirect.session.currentState).toBe("idle");
    expect(dupDirect.newMessages.at(-1)?.text).toBe("This influencer is already in your database.");
    expect(dupDirect.newMessages.at(-1)?.influencerCards?.[0].handle).toBe("wils_pat");

    // Failed DB operation surfaces friendly message without raw errors
    mocks.findByHandle.mockRejectedValueOnce(new Error("ECONNREFUSED 127.0.0.1:5432"));
    const dbErrTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "@wils_pat",
    });
    expect(dbErrTurn.newMessages.at(-1)?.kind).toBe("error");
    expect(dbErrTurn.newMessages.at(-1)?.text).toBe("Couldn't save your changes. Please try again.");

    // New influencer via @wils_pat with Business Discovery unsupported -> manual form fallback
    mocks.findByHandle.mockResolvedValue(null);
    mocks.instagramEnabled.mockReturnValue(true);
    mocks.lookupProfile.mockRejectedValueOnce(new Error("Unsupported personal account"));

    const directNew = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "@wils_pat",
    });
    expect(mocks.lookupProfile).toHaveBeenCalledWith("wils_pat");
    expect(directNew.session.currentState).toBe("add_influencer_form");
    expect(directNew.session.pendingData.profileUrl).toBe("https://www.instagram.com/wils_pat/");
    expect(directNew.newMessages.at(-1)?.form?.fields.find((f) => f.name === "name")?.defaultValue).toBe("wils_pat");
    expect(directNew.newMessages.at(-1)?.text).toContain("We couldn't retrieve this profile's details. You can continue manually.");
  });

  it("reports synced reel metrics, distinguishes pending vs unavailable sync, and supports retrying metrics sync", async () => {
    const POST_ID = "99999999-9999-4999-8999-999999999999";
    const db = makeMockDb({
      latestMetrics: {
        views: 10000,
        likes: 450,
        comments: 50,
        shares: null,
        saves: null,
        reposts: 0,
        reach: null,
      },
    });
    const confirmSession: BotPersistedSession = {
      activeWorkflow: "add_reel",
      currentState: "add_reel_confirm",
      pendingData: {
        reelUrl: "https://www.instagram.com/reel/SyncTest123/",
        campaignId: CAMP_ID,
        campaignName: "Diwali Launch",
        influencerId: INF_ID,
        influencerName: "Aarav Mehta",
        influencerHandle: "aarav.eats",
      },
      history: [],
      messages: [],
      lastActivityAt: "2026-12-29T06:00:00.000Z",
    };

    // 1. Synced: reports retrieved metrics without converting missing shares/saves/reach to 0
    mocks.addPost.mockResolvedValueOnce({ postId: POST_ID, sync: { status: "synced" } });
    const syncedTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, confirmSession, {
      kind: "action",
      value: "confirm_save_reel",
      expectedState: "add_reel_confirm",
    });
    const syncedText = syncedTurn.newMessages.at(-1)?.text ?? "";
    expect(syncedText).toContain("Views: 10,000");
    expect(syncedText).toContain("Likes: 450");
    expect(syncedText).toContain("Comments: 50");
    expect(syncedText).toContain("Reposts: 0");
    expect(syncedText).not.toContain("Shares:");
    expect(syncedText).toContain("ER: 5%");

    // 2. Pending sync: retains saved reel and offers Retry Metrics Sync
    mocks.addPost.mockResolvedValueOnce({
      postId: POST_ID,
      sync: { status: "pending", reason: "Instagram rate limit reached." },
    });
    const pendingTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, confirmSession, {
      kind: "action",
      value: "confirm_save_reel",
      expectedState: "add_reel_confirm",
    });
    const pendingMsg = pendingTurn.newMessages.at(-1);
    expect(pendingMsg?.kind).toBe("success");
    expect(pendingMsg?.text).toContain("Sync pending: Instagram rate limit reached.");
    expect(pendingMsg?.actions?.some((a) => a.value === `retry_reel_sync:${POST_ID}`)).toBe(true);

    // 3. Retry Metrics Sync succeeds
    mocks.instagramEnabled.mockReturnValue(true);
    const retryTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, pendingTurn.session, {
      kind: "action",
      value: `retry_reel_sync:${POST_ID}`,
      label: "Retry Metrics Sync",
    } as never);
    expect(mocks.refreshSelectedReelsFromInstagram).toHaveBeenCalledWith(db, WS_ID, USER_ID, [POST_ID]);
    expect(retryTurn.newMessages.at(-1)?.kind).toBe("success");
    expect(retryTurn.newMessages.at(-1)?.text).toContain("Updated reel metrics: Views: 10,000");

    // 4. Unavailable sync: distinguishes unavailable from pending
    mocks.addPost.mockResolvedValueOnce({
      postId: POST_ID,
      sync: { status: "unavailable", reason: "@private_user is not a public Business/Creator account" },
    });
    const unavailTurn = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, confirmSession, {
      kind: "action",
      value: "confirm_save_reel",
      expectedState: "add_reel_confirm",
    });
    expect(unavailTurn.newMessages.at(-1)?.text).toContain("Metrics unavailable:");
  });

  it("safely resets legacy workspace_select sessions without crashing", async () => {
    const db = makeMockDb();
    const legacyWsSession = {
      ...makeEmptySession(),
      activeWorkflow: "workspace_select" as never,
      currentState: "workspace_select" as never,
    };
    const recovered = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, legacyWsSession, {
      kind: "selection",
      value: WS_ID,
      text: "Thunder Agency",
    });
    expect(recovered.session.currentState).toBe("idle");
    expect(recovered.session.messages.at(-1)?.id).toMatch(/^bot-welcome-/);
  });

  it("defers new influencer creation in Add Reel until final confirmation and prevents writes on Cancel", async () => {
    const db = makeMockDb();
    mocks.listOpenCampaigns.mockResolvedValue([{ id: CAMP_ID, name: "Diwali Launch", brand: "Tata" }]);
    mocks.getCampaign.mockResolvedValue({ id: CAMP_ID, name: "Diwali Launch" });
    mocks.findByHandle.mockResolvedValue(null);

    const s1 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, makeEmptySession(), {
      kind: "text",
      text: "https://www.instagram.com/reel/DeferredInf1/",
    });
    const s3 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s1.session, {
      kind: "selection",
      value: CAMP_ID,
      expectedState: "add_reel_select_campaign",
    });
    const s4 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s3.session, {
      kind: "action",
      value: "new_influencer_for_reel",
      expectedState: "add_reel_select_influencer",
    });
    expect(s4.session.currentState).toBe("add_reel_new_influencer_form");

    const s5 = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s4.session, {
      kind: "form",
      formValues: { handle: "@deferred.creator", name: "Deferred Creator" },
      expectedState: "add_reel_new_influencer_form",
    });
    expect(s5.session.currentState).toBe("add_reel_confirm");
    expect(mocks.createInfluencer).not.toHaveBeenCalled();

    const cancelled = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s5.session, {
      kind: "action",
      text: "/cancel",
    });
    expect(cancelled.session.currentState).toBe("idle");
    expect(mocks.createInfluencer).not.toHaveBeenCalled();
    expect(mocks.addPost).not.toHaveBeenCalled();

    const confirmed = await handleMobileBotTurn(db, WS_ID, USER_ID, CONTEXT, s5.session, {
      kind: "action",
      value: "confirm_save_reel",
      expectedState: "add_reel_confirm",
    });
    expect(confirmed.session.currentState).toBe("idle");
    expect(mocks.createInfluencer).toHaveBeenCalledTimes(1);
    expect(mocks.createInfluencer).toHaveBeenCalledWith(
      db,
      WS_ID,
      USER_ID,
      expect.objectContaining({ name: "Deferred Creator", handle: "deferred.creator" }),
    );
    expect(mocks.addPost).toHaveBeenCalledTimes(1);
  });
});
