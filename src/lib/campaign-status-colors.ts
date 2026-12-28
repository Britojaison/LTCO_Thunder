export type CampaignStatusVisualKey =
  | "live"
  | "planning"
  | "pending_closure"
  | "completed"
  | "archived"
  | "cancelled"
  | "dropped";

export const CAMPAIGN_STATUS_COLORS: Record<
  CampaignStatusVisualKey,
  { color: string; bg: string; label: string }
> = {
  live: { color: "#16A34A", bg: "#DCFCE7", label: "Live" },
  planning: { color: "#2563EB", bg: "#DBEAFE", label: "Planning" },
  pending_closure: { color: "#D97706", bg: "#FEF3C7", label: "Ended" },
  completed: { color: "#64748B", bg: "#F1F5F9", label: "Completed" },
  archived: { color: "#DC2626", bg: "#FEE2E2", label: "Archived" },
  cancelled: { color: "#DC2626", bg: "#FEE2E2", label: "Cancelled" },
  dropped: { color: "#DC2626", bg: "#FEE2E2", label: "Dropped" },
};

export function getCampaignStatusStyle(
  status: string,
  awaitingClosure = false,
): { color: string; bg: string; label: string } {
  if (awaitingClosure) return CAMPAIGN_STATUS_COLORS.pending_closure;
  return (
    CAMPAIGN_STATUS_COLORS[status as CampaignStatusVisualKey] ??
    CAMPAIGN_STATUS_COLORS.completed
  );
}
