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
    <nav className={`flex flex-wrap items-center gap-6 ${compact ? "" : "border-b border-white/10"}`}>
      {tabs.map(([key, label, href]) => (
        <Link key={key} href={href}
          className={`inline-flex items-center gap-1.5 border-b-2 pb-1.5 text-sm transition ${
            compact ? "" : "-mb-px pt-2"
          } ${
            key === active
              ? "border-zinc-100 font-normal text-zinc-100"
              : "border-transparent text-zinc-400 hover:text-zinc-100"
          }`}>
          <span>{label}</span>
          {key === "reels" && reelsCount !== undefined && (
            <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[11px] leading-none tabular-nums text-zinc-300">
              {reelsCount}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
