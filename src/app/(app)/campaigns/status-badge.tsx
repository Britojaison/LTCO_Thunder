import { getCampaignStatusStyle } from "@/lib/campaign-status-colors";

export function isCampaignAwaitingClosure(
  status: "planning" | "live" | "completed" | "archived",
  endDate: string | null,
  today: string,
) {
  return status === "live" && endDate !== null && endDate < today;
}

export function StatusBadge({
  status,
  ended = false,
  className,
}: {
  status: "planning" | "live" | "completed" | "archived";
  ended?: boolean;
  className?: string;
}) {
  const style = getCampaignStatusStyle(status, ended);
  const badge = (
    <span
      style={{ backgroundColor: style.bg, color: style.color }}
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium leading-none"
    >
      {style.label}
    </span>
  );
  return className ? (
    <span className={className} data-status={ended ? "ended" : status}>
      {badge}
    </span>
  ) : (
    badge
  );
}
