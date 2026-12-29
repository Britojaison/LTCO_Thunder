export type BotCommandName =
  | "/start"
  | "/add_influencer"
  | "/add_reel"
  | "/create_campaign"
  | "/workspace"
  | "/help"
  | "/back"
  | "/cancel"
  | "/clear";

export type BotWorkflowName =
  | "add_influencer"
  | "add_reel"
  | "create_campaign"
  | "workspace_select";

export type BotWorkflowState =
  | "idle"
  | "confirm_interrupt"
  | "workspace_select"
  | "add_influencer_awaiting_url"
  | "add_influencer_form"
  | "add_influencer_confirm"
  | "add_reel_awaiting_url"
  | "add_reel_choose_campaign_mode"
  | "add_reel_select_campaign"
  | "add_reel_select_influencer"
  | "add_reel_new_influencer_form"
  | "add_reel_confirm"
  | "add_reel_new_campaign_form"
  | "add_reel_new_campaign_confirm"
  | "create_campaign_form"
  | "create_campaign_confirm"
  | "phase2_preview";

export type BotMessageKind =
  | "text"
  | "confirmation"
  | "success"
  | "error"
  | "warning"
  | "form"
  | "selection";

export type BotActionIcon =
  | "add_influencer"
  | "add_reel"
  | "create_campaign"
  | "help";

export interface BotAction {
  id: string;
  label: string;
  command?: BotCommandName;
  value?: string;
  icon?: BotActionIcon;
  span?: 1 | 2;
  variant?: "primary" | "secondary" | "danger";
}

export interface BotSelectionOption {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  value: string;
  active?: boolean;
}

export interface BotFormFieldOption {
  label: string;
  value: string;
}

export interface BotFormField {
  name: string;
  label: string;
  placeholder?: string;
  type?: "text" | "url" | "number" | "date" | "select";
  required?: boolean;
  defaultValue?: string;
  options?: BotFormFieldOption[];
}

export interface BotInfluencerCard {
  id: string;
  name: string;
  handle: string;
  followers: number | null;
  city: string | null;
  engagementRate: number | null;
}

export interface BotCampaignCard {
  id: string;
  name: string;
  brand: string;
  status: string;
  influencerCount: number;
  startDate: string | null;
  endDate: string | null;
}

export interface BotMessage {
  id: string;
  sender: "user" | "bot";
  kind: BotMessageKind;
  stepState?: BotWorkflowState;
  title?: string;
  text: string;
  timestamp: string;
  actions?: BotAction[];
  actionLayout?: "inline" | "grid";
  selection?: {
    title: string;
    searchable?: boolean;
    layout?: "list" | "grid";
    options: BotSelectionOption[];
  };
  form?: {
    id?: string;
    title: string;
    submitLabel: string;
    fields: BotFormField[];
  };
  influencerCards?: BotInfluencerCard[];
  campaignCards?: BotCampaignCard[];
}

export interface BotHistoryEntry {
  activeWorkflow: BotWorkflowName | null;
  fsmState: BotWorkflowState;
  pendingData: Record<string, unknown>;
}

export interface BotConversationState {
  activeWorkflow?: BotWorkflowName | null;
  fsmState: BotWorkflowState;
  activeCommand: BotCommandName | null;
  pendingData?: Record<string, unknown>;
  historyStack: Array<{
    fsmState: BotWorkflowState;
    activeCommand: BotCommandName | null;
    activeWorkflow?: BotWorkflowName | null;
    pendingData?: Record<string, unknown>;
  }>;
}

export interface BotPersistedSession {
  activeWorkflow: BotWorkflowName | null;
  currentState: BotWorkflowState;
  pendingData: Record<string, unknown>;
  history: BotHistoryEntry[];
  messages: BotMessage[];
  lastActivityAt: string;
}

export interface BotRuntimeContext {
  userName: string;
  activeWorkspace: { id: string; name: string };
  workspaces: Array<{ id: string; name: string; role?: string }>;
}
