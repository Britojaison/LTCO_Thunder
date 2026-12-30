import type { Db } from "@/lib/supabase/server";
import { detectBotIntent } from "./intent";
import { handleMobileBotTurn } from "./server-engine";
import type { BotPersistedSession, BotRuntimeContext } from "./types";

export type SharedContentInput = {
  url?: string | null;
  text?: string | null;
  title?: string | null;
};

export type ExtractedShareLink =
  | {
      kind: "instagram_profile" | "instagram_reel";
      normalizedUrl: string;
      rawCandidate: string;
    }
  | {
      kind: "unsupported";
      rawCandidate: string;
      errorMessage: string;
    }
  | {
      kind: "empty";
    };

const URL_IN_TEXT_RE = /(?:https?:\/\/[^\s<>"']+|(?:www\.)?instagram\.com\/[^\s<>"']+)/gi;

function stripTrailingPunctuation(raw: string): string {
  return raw.replace(/[.,!?;:)\]]+$/, "").trim();
}

/**
 * Extracts and normalizes an Instagram profile or Reel URL from Android Web Share Target
 * parameters (`url`, `text`, `title`). Reuses `detectBotIntent` without AI.
 */
export function extractSharedInstagramInput(input: SharedContentInput): ExtractedShareLink {
  const candidates = [input.url, input.text, input.title]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);

  if (candidates.length === 0) {
    return { kind: "empty" };
  }

  let firstUnsupported: { rawCandidate: string; errorMessage: string } | null = null;

  for (const field of candidates) {
    const matches = field.match(URL_IN_TEXT_RE) ?? [];
    const tokens = matches.length > 0 ? matches.map(stripTrailingPunctuation) : [field];

    for (const token of tokens) {
      if (!token) continue;
      const normalizedCandidate =
        /^instagram\.com\//i.test(token) || /^www\.instagram\.com\//i.test(token)
          ? `https://${token}`
          : token;
      const intent = detectBotIntent(normalizedCandidate);

      if (intent.type === "instagram_reel") {
        return {
          kind: "instagram_reel",
          normalizedUrl: intent.url,
          rawCandidate: token,
        };
      }
      if (intent.type === "instagram_profile") {
        return {
          kind: "instagram_profile",
          normalizedUrl: intent.url,
          rawCandidate: token,
        };
      }
      if (intent.type === "unsupported_url" && !firstUnsupported) {
        firstUnsupported = {
          rawCandidate: normalizedCandidate,
          errorMessage: intent.reason,
        };
      }
    }
  }

  if (firstUnsupported) {
    return {
      kind: "unsupported",
      rawCandidate: firstUnsupported.rawCandidate,
      errorMessage: firstUnsupported.errorMessage,
    };
  }

  return {
    kind: "unsupported",
    rawCandidate: candidates[0],
    errorMessage: "Only Instagram profile and reel links are supported.",
  };
}

/**
 * Processes an incoming Android Web Share Target payload once through the existing
 * Thunder Bot server conversation engine, preserving active workflows and permissions.
 */
export async function processMobileSharePayload(
  db: Db,
  workspaceId: string,
  userId: string,
  context: BotRuntimeContext,
  session: BotPersistedSession,
  input: SharedContentInput,
): Promise<{ session: BotPersistedSession; handled: boolean }> {
  const extracted = extractSharedInstagramInput(input);
  if (extracted.kind === "empty") {
    return { session, handled: false };
  }

  if (extracted.kind === "unsupported") {
    const fallbackUrl = /^https?:\/\//i.test(extracted.rawCandidate)
      ? extracted.rawCandidate
      : "https://unsupported.invalid";
    const result = await handleMobileBotTurn(db, workspaceId, userId, context, session, {
      kind: "text",
      text: fallbackUrl,
    });
    return { session: result.session, handled: true };
  }

  if (session.currentState !== "idle") {
    const interruptCmd =
      extracted.kind === "instagram_reel" ? "/add_reel" : "/add_influencer";
    const result = await handleMobileBotTurn(db, workspaceId, userId, context, session, {
      kind: "action",
      text: interruptCmd,
    });
    return { session: result.session, handled: true };
  }

  const result = await handleMobileBotTurn(db, workspaceId, userId, context, session, {
    kind: "text",
    text: extracted.normalizedUrl,
  });
  return { session: result.session, handled: true };
}
