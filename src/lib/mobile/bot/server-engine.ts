import "server-only";
import { z } from "zod";
import { canonicalMediaUrl, instagramPostLink } from "@/lib/reel-links";
import type { Db } from "@/lib/supabase/server";
import { listBrands } from "@/lib/services/brands";
import {
  campaignInput,
  createCampaign,
  getCampaign,
  listOpenCampaigns,
} from "@/lib/services/campaigns";
import { addDealToStage, listStages } from "@/lib/services/deals";
import { ServiceError } from "@/lib/services/errors";
import {
  createInfluencer,
  findByHandle,
  normalizeHandle,
} from "@/lib/services/influencers";
import { instagramEnabled, lookupProfile, refreshSelectedReelsFromInstagram } from "@/lib/services/instagram";
import { derive, type Metrics } from "@/lib/services/metrics";
import { addPost, findWorkspaceReelByShortcode, type ExistingReelMatch } from "@/lib/services/posts";
import { BOT_COMMANDS } from "./commands";
import { buildWelcomeMessage, formatWelcomeFirstName, WELCOME_QUICK_ACTIONS } from "./engine";
import { detectBotIntent, parseInstagramProfileUrl, parseInstagramUsernameInput } from "./intent";
import type {
  BotAction,
  BotCampaignCard,
  BotHistoryEntry,
  BotInfluencerCard,
  BotMessage,
  BotPersistedSession,
  BotRuntimeContext,
  BotWorkflowName,
  BotWorkflowState,
} from "./types";

export interface BotTurnRequest {
  kind: "text" | "action" | "selection" | "form";
  text?: string;
  value?: string;
  formValues?: Record<string, string>;
  expectedState?: BotWorkflowState;
}

function makeBotMsg(
  partial: Omit<BotMessage, "id" | "sender" | "timestamp">,
  nowIso: string,
  suffix = "",
): BotMessage {
  return {
    id: `bot-${nowIso}-${suffix || Math.random().toString(36).slice(2, 7)}`,
    sender: "bot",
    timestamp: nowIso,
    ...partial,
  };
}

function makeUserMsg(text: string, nowIso: string): BotMessage {
  return {
    id: `user-${nowIso}-${Math.random().toString(36).slice(2, 7)}`,
    sender: "user",
    kind: "text",
    text,
    timestamp: nowIso,
  };
}

function pushStep(
  session: BotPersistedSession,
  nextWorkflow: BotWorkflowName | null,
  nextState: BotWorkflowState,
  nextPending: Record<string, unknown>,
  newMessages: BotMessage[],
): BotPersistedSession {
  const stamped = newMessages.map((m) => (m.sender === "bot" ? { ...m, stepState: nextState } : m));
  const entry: BotHistoryEntry = {
    activeWorkflow: session.activeWorkflow,
    fsmState: session.currentState,
    pendingData: session.pendingData,
  };
  return {
    activeWorkflow: nextWorkflow,
    currentState: nextState,
    pendingData: nextPending,
    history: [...session.history.slice(-10), entry],
    messages: [...session.messages, ...stamped].slice(-40),
    lastActivityAt: new Date().toISOString(),
  };
}

function resetToIdle(
  session: BotPersistedSession,
  newMessages: BotMessage[],
): BotPersistedSession {
  return {
    activeWorkflow: null,
    currentState: "idle",
    pendingData: {},
    history: [],
    messages: [...session.messages, ...newMessages].slice(-40),
    lastActivityAt: new Date().toISOString(),
  };
}

function toInfluencerCard(row: {
  id: string;
  name: string;
  handle: string;
  followers?: number | null;
  city?: string | null;
  engagement_rate?: number | null;
}): BotInfluencerCard {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    followers: row.followers ?? null,
    city: row.city ?? null,
    engagementRate: row.engagement_rate ?? null,
  };
}

