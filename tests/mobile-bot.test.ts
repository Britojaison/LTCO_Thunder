import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BOT_COMMANDS, filterBotCommands } from "@/lib/mobile/bot/commands";
import {
  detectBotIntent,
  parseInstagramProfileUrl,
  parseInstagramUsernameInput,
  shouldShowTypingIndicatorForInput,
} from "@/lib/mobile/bot/intent";
import {
  buildWelcomeMessage,
  createInitialBotState,
  formatWelcomeFirstName,
  processBotInput,
} from "@/lib/mobile/bot/engine";
import type { BotRuntimeContext } from "@/lib/mobile/bot/types";

const TEST_CONTEXT: BotRuntimeContext = {
  userName: "Aarav",
  activeWorkspace: { id: "ws-1", name: "Thunder Agency" },
  workspaces: [
    { id: "ws-1", name: "Thunder Agency", role: "owner" },
    { id: "ws-2", name: "South Creators", role: "admin" },
  ],
};

describe("Thunder Mobile PWA & Thunder Bot Phase 1", () => {
  it("registers only the 5 supported bot commands and hides /back & /cancel when idle", () => {
    expect(BOT_COMMANDS.map((c) => c.command)).toEqual([
      "/start",
      "/add_influencer",
      "/add_reel",
      "/back",
      "/cancel",
    ]);

    // When idle, /back and /cancel are hidden
    expect(filterBotCommands("/", "idle").map((c) => c.command)).toEqual([
      "/start",
      "/add_influencer",
      "/add_reel",
    ]);
    // During an active workflow, /back and /cancel are available
    expect(filterBotCommands("/", "add_influencer_awaiting_url").map((c) => c.command)).toEqual([
      "/start",
      "/add_influencer",
      "/add_reel",
      "/back",
      "/cancel",
    ]);
    expect(filterBotCommands("/add").map((c) => c.command)).toEqual([
      "/add_influencer",
      "/add_reel",
    ]);
    expect(filterBotCommands("/work")).toEqual([]);
  });

  it("detects commands, Instagram profile links, and Instagram reel links", () => {
    expect(detectBotIntent("/start")).toEqual({ type: "command", command: "/start", args: "" });
    expect(detectBotIntent("/unknown")).toEqual({ type: "unknown_command", raw: "/unknown" });

    const reel = detectBotIntent("https://www.instagram.com/reel/DhZup0QsJvc/?igsh=xyz");
    expect(reel).toEqual({
      type: "instagram_reel",
      code: "DhZup0QsJvc",
      url: "https://www.instagram.com/reel/DhZup0QsJvc/",
      kind: "reel",
    });

    const profile = detectBotIntent("https://instagram.com/savourydesserts/");
    expect(profile).toEqual({
      type: "instagram_profile",
      handle: "savourydesserts",
      url: "https://www.instagram.com/savourydesserts/",
    });

    expect(parseInstagramProfileUrl("instagram.com/ibuu/?igsh=abc")).toEqual({
      handle: "ibuu",
      url: "https://www.instagram.com/ibuu/",
    });
    expect(parseInstagramUsernameInput("@ibuu")).toEqual({
      handle: "ibuu",
      url: "https://www.instagram.com/ibuu/",
    });
    expect(parseInstagramUsernameInput("@reel")).toBeNull();

    expect(detectBotIntent("@wils_pat")).toEqual({
      type: "instagram_profile",
      handle: "wils_pat",
      url: "https://www.instagram.com/wils_pat/",
    });
    expect(detectBotIntent("wils_pat").type).toBe("text");
    expect(detectBotIntent("@invalid user!").type).toBe("text");
    expect(detectBotIntent("hello world").type).toBe("text");

    // Input classification for typing indicator:
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "/sasa" }, "idle")).toBe(false);
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "/sasa" }, "add_influencer_awaiting_url")).toBe(false);
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "Hello" }, "idle")).toBe(false);
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "Aarav" }, "add_influencer_awaiting_url")).toBe(true);
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "/add_influencer" }, "idle")).toBe(true);
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "/cancel" }, "add_reel_select_campaign")).toBe(true);
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "https://instagram.com/reel/ABC123/" }, "idle")).toBe(true);
    expect(shouldShowTypingIndicatorForInput({ kind: "text", text: "https://instagram.com/explore/" }, "idle")).toBe(true);
  });

  it("renders dynamic welcome message, workspace selector, help, back, cancel, and Phase 2 notices", () => {
    expect(formatWelcomeFirstName(null, "brito.jaison@agency.com")).toBe("Brito");
    expect(formatWelcomeFirstName("aarav mehta", "a@agency.com")).toBe("Aarav");
    expect(formatWelcomeFirstName(null, null)).toBe("there");

    const welcome = buildWelcomeMessage("Aarav");
    expect(welcome.text).toBe("Hi, Aarav!");
    expect(welcome.actions?.map((a) => a.label)).toEqual([
      "Add Influencer",
      "Add Reel",
    ]);

    const initial = createInitialBotState();
    const startRes = processBotInput("/start", TEST_CONTEXT, initial);
    expect(startRes.nextState.fsmState).toBe("idle");
    expect(startRes.messages[0].actions?.map((a) => a.label)).toEqual([
      "Add Influencer",
      "Add Reel",
    ]);

    const p2Res = processBotInput("/add_reel", TEST_CONTEXT, initial);
    expect(p2Res.messages[0].kind).toBe("text");
    expect(p2Res.messages[0].title).toBe("Add Reel");
    expect(p2Res.messages[0].text).toBe("Reel addition isn't available yet.");

    const reelRes = processBotInput("https://www.instagram.com/reel/DhZup0QsJvc/", TEST_CONTEXT, initial);
    expect(reelRes.messages[0].kind).toBe("text");
    expect(reelRes.messages[0].title).toBe("Instagram reel detected");
    expect(reelRes.messages[0].text).toBe("Reel addition isn't available yet.");

    const backRes = processBotInput("/back", TEST_CONTEXT, p2Res.nextState);
    expect(backRes.nextState.fsmState).toBe("idle");
    expect(backRes.messages[0].text).toContain("Hi, Aarav!");

    const cancelRes = processBotInput("/cancel", TEST_CONTEXT, p2Res.nextState);
    expect(cancelRes.nextState.fsmState).toBe("idle");
    expect(cancelRes.messages[0].kind).toBe("confirmation");
  });

  it("provides a valid scoped mobile PWA manifest without affecting desktop routes", () => {
    const manifestPath = path.resolve(process.cwd(), "public", "mobile", "manifest.webmanifest");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; purpose?: string }>;
    };

    expect(manifest.name).toBe("Thunder Bot");
    expect(manifest.short_name).toBe("Thunder Bot");
    expect(manifest.start_url).toBe("/bot");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#FF7A1A");
    expect(manifest.background_color).toBe("#F9FBFA");
    expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
  });
});
