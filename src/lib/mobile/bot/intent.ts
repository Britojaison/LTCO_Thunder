import { instagramPostLink } from "@/lib/reel-links";
import { BOT_COMMAND_MAP } from "./commands";
import type { BotCommandName, BotWorkflowState } from "./types";

export type BotIntent =
  | { type: "command"; command: BotCommandName; args: string }
  | { type: "unknown_command"; raw: string }
  | { type: "instagram_reel"; code: string; url: string; kind: "reel" | "post" }
  | { type: "instagram_profile"; handle: string; url: string }
  | { type: "unsupported_url"; raw: string; reason: string }
  | { type: "text"; text: string };

const RESERVED_IG_SEGMENTS = new Set([
  "p",
  "reel",
  "reels",
  "tv",
  "stories",
  "explore",
  "accounts",
  "direct",
  "about",
  "legal",
  "developer",
  "share",
  "audio",
]);

export function parseInstagramProfileUrl(raw: string): { handle: string; url: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const candidate = /^(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^(?:www|m)\./, "");
    if (host !== "instagram.com" && host !== "instagr.am") return null;
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length !== 1) return null;
    const handle = segments[0].toLowerCase();
    if (RESERVED_IG_SEGMENTS.has(handle) || !/^[a-z0-9._]{1,30}$/.test(handle)) return null;
    return { handle, url: `https://www.instagram.com/${handle}/` };
  } catch {
    return null;
  }
}

export function parseInstagramUsernameInput(raw: string): { handle: string; url: string } | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("@")) return null;
  const handle = trimmed.slice(1).toLowerCase();
  if (RESERVED_IG_SEGMENTS.has(handle) || !/^[a-z0-9._]{1,30}$/.test(handle)) return null;
  return { handle, url: `https://www.instagram.com/${handle}/` };
}

export function detectBotIntent(rawInput: string): BotIntent {
  const trimmed = rawInput.trim();
  if (!trimmed) return { type: "text", text: "" };

  if (trimmed.startsWith("/")) {
    const [cmdRaw, ...rest] = trimmed.split(/\s+/);
    const cmd = cmdRaw.toLowerCase() as BotCommandName;
    if (BOT_COMMAND_MAP.has(cmd)) {
      return { type: "command", command: cmd, args: rest.join(" ") };
    }
    return { type: "unknown_command", raw: cmdRaw };
  }

  const reelCandidate = /^(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\//i.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;
  const reel = instagramPostLink(reelCandidate);
  if (reel) {
    return {
      type: "instagram_reel",
      code: reel.code,
      url: reel.permalink,
      kind: reel.permalink.includes("/reel/") ? "reel" : "post",
    };
  }

  const profile = parseInstagramProfileUrl(trimmed);
  if (profile) {
    return { type: "instagram_profile", handle: profile.handle, url: profile.url };
  }

  const username = parseInstagramUsernameInput(trimmed);
  if (username) {
    return { type: "instagram_profile", handle: username.handle, url: username.url };
  }

  if (/^https?:\/\//i.test(trimmed) || /instagram\.com/i.test(trimmed)) {
    try {
      const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (host !== "instagram.com" && host !== "instagr.am") {
        return {
          type: "unsupported_url",
          raw: trimmed,
          reason: "Only Instagram profile and reel links are supported.",
        };
      }
      return {
        type: "unsupported_url",
        raw: trimmed,
        reason: "Please check the Instagram link and try again.",
      };
    } catch {
      return {
        type: "unsupported_url",
        raw: trimmed,
        reason: "Please check the Instagram link and try again.",
      };
    }
  }

  return { type: "text", text: trimmed };
}

/**
 * Classifies whether a user turn should display the left-aligned typing indicator
 * while waiting for the server response. Unknown slash commands (e.g. `/sasa`) and
 * unrelated plain text when idle are silently ignored and never show a typing indicator.
 */
export function shouldShowTypingIndicatorForInput(
  payload: { kind: "text" | "action" | "selection" | "form"; text?: string },
  currentState: BotWorkflowState,
): boolean {
  if (payload.kind !== "text") {
    const cmdText = (payload.text ?? "").trim();
    if (cmdText.startsWith("/") && detectBotIntent(cmdText).type === "unknown_command") {
      return false;
    }
    return true;
  }

  const trimmed = (payload.text ?? "").trim();
  if (!trimmed) return false;

  const intent = detectBotIntent(trimmed);
  if (intent.type === "unknown_command") {
    return false;
  }
  if (intent.type === "text" && currentState === "idle") {
    return false;
  }
  return true;
}
