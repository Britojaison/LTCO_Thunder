import Link from "next/link";

export function CampaignTabs({
  id,
  active,
  compact = false,
}: {
  id: string;
  active: "overview" | "pipeline" | "table" | "performance" | "report";
  compact?: boolean;
}) {
  const tabs = [
    ["overview", "Overview", `/campaigns/${id}`],
    ["pipeline", "Pipeline", `/campaigns/${id}/pipeline`],
    ["table", "Table", `/campaigns/${id}/deals`],
    ["performance", "Performance", `/campaigns/${id}/performance`],
    ...(!compact ? ([["report", "Client report", `/campaigns/${id}/report`]] as const) : []),
  ] as const;
  return (
    <nav className={`flex flex-wrap items-center gap-6 ${compact ? "" : "border-b border-white/10"}`}>
      {tabs.map(([key, label, href]) => (
        <Link key={key} href={href}
          className={`border-b-2 pb-1.5 text-sm transition ${
            compact ? "" : "-mb-px pt-2"
          } ${
            key === active
              ? "border-zinc-100 font-normal text-zinc-100"
              : "border-transparent text-zinc-400 hover:text-zinc-100"
          }`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
