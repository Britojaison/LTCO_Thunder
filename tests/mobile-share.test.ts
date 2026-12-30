import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractSharedInstagramInput, processMobileSharePayload } from "@/lib/mobile/bot/share";
import type { BotPersistedSession, BotRuntimeContext } from "@/lib/mobile/bot/types";

const mocks = vi.hoisted(() => ({
  findByHandle: vi.fn(),
  lookupProfile: vi.fn(),
  createInfluencer: vi.fn(),
  findWorkspaceReelByShortcode: vi.fn(),
  listOpenCampaigns: vi.fn(),
  addPost: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/influencers", () => ({
  findByHandle: mocks.findByHandle,
  createInfluencer: mocks.createInfluencer,
  normalizeHandle: (h: string) => h.trim().replace(/^@/, "").toLowerCase(),
}));
vi.mock("@/lib/services/instagram", () => ({
  instagramEnabled: () => true,
  lookupProfile: mocks.lookupProfile,
  refreshSelectedReelsFromInstagram: vi.fn(),
}));
vi.mock("@/lib/services/posts", () => ({
  findWorkspaceReelByShortcode: mocks.findWorkspaceReelByShortcode,
  addPost: mocks.addPost,
}));
vi.mock("@/lib/services/campaigns", () => ({
  listOpenCampaigns: mocks.listOpenCampaigns,
  getCampaign: vi.fn(),
}));
vi.mock("@/lib/services/deals", () => ({
  addDealToStage: vi.fn(),
  listStages: vi.fn(),
}));

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CAMP_ID = "33333333-3333-4333-8333-333333333333";

const CONTEXT: BotRuntimeContext = {
  userName: "Aarav",
  activeWorkspace: { id: WS_ID, name: "Thunder Agency" },
  workspaces: [{ id: WS_ID, name: "Thunder Agency", role: "owner" }],
};

function makeEmptySession(): BotPersistedSession {
  return {
    activeWorkflow: null,
    currentState: "idle",
    pendingData: {},
    history: [],
    messages: [],
    lastActivityAt: "2026-12-30T06:00:00.000Z",
  };
}

describe("Android Web Share Target — Direct Instagram Sharing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findByHandle.mockResolvedValue(null);
    mocks.lookupProfile.mockResolvedValue({
      handle: "wils_pat",
      name: "Wilson Patrick",
      followers: 45000,
    });
    mocks.findWorkspaceReelByShortcode.mockResolvedValue([]);
    mocks.listOpenCampaigns.mockResolvedValue([
      { id: CAMP_ID, name: "Winter Launch", brand: "Nike" },
    ]);
  });

  it("configures share_target in public/mobile/manifest.webmanifest while preserving /bot start_url", () => {
    const manifestPath = path.join(process.cwd(), "public", "mobile", "manifest.webmanifest");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      id: string;
      name: string;
      start_url: string;
      display: string;
      share_target?: {
        action: string;
        method: string;
        params: { title?: string; text?: string; url?: string };
      };
    };

    expect(manifest.id).toBe("/mobile/bot");
    expect(manifest.name).toBe("Thunder Bot");
    expect(manifest.start_url).toBe("/mobile/bot");
    expect(manifest.display).toBe("standalone");
    expect(manifest.share_target).toEqual({
      action: "/mobile/share",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: {
        title: "title",
        text: "text",
        url: "url",
      },
    });
  });

  it("extracts and normalizes Instagram profile and reel links from shared URL or surrounding text", () => {
    expect(
      extractSharedInstagramInput({
        text: "Check out this reel! https://www.instagram.com/reel/ABC123/?igsh=xyz&utm_source=ig_web_copy_link",
        title: "Instagram",
      }),
    ).toEqual({
      kind: "instagram_reel",
      normalizedUrl: "https://www.instagram.com/reel/ABC123/",
      rawCandidate: "https://www.instagram.com/reel/ABC123/?igsh=xyz&utm_source=ig_web_copy_link",
    });

    expect(
      extractSharedInstagramInput({
        url: "https://instagram.com/wils_pat/?igsh=abc",
      }),
    ).toEqual({
      kind: "instagram_profile",
      normalizedUrl: "https://www.instagram.com/wils_pat/",
      rawCandidate: "https://instagram.com/wils_pat/?igsh=abc",
    });

    expect(
      extractSharedInstagramInput({
        url: "https://youtube.com/watch?v=123",
      }).kind,
    ).toBe("unsupported");

    expect(extractSharedInstagramInput({}).kind).toBe("empty");
  });

  it("starts Add Influencer on shared profile link and Add Reel on shared reel link without auto-saving", async () => {
    const profileRes = await processMobileSharePayload(
      {} as never,
      WS_ID,
      USER_ID,
      CONTEXT,
      makeEmptySession(),
      { url: "https://www.instagram.com/wils_pat/?igsh=xyz" },
    );
    expect(profileRes.handled).toBe(true);
    expect(profileRes.session.activeWorkflow).toBe("add_influencer");
    expect(profileRes.session.currentState).toBe("add_influencer_confirm");
    expect(mocks.createInfluencer).not.toHaveBeenCalled();

    const reelRes = await processMobileSharePayload(
      {} as never,
      WS_ID,
      USER_ID,
      CONTEXT,
      makeEmptySession(),
      { text: "Watch https://www.instagram.com/reel/XYZ789/?igsh=123" },
    );
    expect(reelRes.handled).toBe(true);
    expect(reelRes.session.activeWorkflow).toBe("add_reel");
    expect(reelRes.session.currentState).toBe("add_reel_select_campaign");
    expect(mocks.addPost).not.toHaveBeenCalled();
  });

  it("asks before interrupting an active workflow and rejects unsupported shared links cleanly", async () => {
    const activeSession: BotPersistedSession = {
      ...makeEmptySession(),
      activeWorkflow: "add_influencer",
      currentState: "add_influencer_awaiting_url",
    };

    const interrupted = await processMobileSharePayload(
      {} as never,
      WS_ID,
      USER_ID,
      CONTEXT,
      activeSession,
      { url: "https://www.instagram.com/reel/XYZ789/" },
    );
    expect(interrupted.handled).toBe(true);
    expect(interrupted.session.currentState).toBe("confirm_interrupt");

    const unsupported = await processMobileSharePayload(
      {} as never,
      WS_ID,
      USER_ID,
      CONTEXT,
      makeEmptySession(),
      { url: "https://youtube.com/@creator" },
    );
    expect(unsupported.handled).toBe(true);
    expect(unsupported.session.messages.at(-1)?.kind).toBe("error");
    expect(unsupported.session.messages.at(-1)?.text).toBe(
      "Only Instagram profile and reel links are supported.",
    );
  });
});
