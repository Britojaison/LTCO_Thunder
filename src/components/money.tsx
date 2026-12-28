import type { Financials } from "@/lib/services/campaigns";
import { inr } from "@/lib/format";

/** Internal money summary. Never used in client reports. */
export function MoneyCards({ fin }: { fin: Financials }) {
  const noPayouts = fin.influencer_count > 0 && fin.missing_payout === fin.influencer_count;
  const tone = noPayouts ? "text-[#18181B]" : fin.profit < 0 ? "text-[#DC2626]" : "text-[#059669]";
  const items = [
    { label: "Cost to client", value: inr(fin.cost_to_client), cls: "text-[#18181B]" },
    { label: "Cost to agency", value: noPayouts ? "Not entered" : inr(fin.cost_to_agency), cls: "text-[#18181B]" },
    { label: fin.missing_payout && !noPayouts ? "Profit (partial)" : "Profit", value: noPayouts ? "Payouts missing" : inr(fin.profit), cls: tone },
    { label: fin.missing_payout && !noPayouts ? "Profit % (partial)" : "Profit %", value: noPayouts ? "—" : fin.profit_pct === null ? "—" : `${fin.profit_pct}%`, cls: tone },
  ];
  return (
    <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="glass-card rounded-[20px] px-5 py-6 text-center">
          <dt className="text-xs font-normal text-[#475569]">{i.label}</dt>
          <dd className={`mt-2 kpi-number uppercase tracking-wide tabular-nums ${i.cls}`}>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function profitText(fin: Financials) {
  return fin.profit_pct === null ? "–" : `${fin.profit_pct}%`;
}