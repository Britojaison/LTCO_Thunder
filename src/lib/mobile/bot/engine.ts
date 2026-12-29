import { BOT_COMMANDS } from "./commands";
import { detectBotIntent } from "./intent";
import type {
  BotAction,
  BotCommandName,
  BotConversationState,
  BotMessage,
  BotRuntimeContext,
} from "./types";

export const WELCOME_QUICK_ACTIONS: BotAction[] = [
  { id: "qa-add-influencer", label: "Add Influencer", command: "/add_influencer", icon: "add_influencer", variant: "secondary" },
  { id: "qa-add-reel", label: "Add Reel", command: "/add_reel", icon: "add_reel", variant: "secondary" },
  { id: "qa-create-campaign", label: "Create Campaign", command: "/create_campaign", icon: "create_campaign", span: 2, variant: "secondary" },
];

export function createInitialBotState(): BotConversationState {
  return {
    fsmState: "idle",
    activeCommand: null,
    historyStack: [],
  };
}

export function formatWelcomeFirstName(name?: string | null, email?: string | null): string {
  const cleanName = name?.trim() ?? "";
  if (cleanName) {
    const firstWord = cleanName.split(/\s+/)[0]?.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "");
    if (firstWord) {
      return firstWord.charAt(0).toUpperCase() + firstWord.slice(1).toLowerCase();
    }
  }

  const localPart = (email ?? "").split("@")[0]?.trim() ?? "";
  if (localPart) {
    const firstSegment = localPart
      .split(/[._-]+/)
      .map((s) => s.replace(/[^a-zA-Z0-9]/g, ""))
      .find((s) => s.length > 0 && /[a-zA-Z]/.test(s));
    if (firstSegment) {
      const lettersOnly = firstSegment.replace(/\d+$/, "") || firstSegment;
      return lettersOnly.charAt(0).toUpperCase() + lettersOnly.slice(1).toLowerCase();
    }
  }

  return "there";
}

