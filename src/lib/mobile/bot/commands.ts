import type { BotCommandName, BotWorkflowState } from "./types";

export interface BotCommandDef {
  command: BotCommandName;
  description: string;
  availableInPhase1: boolean;
  requiresActiveWorkflow?: boolean;
}

export const BOT_COMMANDS: BotCommandDef[] = [
  { command: "/start", description: "Reset conversation and show welcome options", availableInPhase1: true },
  { command: "/add_influencer", description: "Add an influencer", availableInPhase1: false },
  { command: "/add_reel", description: "Add a campaign reel", availableInPhase1: false },
  { command: "/back", description: "Return to the previous step", availableInPhase1: true, requiresActiveWorkflow: true },
  { command: "/cancel", description: "Cancel the current operation", availableInPhase1: true, requiresActiveWorkflow: true },
];

export const BOT_COMMAND_MAP = new Map<BotCommandName, BotCommandDef>(
  BOT_COMMANDS.map((c) => [c.command, c]),
);

export function filterBotCommands(
  query: string,
  currentState: BotWorkflowState = "idle",
): BotCommandDef[] {
  const hasActiveWorkflow = currentState !== "idle";
  const eligible = BOT_COMMANDS.filter(
    (c) => !c.requiresActiveWorkflow || hasActiveWorkflow,
  );
  const clean = query.trim().toLowerCase();
  if (!clean || clean === "/") return eligible;
  const term = clean.startsWith("/") ? clean.slice(1) : clean;
  return eligible.filter(
    (c) =>
      c.command.slice(1).includes(term) ||
      c.description.toLowerCase().includes(term),
  );
}