function buildAddInfluencerFormMessage(
  pending: Record<string, unknown>,
  noteText: string,
  nowIso: string,
): BotMessage {
  const handle = String(pending.handle ?? "");
  const nameDefault = String(pending.name ?? pending.igName ?? handle);
  const cityDefault = typeof pending.city === "string" ? pending.city : "";
  const followers = typeof pending.followers === "number" ? pending.followers : null;

  return makeBotMsg(
    {
      kind: "form",
      title: `Add @${handle}`,
      text: noteText,
      form: {
        id: "add-influencer-form",
        title: "Influencer details",
        submitLabel: "Review Details",
        fields: [
          {
            name: "name",
            label: "Influencer Name",
            placeholder: "e.g. Aarav Mehta",
            type: "text",
            required: true,
            defaultValue: nameDefault,
          },
          {
            name: "city",
            label: "City",
            placeholder: "Optional (e.g. Bengaluru)",
            type: "text",
            required: false,
            defaultValue: cityDefault,
          },
          {
            name: "followers",
            label: "Followers",
            placeholder: "Optional",
            type: "number",
            required: false,
            defaultValue: followers !== null ? String(followers) : "",
          },
        ],
      },
      actions: [
        { id: "inf-form-back", label: "Back", command: "/back", variant: "secondary" },
        { id: "inf-form-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
      ],
    },
    nowIso,
    "inf-form",
  );
}

function buildAddInfluencerConfirmMessage(
  pending: Record<string, unknown>,
  nowIso: string,
): BotMessage {
  const name = String(pending.name ?? "");
  const handle = String(pending.handle ?? "");
  const profileUrl = String(pending.profileUrl ?? `https://www.instagram.com/${handle}/`);
  const city = typeof pending.city === "string" && pending.city ? pending.city : null;
  const followers = typeof pending.followers === "number" ? pending.followers : null;
  const engagementRate = typeof pending.engagementRate === "number" ? pending.engagementRate : null;
  const avgReelViews = typeof pending.avgReelViews === "number" ? pending.avgReelViews : null;

  const lines = [
    `Name: ${name}`,
    `Instagram: @${handle}`,
    `Profile: ${profileUrl}`,
    ...(city ? [`City: ${city}`] : []),
    ...(followers !== null ? [`Followers: ${followers.toLocaleString("en-IN")}`] : []),
    ...(engagementRate !== null ? [`Engagement Rate: ${engagementRate}%`] : []),
    ...(avgReelViews !== null ? [`Avg Reel Views: ${avgReelViews.toLocaleString("en-IN")}`] : []),
  ];

  return makeBotMsg(
    {
      kind: "confirmation",
      title: "Confirm New Influencer",
      text: lines.join("\n"),
      actions: [
        { id: "inf-confirm-save", label: "Confirm & Save", value: "confirm_save_influencer", variant: "primary" },
        { id: "inf-confirm-edit", label: "Edit Details", value: "edit_influencer_details", variant: "secondary" },
        { id: "inf-confirm-back", label: "Back", command: "/back", variant: "secondary" },
        { id: "inf-confirm-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
      ],
    },
    nowIso,
    "inf-confirm",
  );
}

async function beginAddInfluencerWithHandle(
  db: Db,
  workspaceId: string,
  handle: string,
  profileUrl: string,
  session: BotPersistedSession,
  nowIso: string,
): Promise<{ session: BotPersistedSession; newMessages: BotMessage[] }> {
  const existing = await findByHandle(db, workspaceId, handle);
  if (existing) {
    const { data: full } = await db
      .from("influencers_thunder")
      .select("id, name, handle, followers, city, engagement_rate")
      .eq("workspace_id", workspaceId)
      .eq("id", existing.id)
      .maybeSingle();

    const card = toInfluencerCard(full ?? existing);
    const botMsg = makeBotMsg(
      {
        kind: "confirmation",
        title: "Influencer already in workspace",
        text: "This influencer is already in your database.",
        influencerCards: [card],
        actions: [
          { id: "inf-exists-another", label: "Add Another", command: "/add_influencer", variant: "secondary" },
          { id: "inf-exists-start", label: "Welcome", command: "/start", variant: "secondary" },
        ],
      },
      nowIso,
      "inf-exists",
    );
    return { session: resetToIdle(session, [botMsg]), newMessages: [botMsg] };
  }

  let igName: string | null = null;
  let followers: number | null = null;
  let engagementRate: number | null = null;
  let avgReelViews: number | null = null;
  let igNote = "";

  if (instagramEnabled()) {
    try {
      const profile = await lookupProfile(handle);
      igName = profile.name?.trim() || null;
      followers = profile.followers;
      engagementRate = profile.engagement_rate;
      avgReelViews = profile.avg_reel_views;
    } catch {
      igNote = "We couldn't retrieve this profile's details. You can continue manually.";
    }
  } else {
    igNote = "Review or complete the influencer's details below to save them to your workspace.";
  }

  const pending: Record<string, unknown> = {
    handle,
    profileUrl,
    name: igName ?? handle,
    igName,
    city: null,
    followers,
    engagementRate,
    avgReelViews,
  };

  if (igName) {
    const confirmMsg = buildAddInfluencerConfirmMessage(pending, nowIso);
    return {
      session: pushStep(session, "add_influencer", "add_influencer_confirm", pending, [confirmMsg]),
      newMessages: [confirmMsg],
    };
  }

  const noteText =
    igNote ||
    (followers !== null
      ? `Found @${handle} (${followers.toLocaleString("en-IN")} followers). Review or edit the details below:`
      : `Review or complete the details for @${handle}:`);
  const formMsg = buildAddInfluencerFormMessage(pending, noteText, nowIso);

  return {
    session: pushStep(session, "add_influencer", "add_influencer_form", pending, [formMsg]),
    newMessages: [formMsg],
  };
}

async function formatSyncedMetricsSummary(
  db: Db,
  workspaceId: string,
  postId: string,
): Promise<string | null> {
  const { data } = await db
    .from("post_latest_metrics_thunder")
    .select("views, likes, comments, shares, saves, reposts, reach")
    .eq("workspace_id", workspaceId)
    .eq("post_id", postId)
    .maybeSingle();

  if (!data) return null;
  const metrics = data as Metrics;
  const parts: string[] = [];
  const labeled: Array<[keyof Metrics, string]> = [
    ["views", "Views"],
    ["likes", "Likes"],
    ["comments", "Comments"],
    ["shares", "Shares"],
    ["saves", "Saves"],
    ["reposts", "Reposts"],
    ["reach", "Reach"],
  ];
  for (const [key, label] of labeled) {
    const v = metrics[key];
    if (v !== null && v !== undefined) {
      parts.push(`${label}: ${Number(v).toLocaleString("en-IN")}`);
    }
  }
  const derived = derive(metrics, null);
  if (derived.engagementRate !== null) {
    parts.push(`ER${derived.isPartialEr ? " (partial)" : ""}: ${derived.engagementRate}%`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function buildDuplicateReelMessage(
  matches: ExistingReelMatch[],
  reelUrl: string,
  nowIso: string,
  opts?: { targetCampaignId?: string; targetCampaignName?: string },
): BotMessage {
  const primary =
    (opts?.targetCampaignId
      ? matches.find((m) => m.campaignId === opts.targetCampaignId)
      : undefined) ?? matches[0];
  const isDuplicateCampaignAssoc = Boolean(
    opts?.targetCampaignId && matches.some((m) => m.campaignId === opts.targetCampaignId),
  );

  const campaignName =
    (isDuplicateCampaignAssoc ? opts?.targetCampaignName : undefined) ||
    primary?.campaignName ||
    opts?.targetCampaignName;

  const lines = [
    campaignName
      ? `This reel is already added to ${campaignName}.`
      : "This reel is already added to Thunder.",
  ];
  if (primary?.influencerName) {
    lines.push(
      `Influencer: ${primary.influencerName}${primary.influencerHandle ? ` (@${primary.influencerHandle})` : ""}`,
    );
  }
  lines.push(`Reel: ${reelUrl}`);

  return makeBotMsg(
    {
      kind: "warning",
      title: "Duplicate reel",
      text: lines.join("\n"),
      actions: [
        { id: "dup-reel-welcome", label: "Back to Welcome", command: "/start", variant: "secondary" },
        { id: "dup-reel-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
      ],
    },
    nowIso,
    "dup-reel",
  );
}

async function beginAddReelWithUrl(
  db: Db,
  workspaceId: string,
  reelUrl: string,
  code: string,
  session: BotPersistedSession,
  nowIso: string,
): Promise<{ session: BotPersistedSession; newMessages: BotMessage[] }> {
  const canonicalUrl = canonicalMediaUrl(reelUrl) ?? reelUrl;
  const existingMatches = await findWorkspaceReelByShortcode(db, workspaceId, canonicalUrl);
  if (existingMatches.length > 0) {
    const dupMsg = buildDuplicateReelMessage(existingMatches, canonicalUrl, nowIso);
    return {
      session: resetToIdle(session, [dupMsg]),
      newMessages: [dupMsg],
    };
  }

  const botMsg = makeBotMsg(
    {
      kind: "text",
      title: "Instagram reel detected",
      text: "Which campaign would you like to add this reel to?",
      actions: [
        { id: "reel-mode-existing", label: "Existing Campaign", value: "existing_campaign", variant: "primary" },
        { id: "reel-mode-new", label: "Create New Campaign", value: "new_campaign", variant: "secondary" },
        { id: "reel-mode-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
      ],
    },
    nowIso,
    "reel-mode",
  );

  return {
    session: pushStep(
      session,
      "add_reel",
      "add_reel_choose_campaign_mode",
      { reelUrl: canonicalUrl, reelCode: code },
      [botMsg],
    ),
    newMessages: [botMsg],
  };
}

async function promptCreateCampaignForm(
  db: Db,
  workspaceId: string,
  workflow: "create_campaign" | "add_reel",
  nextState: "create_campaign_form" | "add_reel_new_campaign_form",
  pending: Record<string, unknown>,
  session: BotPersistedSession,
  nowIso: string,
): Promise<{ session: BotPersistedSession; newMessages: BotMessage[] }> {
  const brands = await listBrands(db, workspaceId);
  if (brands.length === 0) {
    const errMsg = makeBotMsg(
      {
        kind: "warning",
        title: "No brands found",
        text: "Create a brand in Thunder first before creating a campaign.",
        actions: [{ id: "no-brand-start", label: "Welcome", command: "/start", variant: "secondary" }],
      },
      nowIso,
      "no-brands",
    );
    return { session: resetToIdle(session, [errMsg]), newMessages: [errMsg] };
  }

  const formMsg = makeBotMsg(
    {
      kind: "form",
      title: workflow === "add_reel" ? "New campaign for this reel" : "Create Campaign",
      text: "Enter the campaign details below:",
      form: {
        id: "create-campaign-form",
        title: "Campaign details",
        submitLabel: "Review Campaign",
        fields: [
          {
            name: "brand_id",
            label: "Brand",
            type: "select",
            required: true,
            defaultValue: brands[0].id,
            options: brands.map((b) => ({ label: b.name, value: b.id })),
          },
          {
            name: "name",
            label: "Campaign Name",
            placeholder: "e.g. Summer Launch Creators",
            type: "text",
            required: true,
          },
          {
            name: "start_date",
            label: "Start Date",
            type: "date",
            required: false,
          },
          {
            name: "end_date",
            label: "End Date",
            type: "date",
            required: false,
          },
          ...(workflow === "create_campaign"
            ? [
                {
                  name: "objective",
                  label: "Objective",
                  placeholder: "Optional campaign goal",
                  type: "text" as const,
                  required: false,
                },
              ]
            : []),
        ],
      },
      actions: [
        { id: "camp-form-back", label: "Back", command: "/back", variant: "secondary" },
        { id: "camp-form-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
      ],
    },
    nowIso,
    "camp-form",
  );

  return {
    session: pushStep(session, workflow, nextState, { ...pending, brandsCache: brands.map((b) => ({ id: b.id, name: b.name })) }, [formMsg]),
    newMessages: [formMsg],
  };
}

async function promptSelectInfluencerForReel(
  db: Db,
  workspaceId: string,
  pending: Record<string, unknown>,
  session: BotPersistedSession,
  nowIso: string,
): Promise<{ session: BotPersistedSession; newMessages: BotMessage[] }> {
  const { data, error } = await db
    .from("influencers_thunder")
    .select("id, name, handle, followers")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .order("followers", { ascending: false, nullsFirst: false })
    .order("name")
    .limit(60);

  if (error) throw new ServiceError("Could not load influencers.", "db");
  const rows = (data ?? []) as Array<{ id: string; name: string; handle: string; followers: number | null }>;

  const msg = makeBotMsg(
    {
      kind: "selection",
      title: "Select creator for this reel",
      text: "Who posted this reel? Choose an existing influencer or add a new one.",
      selection: {
        title: "Workspace influencers",
        searchable: true,
        layout: "grid",
        options: rows.map((r) => ({
          id: r.id,
          title: r.name,
          subtitle: `@${r.handle}${r.followers !== null ? ` · ${r.followers.toLocaleString("en-IN")} followers` : ""}`,
          value: r.id,
        })),
      },
      actions: [
        { id: "reel-add-new-inf", label: "Add New Influencer", value: "new_influencer_for_reel", variant: "secondary" },
        { id: "reel-inf-back", label: "Back", command: "/back", variant: "secondary" },
        { id: "reel-inf-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
      ],
    },
    nowIso,
    "reel-select-inf",
  );

  return {
    session: pushStep(session, "add_reel", "add_reel_select_influencer", pending, [msg]),
    newMessages: [msg],
  };
}

function getWorkflowLabel(wf: BotWorkflowName | null): string {
  switch (wf) {
    case "add_influencer":
      return "Add Influencer";
    case "add_reel":
      return "Add Reel";
    case "create_campaign":
      return "Create Campaign";
    case "workspace_select":
      return "Workspace Switch";
    default:
      return "current operation";
  }
}

export async function handleMobileBotTurn(
  db: Db,
  workspaceId: string,
  userId: string,
  context: BotRuntimeContext,
  session: BotPersistedSession,
  req: BotTurnRequest,
): Promise<{ session: BotPersistedSession; newMessages: BotMessage[] }> {
  const nowIso = new Date().toISOString();
  const firstName = formatWelcomeFirstName(context.userName);

  const displayText = (req.text ?? req.value ?? "").trim();
  const rawText = (
    req.kind === "action" || req.kind === "selection"
      ? (req.value ?? req.text ?? "")
      : (req.text ?? req.value ?? "")
  ).trim();
  const isGlobalCommand =
    req.kind !== "form" &&
    /^\/(start|help|cancel|back|workspace|clear)\b/i.test(rawText);

  // Stale state / repeated action guard (never block global commands)
  if (!isGlobalCommand && req.expectedState && req.expectedState !== session.currentState) {
    const staleMsg = makeBotMsg(
      {
        kind: "warning",
        text: "That step is no longer active. Continue from the current step below.",
      },
      nowIso,
      "stale",
    );

    if (session.currentState === "idle") {
      const welcome = buildWelcomeMessage(firstName, nowIso);
      const added = [staleMsg, welcome];
      return {
        session: {
          ...session,
          messages: [...session.messages, ...added].slice(-40),
          lastActivityAt: nowIso,
        },
        newMessages: added,
      };
    }

    const activePrompt = [...session.messages]
      .reverse()
      .find(
        (m) =>
          m.sender === "bot" &&
          (m.stepState === session.currentState || Boolean(m.actions?.length || m.form || m.selection)),
      );

    const recoveryMsg = activePrompt
      ? {
          ...activePrompt,
          id: `bot-${nowIso}-recover`,
          timestamp: nowIso,
          stepState: session.currentState,
        }
      : makeBotMsg(
          {
            kind: "text",
            stepState: session.currentState,
            text: `You have an active ${getWorkflowLabel(session.activeWorkflow)} step. Send your response or cancel below.`,
            actions: [
              { id: "rec-back", label: "Back", command: "/back", variant: "secondary" },
              { id: "rec-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
            ],
          },
          nowIso,
          "recover",
        );

    const added = [staleMsg, recoveryMsg];
    return {
      session: {
        ...session,
        messages: [...session.messages, ...added].slice(-40),
        lastActivityAt: nowIso,
      },
      newMessages: added,
    };
  }
  const userMessage = displayText && req.kind !== "form" ? makeUserMsg(displayText, nowIso) : null;
  const sessionWithUser: BotPersistedSession = userMessage
    ? { ...session, messages: [...session.messages, userMessage].slice(-40) }
    : session;

  const commit = (next: BotPersistedSession, added: BotMessage[]) => ({
    session: next,
    newMessages: userMessage ? [userMessage, ...added] : added,
  });

  try {
    // 1. Global commands (/start, /cancel, /back, /help, /workspace)
    if (req.kind !== "form" && rawText.startsWith("/")) {
      const intent = detectBotIntent(rawText);
      if (intent.type === "unknown_command") {
        const err = makeBotMsg(
          {
            kind: "error",
            text: `Unknown command "${intent.raw}". Type /help to see available commands.`,
            actions: [{ id: "unk-help", label: "Help", command: "/help", variant: "secondary" }],
          },
          nowIso,
          "unknown-cmd",
        );
        return commit(
          { ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) },
          [err],
        );
      }

      if (intent.type === "command") {
        if (intent.command === "/start") {
          const welcome = buildWelcomeMessage(firstName, nowIso);
          return commit(resetToIdle(sessionWithUser, [welcome]), [welcome]);
        }

        if (intent.command === "/clear") {
          const welcome = buildWelcomeMessage(firstName, nowIso);
          const clearedSession: BotPersistedSession = {
            activeWorkflow: null,
            currentState: "idle",
            pendingData: {},
            history: [],
            messages: [welcome],
            lastActivityAt: nowIso,
          };
          return { session: clearedSession, newMessages: [welcome] };
        }

        if (intent.command === "/cancel") {
          const msg = makeBotMsg(
            {
              kind: "confirmation",
              text: "Operation cancelled.",
              actions: WELCOME_QUICK_ACTIONS,
              actionLayout: "grid",
            },
            nowIso,
            "cancel",
          );
          return commit(resetToIdle(sessionWithUser, [msg]), [msg]);
        }

        if (intent.command === "/back") {
          const prev = sessionWithUser.history.at(-1);
          if (!prev || prev.fsmState === "idle") {
            const welcome = buildWelcomeMessage(firstName, nowIso);
            return commit(resetToIdle(sessionWithUser, [welcome]), [welcome]);
          }
          const restored: BotPersistedSession = {
            activeWorkflow: prev.activeWorkflow,
            currentState: prev.fsmState,
            pendingData: prev.pendingData,
            history: sessionWithUser.history.slice(0, -1),
            messages: sessionWithUser.messages,
            lastActivityAt: nowIso,
          };
          const prevPrompt = [...sessionWithUser.messages]
            .reverse()
            .find((m) => m.sender === "bot" && m.stepState === prev.fsmState);
          const backMsg: BotMessage = prevPrompt
            ? {
                ...prevPrompt,
                id: `bot-${nowIso}-back`,
                timestamp: nowIso,
                stepState: prev.fsmState,
              }
            : makeBotMsg(
                {
                  kind: "text",
                  stepState: prev.fsmState,
                  text: `Returned to the previous step in ${getWorkflowLabel(prev.activeWorkflow)}.`,
                  actions: [
                    { id: "back-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
                  ],
                },
                nowIso,
                "back",
              );
          restored.messages = [...restored.messages, backMsg].slice(-40);
          return commit(restored, [backMsg]);
        }

        if (intent.command === "/help") {
          const lines = BOT_COMMANDS.map((c) => `${c.command} — ${c.description}`).join("\n");
          const helpMsg = makeBotMsg(
            {
              kind: "text",
              title: "Thunder Bot Commands",
              text: lines,
              actions: [
                { id: "help-start", label: "Welcome", command: "/start", variant: "secondary" },
                { id: "help-ws", label: "Switch Workspace", command: "/workspace", variant: "secondary" },
              ],
            },
            nowIso,
            "help",
          );
          return commit(
            { ...sessionWithUser, messages: [...sessionWithUser.messages, helpMsg].slice(-40) },
            [helpMsg],
          );
        }

        if (intent.command === "/workspace") {
          const wsMsg = makeBotMsg(
            {
              kind: "selection",
              title: "Switch Workspace",
              text: `Current workspace: ${context.activeWorkspace.name}. Select a workspace:`,
              selection: {
                title: "Authorized workspaces",
                searchable: context.workspaces.length > 4,
                options: context.workspaces.map((w) => ({
                  id: w.id,
                  title: w.name,
                  subtitle: w.role ? `Role: ${w.role}` : undefined,
                  badge: w.id === context.activeWorkspace.id ? "Active" : undefined,
                  value: w.id,
                  active: w.id === context.activeWorkspace.id,
                })),
              },
              actions: [{ id: "ws-cancel", label: "Cancel", command: "/cancel", variant: "secondary" }],
            },
            nowIso,
            "ws-select",
          );
          return commit(
            pushStep(sessionWithUser, "workspace_select", "workspace_select", {}, [wsMsg]),
            [wsMsg],
          );
        }

        // Starting one of the 5 workflows while another workflow is already active -> ask to continue or cancel
        if (
          sessionWithUser.currentState !== "idle" &&
          sessionWithUser.currentState !== "confirm_interrupt"
        ) {
          const targetCmd = intent.command;
          const interruptMsg = makeBotMsg(
            {
              kind: "warning",
              title: "Operation in progress",
              text: `You have an unfinished ${getWorkflowLabel(sessionWithUser.activeWorkflow)}. Cancel it and start ${targetCmd.slice(1).replace("_", " ")}?`,
              actions: [
                { id: "int-continue", label: "Continue Current", value: "interrupt_continue", variant: "secondary" },
                { id: "int-switch", label: "Cancel & Switch", value: `interrupt_switch:${targetCmd}`, variant: "danger" },
              ],
            },
            nowIso,
            "interrupt",
          );
          return commit(
            pushStep(
              sessionWithUser,
              sessionWithUser.activeWorkflow,
              "confirm_interrupt",
              { ...sessionWithUser.pendingData, pendingSwitchCommand: targetCmd },
              [interruptMsg],
            ),
            [interruptMsg],
          );
        }

        // Start a fresh workflow from idle
        if (intent.command === "/add_influencer") {
          const msg = makeBotMsg(
            {
              kind: "text",
              title: "Add Influencer",
              text: "Paste the Instagram profile link of the influencer you want to add.\n\nExample: https://www.instagram.com/ibuu/",
              actions: [{ id: "inf-cancel", label: "Cancel", command: "/cancel", variant: "secondary" }],
            },
            nowIso,
            "ask-inf-url",
          );
          return commit(pushStep(sessionWithUser, "add_influencer", "add_influencer_awaiting_url", {}, [msg]), [msg]);
        }

        if (intent.command === "/add_reel") {
          const msg = makeBotMsg(
            {
              kind: "text",
              title: "Add Reel",
              text: "Paste the Instagram reel link (e.g. https://instagram.com/reel/...).",
              actions: [{ id: "reel-cancel", label: "Cancel", command: "/cancel", variant: "secondary" }],
            },
            nowIso,
            "ask-reel-url",
          );
          return commit(pushStep(sessionWithUser, "add_reel", "add_reel_awaiting_url", {}, [msg]), [msg]);
        }

        if (intent.command === "/create_campaign") {
          const res = await promptCreateCampaignForm(
            db,
            workspaceId,
            "create_campaign",
            "create_campaign_form",
            {},
            sessionWithUser,
            nowIso,
          );
          return commit(res.session, res.newMessages);
        }
      }
    }

    // 2. Interruption confirmation state
    if (sessionWithUser.currentState === "confirm_interrupt") {
      if (rawText === "interrupt_continue") {
        const prev = sessionWithUser.history.at(-1);
        const restored: BotPersistedSession = prev
          ? {
              activeWorkflow: prev.activeWorkflow,
              currentState: prev.fsmState,
              pendingData: prev.pendingData,
              history: sessionWithUser.history.slice(0, -1),
              messages: sessionWithUser.messages,
              lastActivityAt: nowIso,
            }
          : resetToIdle(sessionWithUser, []);
        const msg = makeBotMsg(
          { kind: "text", text: `Continuing ${getWorkflowLabel(restored.activeWorkflow)}.` },
          nowIso,
          "resumed",
        );
        restored.messages = [...restored.messages, msg].slice(-40);
        return commit(restored, [msg]);
      }

      if (rawText.startsWith("interrupt_switch:")) {
        const targetCmd = rawText.slice("interrupt_switch:".length);
        const cleared = resetToIdle(sessionWithUser, []);
        return handleMobileBotTurn(db, workspaceId, userId, context, cleared, {
          kind: "action",
          text: targetCmd,
        });
      }
    }

    // 3. Direct Instagram link detection when idle (or when awaiting that link)
    if (req.kind === "text") {
      const intent = detectBotIntent(rawText);

      if (
        sessionWithUser.currentState === "idle" ||
        sessionWithUser.currentState === "add_influencer_awaiting_url"
      ) {
        if (intent.type === "instagram_profile") {
          const res = await beginAddInfluencerWithHandle(
            db,
            workspaceId,
            intent.handle,
            intent.url,
            sessionWithUser,
            nowIso,
          );
          return commit(res.session, res.newMessages);
        }
      }

      if (
        sessionWithUser.currentState === "idle" ||
        sessionWithUser.currentState === "add_reel_awaiting_url"
      ) {
        if (intent.type === "instagram_reel") {
          const res = await beginAddReelWithUrl(
            db,
            workspaceId,
            intent.url,
            intent.code,
            sessionWithUser,
            nowIso,
          );
          return commit(res.session, res.newMessages);
        }
      }

      if (intent.type === "unsupported_url") {
        const err = makeBotMsg(
          {
            kind: "error",
            text: intent.reason,
            ...(sessionWithUser.currentState === "add_influencer_awaiting_url"
              ? { actions: [{ id: "inf-cancel", label: "Cancel", command: "/cancel", variant: "secondary" }] }
              : {}),
          },
          nowIso,
          "bad-url",
        );
        return commit(
          { ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) },
          [err],
        );
      }

      if (sessionWithUser.currentState === "idle" && intent.type === "text") {
        return commit(sessionWithUser, []);
      }
    }

    // 3b. Retry metrics sync action for a previously saved reel
    if (req.kind === "action" && rawText.startsWith("retry_reel_sync:")) {
      const postId = rawText.slice("retry_reel_sync:".length).trim();
      if (z.uuid().safeParse(postId).success) {
        if (!instagramEnabled()) {
          const pendingMsg = makeBotMsg(
            {
              kind: "warning",
              title: "Sync pending",
              text: "Instagram sync is not configured right now. Your reel remains saved.",
              actions: [
                { id: "reel-retry-again", label: "Retry Metrics Sync", value: `retry_reel_sync:${postId}`, variant: "primary" },
                { id: "reel-retry-start", label: "Welcome", command: "/start", variant: "secondary" },
              ],
            },
            nowIso,
            "sync-pending",
          );
          return commit(resetToIdle(sessionWithUser, [pendingMsg]), [pendingMsg]);
        }

        const syncRes = await refreshSelectedReelsFromInstagram(db, workspaceId, userId, [postId]);
        if (syncRes.updated > 0) {
          const summary = await formatSyncedMetricsSummary(db, workspaceId, postId);
          const okMsg = makeBotMsg(
            {
              kind: "success",
              title: "Metrics synced",
              text: summary
                ? `Updated reel metrics: ${summary}`
                : "Updated reel metrics from Instagram.",
              actions: [
                { id: "reel-sync-more", label: "Add Another Reel", command: "/add_reel", variant: "secondary" },
                { id: "reel-sync-start", label: "Welcome", command: "/start", variant: "secondary" },
              ],
            },
            nowIso,
            "sync-ok",
          );
          return commit(resetToIdle(sessionWithUser, [okMsg]), [okMsg]);
        }

        const unavailableReason = syncRes.skipped[0]?.reason;
        const failedReason = syncRes.failed[0]?.reason;
        const isUnavailable = Boolean(
          unavailableReason ||
            (failedReason && /not a public Business\/Creator account|handle changed/i.test(failedReason)),
        );
        const msg = makeBotMsg(
          {
            kind: "warning",
            title: isUnavailable ? "Metrics unavailable" : "Sync pending",
            text: isUnavailable
              ? `Metrics unavailable: ${unavailableReason ?? failedReason}`
              : `Sync pending: ${failedReason ?? "Metrics could not be fetched right now."}`,
            actions: [
              { id: "reel-retry-again", label: "Retry Metrics Sync", value: `retry_reel_sync:${postId}`, variant: isUnavailable ? "secondary" : "primary" },
              { id: "reel-retry-start", label: "Welcome", command: "/start", variant: "secondary" },
            ],
          },
          nowIso,
          "sync-retry-res",
        );
        return commit(resetToIdle(sessionWithUser, [msg]), [msg]);
      }
    }

    // 4. State-specific transitions
    switch (sessionWithUser.currentState) {
      case "workspace_select": {
        const targetWsId = rawText.trim();
        if (!z.uuid().safeParse(targetWsId).success) {
          const err = makeBotMsg(
            { kind: "error", text: "Please select a valid workspace from the list." },
            nowIso,
            "ws-bad",
          );
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }
        const targetWs = context.workspaces.find((w) => w.id === targetWsId);
        if (!targetWs) {
          const err = makeBotMsg(
            { kind: "error", text: "You don't have access to that workspace." },
            nowIso,
            "ws-unauth",
          );
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }
        const msg = makeBotMsg(
          {
            kind: "confirmation",
            text:
              targetWs.id === context.activeWorkspace.id
                ? `Continuing in ${targetWs.name}.`
                : `Switched active workspace to ${targetWs.name}.`,
            actions: WELCOME_QUICK_ACTIONS,
            actionLayout: "grid",
          },
          nowIso,
          "ws-done",
        );
        return commit(resetToIdle(sessionWithUser, [msg]), [msg]);
      }

      case "add_influencer_awaiting_url": {
        const awaitingIntent = detectBotIntent(rawText);
        if (awaitingIntent.type === "instagram_reel") {
          const err = makeBotMsg(
            {
              kind: "error",
              text: "That looks like an Instagram reel or post link. Please paste the influencer's Instagram profile link instead (for example: https://www.instagram.com/ibuu/).",
              actions: [{ id: "inf-cancel", label: "Cancel", command: "/cancel", variant: "secondary" }],
            },
            nowIso,
            "reel-not-profile",
          );
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }

        const usernameMatch = parseInstagramUsernameInput(rawText);
        if (usernameMatch) {
          const res = await beginAddInfluencerWithHandle(
            db,
            workspaceId,
            usernameMatch.handle,
            usernameMatch.url,
            sessionWithUser,
            nowIso,
          );
          return commit(res.session, res.newMessages);
        }

        const err = makeBotMsg(
          {
            kind: "error",
            text: "Please paste a valid Instagram profile link (for example: https://www.instagram.com/ibuu/) or enter a @username.",
            actions: [{ id: "inf-cancel", label: "Cancel", command: "/cancel", variant: "secondary" }],
          },
          nowIso,
          "need-prof-url",
        );
        return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
      }

      case "add_influencer_form": {
        const fv = req.formValues ?? {};
        const name = (fv.name ?? "").trim();
        const city = (fv.city ?? "").trim() || null;
        const followersRaw = (fv.followers ?? "").trim();
        if (!name) {
          const err = makeBotMsg({ kind: "error", text: "Influencer name is required." }, nowIso, "inf-name-req");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }
        let followers: number | null = null;
        if (followersRaw !== "") {
          const parsed = Number(followersRaw.replace(/[, ]/g, ""));
          if (!Number.isInteger(parsed) || parsed < 0) {
            const err = makeBotMsg({ kind: "error", text: "Followers must be a non-negative whole number." }, nowIso, "inf-fol-bad");
            return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
          }
          followers = parsed;
        }

        const pending: Record<string, unknown> = {
          ...sessionWithUser.pendingData,
          name,
          city,
          followers,
        };
        const confirmMsg = buildAddInfluencerConfirmMessage(pending, nowIso);
        return commit(pushStep(sessionWithUser, "add_influencer", "add_influencer_confirm", pending, [confirmMsg]), [confirmMsg]);
      }

      case "add_influencer_confirm": {
        if (rawText === "edit_influencer_details") {
          const handle = String(sessionWithUser.pendingData.handle ?? "");
          const formMsg = buildAddInfluencerFormMessage(
            sessionWithUser.pendingData,
            `Edit the details for @${handle}:`,
            nowIso,
          );
          return commit(
            pushStep(
              sessionWithUser,
              "add_influencer",
              "add_influencer_form",
              sessionWithUser.pendingData,
              [formMsg],
            ),
            [formMsg],
          );
        }
        if (rawText !== "confirm_save_influencer") break;
        const p = sessionWithUser.pendingData;
        const handle = String(p.handle ?? "");
        const name = String(p.name ?? "").trim();
        const existing = await findByHandle(db, workspaceId, handle);
        if (existing) {
          const dupMsg = makeBotMsg(
            {
              kind: "warning",
              text: "This influencer is already in your database.",
              actions: [{ id: "inf-dup-start", label: "Welcome", command: "/start", variant: "secondary" }],
            },
            nowIso,
            "inf-dup",
          );
          return commit(resetToIdle(sessionWithUser, [dupMsg]), [dupMsg]);
        }

        const createdId = await createInfluencer(db, workspaceId, userId, {
          name,
          handle,
          city: (p.city as string | null) ?? null,
          followers: (p.followers as number | null) ?? null,
          engagement_rate: (p.engagementRate as number | null) ?? null,
          avg_reel_views: (p.avgReelViews as number | null) ?? null,
          open_to_barter: false,
        });

        const card: BotInfluencerCard = {
          id: createdId,
          name,
          handle,
          followers: (p.followers as number | null) ?? null,
          city: (p.city as string | null) ?? null,
          engagementRate: (p.engagementRate as number | null) ?? null,
        };
        const okMsg = makeBotMsg(
          {
            kind: "success",
            title: "Influencer saved",
            text: `Added @${handle} (${name}) to ${context.activeWorkspace.name}.`,
            influencerCards: [card],
            actions: [
              { id: "inf-ok-more", label: "Add Another", command: "/add_influencer", variant: "secondary" },
              { id: "inf-ok-start", label: "Welcome", command: "/start", variant: "secondary" },
            ],
          },
          nowIso,
          "inf-saved",
        );
        return commit(resetToIdle(sessionWithUser, [okMsg]), [okMsg]);
      }

      case "add_reel_awaiting_url": {
        const err = makeBotMsg(
          {
            kind: "error",
            text: "Please paste a valid Instagram reel or post link (e.g. https://instagram.com/reel/...).",
          },
          nowIso,
          "need-reel-url",
        );
        return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
      }

      case "add_reel_choose_campaign_mode": {
        if (rawText === "existing_campaign") {
          const campaigns = await listOpenCampaigns(db, workspaceId);
          if (campaigns.length === 0) {
            const noCamp = makeBotMsg(
              {
                kind: "warning",
                title: "No active campaigns",
                text: "There are no planning or live campaigns yet. Create a new campaign for this reel?",
                actions: [
                  { id: "reel-fallback-new", label: "Create New Campaign", value: "new_campaign", variant: "primary" },
                  { id: "reel-fallback-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
                ],
              },
              nowIso,
              "no-open-camps",
            );
            return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, noCamp].slice(-40) }, [noCamp]);
          }

          const selMsg = makeBotMsg(
            {
              kind: "selection",
              title: "Choose Existing Campaign",
              text: "Select the campaign to add this reel to:",
              selection: {
                title: "Campaigns",
                searchable: true,
                options: campaigns.map((c) => ({
                  id: c.id,
                  title: c.name,
                  subtitle: c.brand || undefined,
                  value: c.id,
                })),
              },
              actions: [
                { id: "rc-back", label: "Back", command: "/back", variant: "secondary" },
                { id: "rc-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
              ],
            },
            nowIso,
            "reel-pick-camp",
          );
          return commit(
            pushStep(sessionWithUser, "add_reel", "add_reel_select_campaign", sessionWithUser.pendingData, [selMsg]),
            [selMsg],
          );
        }

        if (rawText === "new_campaign") {
          const res = await promptCreateCampaignForm(
            db,
            workspaceId,
            "add_reel",
            "add_reel_new_campaign_form",
            sessionWithUser.pendingData,
            sessionWithUser,
            nowIso,
          );
          return commit(res.session, res.newMessages);
        }
        break;
      }

      case "add_reel_select_campaign": {
        const campaignId = rawText;
        if (!z.uuid().safeParse(campaignId).success) {
          const err = makeBotMsg({ kind: "error", text: "Please select a valid campaign from the list." }, nowIso, "bad-camp");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }
        const camp = await getCampaign(db, workspaceId, campaignId);
        const pending = {
          ...sessionWithUser.pendingData,
          campaignId: camp.id,
          campaignName: camp.name,
        };
        const res = await promptSelectInfluencerForReel(db, workspaceId, pending, sessionWithUser, nowIso);
        return commit(res.session, res.newMessages);
      }

      case "add_reel_new_campaign_form": {
        const fv = req.formValues ?? {};
        const parsed = campaignInput.safeParse({
          brand_id: fv.brand_id,
          name: fv.name,
          start_date: fv.start_date || null,
          end_date: fv.end_date || null,
          poc_id: userId,
          status: "planning",
        });
        if (!parsed.success) {
          const err = makeBotMsg({ kind: "error", text: parsed.error.issues[0].message }, nowIso, "camp-val-err");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }
        const brands = (sessionWithUser.pendingData.brandsCache as Array<{ id: string; name: string }> | undefined) ?? [];
        const brandName = brands.find((b) => b.id === parsed.data.brand_id)?.name ?? "";
        const pending = {
          ...sessionWithUser.pendingData,
          newCampaign: {
            brand_id: parsed.data.brand_id,
            brandName,
            name: parsed.data.name,
            start_date: parsed.data.start_date,
            end_date: parsed.data.end_date,
          },
        };
        const res = await promptSelectInfluencerForReel(db, workspaceId, pending, sessionWithUser, nowIso);
        return commit(res.session, res.newMessages);
      }

      case "add_reel_select_influencer": {
        if (rawText === "new_influencer_for_reel") {
          const formMsg = makeBotMsg(
            {
              kind: "form",
              title: "New Influencer",
              text: "Enter the creator's details for this reel:",
              form: {
                id: "reel-new-inf-form",
                title: "Creator details",
                submitLabel: "Continue",
                fields: [
                  { name: "handle", label: "Instagram @username or profile link", placeholder: "@username", type: "text", required: true },
                  { name: "name", label: "Influencer Name", placeholder: "e.g. Aarav Mehta", type: "text", required: true },
                ],
              },
              actions: [
                { id: "rni-back", label: "Back", command: "/back", variant: "secondary" },
                { id: "rni-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
              ],
            },
            nowIso,
            "reel-new-inf",
          );
          return commit(
            pushStep(sessionWithUser, "add_reel", "add_reel_new_influencer_form", sessionWithUser.pendingData, [formMsg]),
            [formMsg],
          );
        }

        const influencerId = rawText;
        if (!z.uuid().safeParse(influencerId).success) {
          const err = makeBotMsg({ kind: "error", text: "Please select an influencer from the list." }, nowIso, "bad-inf");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }

        const { data: inf } = await db
          .from("influencers_thunder")
          .select("id, name, handle")
          .eq("workspace_id", workspaceId)
          .eq("id", influencerId)
          .is("deleted_at", null)
          .maybeSingle();

        if (!inf) {
          const err = makeBotMsg({ kind: "error", text: "Influencer not found in this workspace." }, nowIso, "inf-missing");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }

        const pending: Record<string, unknown> = {
          ...sessionWithUser.pendingData,
          influencerId: inf.id,
          influencerName: inf.name,
          influencerHandle: inf.handle,
        };

        // Check for duplicate reel by shortcode across workspace / existing campaign
        const existingCampId = pending.campaignId as string | undefined;
        const reelUrl = canonicalMediaUrl(String(pending.reelUrl ?? "")) ?? String(pending.reelUrl ?? "");
        const workspaceMatches = await findWorkspaceReelByShortcode(db, workspaceId, reelUrl);
        if (workspaceMatches.length > 0) {
          const dupMsg = buildDuplicateReelMessage(workspaceMatches, reelUrl, nowIso, {
            targetCampaignId: existingCampId,
            targetCampaignName: String(pending.campaignName ?? ""),
          });
          return commit(resetToIdle(sessionWithUser, [dupMsg]), [dupMsg]);
        }

        const newCamp = pending.newCampaign as { name: string; brandName?: string } | undefined;
        const campLabel = newCamp ? `${newCamp.name} (New campaign)` : String(pending.campaignName ?? "");
        const confirmMsg = makeBotMsg(
          {
            kind: "confirmation",
            title: "Confirm Add Reel",
            text: `Campaign: ${campLabel}\nCreator: ${inf.name} (@${inf.handle})\nReel: ${reelUrl}`,
            actions: [
              { id: "reel-confirm-save", label: "Confirm & Add Reel", value: "confirm_save_reel", variant: "primary" },
              { id: "reel-confirm-back", label: "Back", command: "/back", variant: "secondary" },
              { id: "reel-confirm-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
            ],
          },
          nowIso,
          "reel-confirm",
        );

        return commit(pushStep(sessionWithUser, "add_reel", "add_reel_confirm", pending, [confirmMsg]), [confirmMsg]);
      }

      case "add_reel_new_influencer_form": {
        const fv = req.formValues ?? {};
        const handleInput = (fv.handle ?? "").trim();
        const profile = parseInstagramProfileUrl(handleInput);
        const handle = profile ? profile.handle : normalizeHandle(handleInput);
        const name = (fv.name ?? "").trim();

        if (!/^[a-z0-9._]{1,30}$/.test(handle)) {
          const err = makeBotMsg({ kind: "error", text: "Enter a valid Instagram @username or profile link." }, nowIso, "bad-h");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }
        if (!name) {
          const err = makeBotMsg({ kind: "error", text: "Influencer name is required." }, nowIso, "bad-n");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }

        const existing = await findByHandle(db, workspaceId, handle);
        const finalName = existing ? existing.name : name;

        const pending: Record<string, unknown> = {
          ...sessionWithUser.pendingData,
          influencerId: existing ? existing.id : undefined,
          newInfluencer: existing ? undefined : { name, handle },
          influencerName: finalName,
          influencerHandle: handle,
        };
        const newCamp = pending.newCampaign as { name: string } | undefined;
        const campLabel = newCamp ? `${newCamp.name} (New campaign)` : String(pending.campaignName ?? "");
        const confirmMsg = makeBotMsg(
          {
            kind: "confirmation",
            title: "Confirm Add Reel",
            text: `Campaign: ${campLabel}\nCreator: ${finalName} (@${handle})\nReel: ${String(pending.reelUrl ?? "")}`,
            actions: [
              { id: "reel-confirm-save", label: "Confirm & Add Reel", value: "confirm_save_reel", variant: "primary" },
              { id: "reel-confirm-back", label: "Back", command: "/back", variant: "secondary" },
              { id: "reel-confirm-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
            ],
          },
          nowIso,
          "reel-confirm-new-inf",
        );
        return commit(pushStep(sessionWithUser, "add_reel", "add_reel_confirm", pending, [confirmMsg]), [confirmMsg]);
      }

      case "add_reel_confirm": {
        if (rawText !== "confirm_save_reel") break;
        const p = sessionWithUser.pendingData;
        const reelUrl = canonicalMediaUrl(String(p.reelUrl ?? "")) ?? String(p.reelUrl ?? "");
        const parsedReel = instagramPostLink(reelUrl);
        if (!parsedReel) {
          const err = makeBotMsg({ kind: "error", text: "Invalid reel URL." }, nowIso, "bad-reel-final");
          return commit(resetToIdle(sessionWithUser, [err]), [err]);
        }

        const existingTargetCampId = p.campaignId as string | undefined;
        const existingMatches = await findWorkspaceReelByShortcode(db, workspaceId, parsedReel.permalink);
        if (existingMatches.length > 0) {
          const dupMsg = buildDuplicateReelMessage(existingMatches, parsedReel.permalink, nowIso, {
            targetCampaignId: existingTargetCampId,
            targetCampaignName: String(p.campaignName ?? ""),
          });
          return commit(resetToIdle(sessionWithUser, [dupMsg]), [dupMsg]);
        }

        let targetCampaignId = existingTargetCampId;
        let targetCampaignName = String(p.campaignName ?? "");
        const newCamp = p.newCampaign as
          | { brand_id: string; name: string; start_date: string | null; end_date: string | null }
          | undefined;

        if (!targetCampaignId && newCamp) {
          targetCampaignId = await createCampaign(db, workspaceId, userId, {
            brand_id: newCamp.brand_id,
            name: newCamp.name,
            start_date: newCamp.start_date,
            end_date: newCamp.end_date,
            status: "planning",
            poc_id: userId,
          });
          targetCampaignName = newCamp.name;
        }

        if (!targetCampaignId) {
          const err = makeBotMsg({ kind: "error", text: "Campaign selection was lost. Please try again." }, nowIso, "lost-camp");
          return commit(resetToIdle(sessionWithUser, [err]), [err]);
        }

        let influencerId = typeof p.influencerId === "string" && p.influencerId ? p.influencerId : "";
        const newInf = p.newInfluencer as { name: string; handle: string } | undefined;
        if (!influencerId && newInf) {
          const existingInf = await findByHandle(db, workspaceId, newInf.handle);
          influencerId = existingInf
            ? existingInf.id
            : await createInfluencer(db, workspaceId, userId, {
                name: newInf.name,
                handle: newInf.handle,
                open_to_barter: false,
              });
        }

        if (!influencerId) {
          const err = makeBotMsg({ kind: "error", text: "Influencer selection was lost. Please try again." }, nowIso, "lost-inf");
          return commit(resetToIdle(sessionWithUser, [err]), [err]);
        }

        const stages = await listStages(db, workspaceId);
        const firstStageId = stages[0]?.id;
        if (!firstStageId) {
          const err = makeBotMsg({ kind: "error", text: "No pipeline stages configured for this workspace." }, nowIso, "no-stage");
          return commit(resetToIdle(sessionWithUser, [err]), [err]);
        }

        const { dealId } = await addDealToStage(db, workspaceId, userId, targetCampaignId, influencerId, firstStageId);

        const { data: dealPosts } = await db
          .from("posts_thunder")
          .select("id, url")
          .eq("workspace_id", workspaceId)
          .eq("deal_id", dealId)
          .is("deleted_at", null);

        const existingPost = ((dealPosts ?? []) as Array<{ id: string; url: string }>).find(
          (row) => instagramPostLink(row.url)?.code === parsedReel.code,
        );

        let syncNote = "";
        const extraActions: BotAction[] = [];

        if (!existingPost) {
          const added = await addPost(db, workspaceId, userId, dealId, {
            url: parsedReel.permalink,
            format: "reel",
            posted_at: null,
          });
          const postId = added?.postId;
          const sync = added?.sync;
          if (sync?.status === "synced" && postId) {
            const summary = await formatSyncedMetricsSummary(db, workspaceId, postId);
            syncNote = summary
              ? `\nMetrics synced: ${summary}`
              : "\nMetrics synced from Instagram.";
          } else if (sync?.status === "unavailable") {
            syncNote = `\nMetrics unavailable: ${sync.reason ?? "Instagram metrics could not be retrieved for this account."}`;
            if (postId) {
              extraActions.push({
                id: "reel-retry-sync",
                label: "Retry Metrics Sync",
                value: `retry_reel_sync:${postId}`,
                variant: "secondary",
              });
            }
          } else if (sync?.status === "pending") {
            syncNote = `\nSync pending: ${sync.reason ?? "Metrics could not be fetched right now."}`;
            if (postId) {
              extraActions.push({
                id: "reel-retry-sync",
                label: "Retry Metrics Sync",
                value: `retry_reel_sync:${postId}`,
                variant: "primary",
              });
            }
          }
        }

        const okMsg = makeBotMsg(
          {
            kind: "success",
            title: existingPost ? "Reel already attached" : "Reel added",
            text: existingPost
              ? `This reel is already linked to @${String(p.influencerHandle ?? "")} in ${targetCampaignName}.`
              : `Added reel for @${String(p.influencerHandle ?? "")} to ${targetCampaignName}.${syncNote}`,
            actions: [
              ...extraActions,
              { id: "reel-ok-more", label: "Add Another Reel", command: "/add_reel", variant: "secondary" },
              { id: "reel-ok-start", label: "Welcome", command: "/start", variant: "secondary" },
            ],
          },
          nowIso,
          "reel-saved",
        );
        return commit(resetToIdle(sessionWithUser, [okMsg]), [okMsg]);
      }

      case "create_campaign_form": {
        const fv = req.formValues ?? {};
        const parsed = campaignInput.safeParse({
          brand_id: fv.brand_id,
          name: fv.name,
          start_date: fv.start_date || null,
          end_date: fv.end_date || null,
          objective: fv.objective || null,
          poc_id: userId,
          status: "planning",
        });
        if (!parsed.success) {
          const err = makeBotMsg({ kind: "error", text: parsed.error.issues[0].message }, nowIso, "cc-val-err");
          return commit({ ...sessionWithUser, messages: [...sessionWithUser.messages, err].slice(-40) }, [err]);
        }
        const brands = (sessionWithUser.pendingData.brandsCache as Array<{ id: string; name: string }> | undefined) ?? [];
        const brandName = brands.find((b) => b.id === parsed.data.brand_id)?.name ?? "";
        const pending = {
          brand_id: parsed.data.brand_id,
          brandName,
          name: parsed.data.name,
          start_date: parsed.data.start_date,
          end_date: parsed.data.end_date,
          objective: parsed.data.objective,
        };
        const confirmMsg = makeBotMsg(
          {
            kind: "confirmation",
            title: "Confirm New Campaign",
            text: `Campaign: ${pending.name}\nBrand: ${brandName}${pending.start_date ? `\nStart: ${pending.start_date}` : ""}${pending.end_date ? `\nEnd: ${pending.end_date}` : ""}`,
            actions: [
              { id: "cc-confirm-save", label: "Confirm & Create", value: "confirm_create_campaign", variant: "primary" },
              { id: "cc-confirm-back", label: "Back", command: "/back", variant: "secondary" },
              { id: "cc-confirm-cancel", label: "Cancel", command: "/cancel", variant: "secondary" },
            ],
          },
          nowIso,
          "cc-confirm",
        );
        return commit(pushStep(sessionWithUser, "create_campaign", "create_campaign_confirm", pending, [confirmMsg]), [confirmMsg]);
      }

      case "create_campaign_confirm": {
        if (rawText !== "confirm_create_campaign") break;
        const p = sessionWithUser.pendingData;
        const createdId = await createCampaign(db, workspaceId, userId, {
          brand_id: String(p.brand_id),
          name: String(p.name),
          start_date: (p.start_date as string | null) ?? null,
          end_date: (p.end_date as string | null) ?? null,
          objective: (p.objective as string | null) ?? null,
          poc_id: userId,
          status: "planning",
        });
        const card: BotCampaignCard = {
          id: createdId,
          name: String(p.name),
          brand: String(p.brandName ?? ""),
          status: "planning",
          influencerCount: 0,
          startDate: (p.start_date as string | null) ?? null,
          endDate: (p.end_date as string | null) ?? null,
        };
        const okMsg = makeBotMsg(
          {
            kind: "success",
            title: "Campaign created",
            text: `Created "${card.name}" in ${context.activeWorkspace.name}.`,
            campaignCards: [card],
            actions: [
              { id: "cc-ok-reel", label: "Add Reel", command: "/add_reel", variant: "secondary" },
              { id: "cc-ok-start", label: "Welcome", command: "/start", variant: "secondary" },
            ],
          },
          nowIso,
          "cc-saved",
        );
        return commit(resetToIdle(sessionWithUser, [okMsg]), [okMsg]);
      }

      default:
        break;
    }

    const fallback = makeBotMsg(
      {
        kind: "text",
        text: "Send an Instagram profile or reel link, or type / to browse available commands.",
        actions: [
          { id: "fb-help", label: "Help", command: "/help", variant: "secondary" },
          { id: "fb-start", label: "Welcome", command: "/start", variant: "secondary" },
        ],
      },
      nowIso,
      "fallback",
    );
    return commit(
      { ...sessionWithUser, messages: [...sessionWithUser.messages, fallback].slice(-40) },
      [fallback],
    );
  } catch (err) {
    const friendly =
      err instanceof ServiceError && err.code === "validation"
        ? err.message
        : "Couldn't save your changes. Please try again.";
    const errMsg = makeBotMsg(
      {
        kind: "error",
        text: friendly,
        actions: [{ id: "err-start", label: "Start Over", command: "/start", variant: "secondary" }],
      },
      nowIso,
      "err",
    );
    return commit(
      { ...sessionWithUser, messages: [...sessionWithUser.messages, errMsg].slice(-40) },
      [errMsg],
    );
  }
}