export function buildWelcomeMessage(userName: string, nowIso = new Date().toISOString()): BotMessage {
  const safeName = formatWelcomeFirstName(userName);
  return {
    id: `bot-welcome-${nowIso}`,
    sender: "bot",
    kind: "text",
    text: `Hi, ${safeName}!`,
    timestamp: nowIso,
    actions: WELCOME_QUICK_ACTIONS,
    actionLayout: "grid",
  };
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

export function processBotInput(
  rawInput: string,
  context: BotRuntimeContext,
  state: BotConversationState,
  nowIso = new Date().toISOString(),
): { nextState: BotConversationState; messages: BotMessage[] } {
  const intent = detectBotIntent(rawInput);

  const pushHistory = (
    nextFsm: BotConversationState["fsmState"],
    nextCmd: BotCommandName | null,
  ): BotConversationState => ({
    fsmState: nextFsm,
    activeCommand: nextCmd,
    historyStack: [
      ...state.historyStack.slice(-10),
      { fsmState: state.fsmState, activeCommand: state.activeCommand },
    ],
  });

  if (intent.type === "command") {
    switch (intent.command) {
      case "/start":
      case "/clear":
        return {
          nextState: createInitialBotState(),
          messages: [buildWelcomeMessage(context.userName, nowIso)],
        };

      case "/cancel":
        return {
          nextState: createInitialBotState(),
          messages: [
            makeBotMsg(
              {
                kind: "confirmation",
                text: "Operation cancelled. Choose an action or send an Instagram link whenever you're ready.",
                actions: WELCOME_QUICK_ACTIONS,
              },
              nowIso,
              "cancel",
            ),
          ],
        };

      case "/back": {
        const prev = state.historyStack.at(-1);
        if (!prev || prev.fsmState === "idle") {
          return {
            nextState: createInitialBotState(),
            messages: [buildWelcomeMessage(context.userName, nowIso)],
          };
        }
        const trimmedStack = state.historyStack.slice(0, -1);
        const nextState: BotConversationState = {
          fsmState: prev.fsmState,
          activeCommand: prev.activeCommand,
          historyStack: trimmedStack,
        };
        if (prev.fsmState === "workspace_select") {
          return processBotInput("/workspace", context, { ...nextState, historyStack: trimmedStack }, nowIso);
        }
        return {
          nextState: createInitialBotState(),
          messages: [buildWelcomeMessage(context.userName, nowIso)],
        };
      }

      case "/help": {
        const lines = BOT_COMMANDS.map((c) => `${c.command} — ${c.description}`).join("\n");
        return {
          nextState: pushHistory("idle", "/help"),
          messages: [
            makeBotMsg(
              {
                kind: "text",
                text: `Available Thunder Bot commands:\n\n${lines}`,
                actions: [
                  { id: "help-start", label: "Welcome Screen", command: "/start", variant: "secondary" },
                  { id: "help-ws", label: "Switch Workspace", command: "/workspace", variant: "secondary" },
                ],
              },
              nowIso,
              "help",
            ),
          ],
        };
      }

      case "/workspace":
        return {
          nextState: pushHistory("workspace_select", "/workspace"),
          messages: [
            makeBotMsg(
              {
                kind: "selection",
                text: `Current workspace: ${context.activeWorkspace.name}. Select a workspace to switch:`,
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
              "workspace",
            ),
          ],
        };

      case "/add_influencer":
      case "/add_reel":
      case "/create_campaign": {
        const copy: Record<string, { title: string; text: string }> = {
          "/add_influencer": { title: "Add Influencer", text: "Adding influencers isn't available yet." },
          "/add_reel": { title: "Add Reel", text: "Reel addition isn't available yet." },
          "/create_campaign": { title: "Create Campaign", text: "Campaign creation isn't available yet." },
        };
        const msg = copy[intent.command];
        return {
          nextState: pushHistory("phase2_preview", intent.command),
          messages: [
            makeBotMsg(
              {
                kind: "text",
                title: msg.title,
                text: msg.text,
                actions: [
                  { id: "p2-back", label: "Back", command: "/back", variant: "secondary" },
                  { id: "p2-start", label: "Welcome", command: "/start", variant: "secondary" },
                ],
              },
              nowIso,
              "phase2",
            ),
          ],
        };
      }
    }
  }

  if (intent.type === "unknown_command") {
    return {
      nextState: state,
      messages: [
        makeBotMsg(
          {
            kind: "error",
            text: `Unknown command "${intent.raw}". Type /help to see available commands.`,
            actions: [{ id: "unk-help", label: "Show Commands", command: "/help", variant: "secondary" }],
          },
          nowIso,
          "unknown-cmd",
        ),
      ],
    };
  }

  if (intent.type === "instagram_reel") {
    return {
      nextState: pushHistory("phase2_preview", "/add_reel"),
      messages: [
        makeBotMsg(
          {
            kind: "text",
            title: "Instagram reel detected",
            text: "Reel addition isn't available yet.",
            actions: [
              { id: "reel-start", label: "Back to Welcome", command: "/start", variant: "secondary" },
              { id: "reel-help", label: "Help", command: "/help", variant: "secondary" },
            ],
          },
          nowIso,
          "ig-reel",
        ),
      ],
    };
  }

  if (intent.type === "instagram_profile") {
    return {
      nextState: pushHistory("phase2_preview", "/add_influencer"),
      messages: [
        makeBotMsg(
          {
            kind: "text",
            title: "Instagram profile detected",
            text: "Adding influencers isn't available yet.",
            actions: [
              { id: "prof-start", label: "Back to Welcome", command: "/start", variant: "secondary" },
              { id: "prof-help", label: "Help", command: "/help", variant: "secondary" },
            ],
          },
          nowIso,
          "ig-prof",
        ),
      ],
    };
  }

  if (state.fsmState === "idle" && intent.type === "text") {
    return {
      nextState: state,
      messages: [],
    };
  }

  return {
    nextState: state,
    messages: [
      makeBotMsg(
        {
          kind: "text",
          text: "Send an Instagram profile or reel link, or type / to browse available commands.",
          actions: [
            { id: "txt-help", label: "Help", command: "/help", variant: "secondary" },
            { id: "txt-ws", label: "Switch Workspace", command: "/workspace", variant: "secondary" },
          ],
        },
        nowIso,
        "fallback",
      ),
    ],
  };
}
