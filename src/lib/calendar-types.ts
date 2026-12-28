export type CalendarEventType =
  | "campaign_created"
  | "campaign_start"
  | "campaign_end"
  | "campaign_planning"
  | "live_campaign"
  | "pending_closure"
  | "todo"
  | "content_deadline"
  | "payment_due"
  | "completed";

export type CalendarFilterCategory =
  | "all"
  | "campaigns"
  | "campaign_start"
  | "campaign_end"
  | "planning"
  | "live"
  | "pending_closure"
  | "completed_campaigns"
  | "expected_payments"
  | "completed_payments"
  | "overdue_payments"
  | "todos"
  | "content_deadlines";

export const EVENT_TYPE_META: Record<
  CalendarEventType,
  { label: string; text: string; bg: string }
> = {
  campaign_created: { label: "Campaign created", text: "#475569", bg: "#F1F5F9" },
  campaign_start: { label: "Campaign start", text: "#15803D", bg: "#DCFCE7" },
  campaign_end: { label: "Campaign end", text: "#B91C1C", bg: "#FEE2E2" },
  campaign_planning: { label: "Campaign planning", text: "#2563EB", bg: "#DBEAFE" },
  live_campaign: { label: "Live campaign", text: "#7C3AED", bg: "#EDE9FE" },
  pending_closure: { label: "Pending closure / Review", text: "#D97706", bg: "#FEF3C7" },
  todo: { label: "To-do", text: "#C2410C", bg: "#FFEDD5" },
  content_deadline: { label: "Content deadline", text: "#0F766E", bg: "#CCFBF1" },
  payment_due: { label: "Payment due", text: "#A16207", bg: "#FEF3C7" },
  completed: { label: "Completed", text: "#64748B", bg: "#F1F5F9" },
};

export type CalendarEventSource =
  | "campaign"
  | "campaign_activity"
  | "deal_deliverable"
  | "deal_payment"
  | "calendar_item";

export type CalendarEvent = {
  id: string;
  workspaceId: string;
  source: CalendarEventSource;
  sourceId: string;
  relatedRecordId: string;
  type: CalendarEventType;
  categories: Array<Exclude<CalendarFilterCategory, "all">>;
  classification: "scheduled" | "actual";
  title: string;
  startDate: string;
  endDate: string;
  isSpan: boolean;
  dueTime: string | null;
  statusLabel: string;
  completed: boolean;
  overdue: boolean;
  priority: "low" | "medium" | "high" | null;
  notes: string | null;
  campaignId: string | null;
  campaignName: string | null;
  brandId: string | null;
  brandName: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  amount: number | null;
  href: string | null;
  itemType: "todo" | "planning" | "content_deadline" | "campaign_event" | null;
  itemStatus: "pending" | "in_progress" | "completed" | null;
};

export type CalendarPageData = {
  monthKey: string;
  rangeStart: string;
  rangeEnd: string;
  days: string[];
  today: string;
  events: CalendarEvent[];
  campaigns: Array<{ id: string; name: string; brandId: string | null; brandName: string | null }>;
  brands: Array<{ id: string; name: string }>;
  members: Array<{ userId: string; name: string }>;
  dealsForPayment: Array<{
    id: string;
    label: string;
    campaignId: string;
    paymentDueDate: string | null;
    paymentStatus: string;
  }>;
  canViewFinancials: boolean;
  canEdit: boolean;
  todoTableMissing: boolean;
};
