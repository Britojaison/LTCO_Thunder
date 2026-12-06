type FinancialHighlights = {
  costToClient: string;
  costToAgency: string;
  profit: string;
  profitPercent: string;
};

type StageHighlight = { key: string; label: string; count: number };

export function CampaignDetailHighlights({ financials, stages, note }: {
  financials: FinancialHighlights;
  stages: StageHighlight[];
  note?: string;
}) {
  const cards = [
    {
      label: "Cost to client",
      value: financials.costToClient,
      accentClass: "border-[#09606D]/25 bg-gradient-to-b from-[#D2ECF2]/35 to-white/95",
      badgeClass: "bg-[#09606D]/10 text-[#075057]",
    },
    {
      label: "Cost to agency",
      value: financials.costToAgency,
      accentClass: "border-slate-200/80 bg-white/95",
      badgeClass: "bg-amber-500/10 text-amber-700",
    },
    {
      label: "Profit",
      value: financials.profit,
      accentClass: "border-slate-200/80 bg-white/95",
      badgeClass: "bg-amber-500/10 text-amber-700",
    },
    {
      label: "Profit %",
      value: financials.profitPercent,
      accentClass: "border-slate-200/80 bg-white/95",
      badgeClass: "bg-[#ff5a1f]/10 text-[#ff5a1f]",
    },
  ].map((item) => ({
    ...item,
    isMissing: !item.value || item.value === "—" || /not entered|payouts missing/i.test(item.value),
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((item) => (
          <div
            key={item.label}
            className={`rounded-3xl border p-5 shadow-[0_10px_28px_rgba(15,23,42,0.05)] transition ${item.accentClass}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">{item.label}</span>
              <span className={`h-2 w-2 rounded-full ${item.badgeClass}`} aria-hidden="true" />
            </div>
            <div className="mt-3">
              {item.isMissing ? (
                <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${item.badgeClass}`}>
                  {item.value || "Not entered"}
                </span>
              ) : (
                <p className="text-xl font-bold tracking-tight tabular-nums text-slate-900">{item.value}</p>
              )}
            </div>
          </div>
        ))}
      </div>

      {note && <p className="-mt-4 text-xs text-[#c2410c]">{note}</p>}

      <section className="rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-[0_10px_28px_rgba(15,23,42,0.05)]">
        <p className="mb-3.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">Influencers by stage</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-9">
          {stages.map((stage) => {
            const isActive = stage.count > 0;
            return (
              <div
                key={stage.key}
                className={`flex flex-col items-center justify-center rounded-2xl border px-3 py-3 text-center transition ${
                  isActive
                    ? "border-[#ff5a1f]/45 bg-[#ff5a1f]/[0.07] shadow-[0_6px_18px_rgba(255,90,31,0.12)]"
                    : "border-slate-200/70 bg-slate-50/70 text-slate-400"
                }`}
              >
                <span className={`text-base font-bold tabular-nums ${isActive ? "text-[#ff5a1f]" : "text-slate-400"}`}>
                  {stage.count}
                </span>
                <span className={`mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium ${isActive ? "text-slate-800" : "text-slate-400"}`}>
                  {isActive && <span className="h-1.5 w-1.5 rounded-full bg-[#ff5a1f]" aria-hidden="true" />}
                  {stage.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
