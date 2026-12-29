import type { BotCommandName } from "./types";

export interface BotCommandDef {
  command: BotCommandName;
  description: string;
  availableInPhase1: boolean;
}

export const BOT_COMMANDS: BotCommandDef[] = [
  { command: "/start", description: "Start or return to the welcome screen", availableInPhase1: true },
  { command: "/add_influencer", description: "Add an influencer", availableInPhase1: false },
  { command: "/add_reel", description: "Add a campaign reel", availableInPhase1: false },
  { command: "/create_campaign", description: "Create a campaign", availableInPhase1: false },
  { command: "/workspace", description: "Switch workspace", availableInPhase1: true },
  { command: "/help", description: "Display available commands", availableInPhase1: true },
  { command: "/back", description: "Return to the previous available step", availableInPhase1: true },
  { command: "/cancel", description: "Cancel the current operation", availableInPhase1: true },
  { command: "/clear", description: "Clear chat history", availableInPhase1: true },
];

export const BOT_COMMAND_MAP = new Map<BotCommandName, BotCommandDef>(
  BOT_COMMANDS.map((c) => [c.command, c]),
);

export function filterBotCommands(query: string): BotCommandDef[] {
  const clean = query.trim().toLowerCase();
  if (!clean || clean === "/") return BOT_COMMANDS;
  const term = clean.startsWith("/") ? clean.slice(1) : clean;
  return BOT_COMMANDS.filter(
    (c) =>
      c.command.slice(1).includes(term) ||
      c.description.toLowerCase().includes(term),
  );
}
