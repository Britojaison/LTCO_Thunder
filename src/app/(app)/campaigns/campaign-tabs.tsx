import Link from "next/link";

export function CampaignTabs({
  id,
  active,
  compact = false,
  reelsCount,
}: {
  id: string;
  active: "overview" | "pipeline" | "table" | "performance" | "reels" | "report";
  compact?: boolean;
  reelsCount?: number;
}) {
  const tabs = [
    ["overview", "Overview", `/campaigns/${id}`],
    ["pipeline", "Pipeline", `/campaigns/${id}/pipeline`],
    ["table", "Table", `/campaigns/${id}/deals`],
    ["performance", "Performance", `/campaigns/${id}/performance`],
    ["reels", "Reels", `/campaigns/${id}/reels`],
    ...(!compact ? ([["report", "Client report", `/campaigns/${id}/report`]] as const) : []),
  ] as const;
  return (
    <nav className={`flex flex-nowrap items-center gap-4 overflow-x-auto sm:flex-wrap sm:gap-6 sm:overflow-visible ${compact ? "" : "border-b border-[#E9E3D9]"}`}>
      {tabs.map(([key, label, href]) => (
        <Link key={key} href={href}
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 pb-2 text-sm font-medium transition-colors duration-200 ${
            compact ? "" : "-mb-px pt-2"
          } ${
            key === active
              ? "border-[#FF7A1A] text-[#FF7A1A]"
              : "border-transparent text-[#6B7280] hover:text-[#1C1917]"
          }`}>
          <span>{label}</span>
          {key === "reels" && reelsCount !== undefined && (
            <span className="rounded-full bg-[#F4F4F5] px-1.5 py-0.5 text-[11px] leading-none tabular-nums text-[#475569]">
              {reelsCount}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
