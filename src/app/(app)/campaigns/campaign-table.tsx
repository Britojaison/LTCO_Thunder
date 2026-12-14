import Link from "next/link";
import type { listCampaigns } from "@/lib/services/campaigns";
import { isCampaignAwaitingClosure, StatusBadge } from "./status-badge";
import { dateIN, inr } from "@/lib/format";

type Row = Awaited<ReturnType<typeof listCampaigns>>[number];

export function CampaignTable({ campaigns, showBrand = true, today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) }: {
  campaigns: Row[]; showBrand?: boolean; today?: string;
}) {
  const total = campaigns.reduce(
    (t, c) => ({ client: t.client + c.fin.cost_to_client, agency: t.agency + c.fin.cost_to_agency, profit: t.profit + c.fin.profit, n: t.n + c.fin.influencer_count, missing: t.missing + c.fin.missing_payout }),
    { client: 0, agency: 0, profit: 0, n: 0, missing: 0 },
  );
  const pct = total.client > 0 ? `${((total.profit / total.client) * 100).toFixed(1)}%` : "–";
  return (
    <div className="glass-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-white/10 bg-white/[0.04] text-left text-xs text-zinc-400">
          <tr>
            <th className="p-2">Campaign</th>
            {showBrand && <th className="p-2">Brand</th>}
            <th className="p-2">POC</th>
            <th className="p-2">Status</th>
            <th className="p-2">Dates</th>
            <th className="p-2 text-right">Influencers</th>
            <th className="p-2 text-right">Cost to client</th>
            <th className="p-2 text-right">Cost to agency</th>
            <th className="p-2 text-right">Profit</th>
            <th className="p-2 text-right">Profit %</th>
            <th className="p-2 text-right">Report</th>
          </tr>
        </thead>
        <tbody>
          {campaigns.map((c) => (
            <tr key={c.id} className="border-b border-white/10 hover:bg-white/[0.04]">
              <td className="p-2"><Link href={`/campaigns/${c.id}`} className="font-medium text-zinc-100 hover:text-[#FA7929]">{c.name}</Link></td>
              {showBrand && <td className="p-2 text-zinc-300"><Link href={`/brands/${c.brand_id}`} className="hover:text-[#FA7929]">{c.brand}</Link></td>}
              <td className="whitespace-nowrap p-2 text-zinc-300">{c.poc ?? <span className="text-amber-300">Not set</span>}</td>
              <td className="p-2"><StatusBadge status={c.status} ended={isCampaignAwaitingClosure(c.status, c.end_date, today)} /></td>
              <td className="whitespace-nowrap p-2 text-zinc-300">{c.start_date ? `${dateIN(c.start_date)} – ${dateIN(c.end_date)}` : "–"}</td>
              <td className="p-2 text-right tabular-nums text-zinc-200">{c.fin.influencer_count}</td>
              <td className="p-2 text-right tabular-nums text-zinc-200">{inr(c.fin.cost_to_client)}</td>
              <td className="p-2 text-right tabular-nums text-zinc-200">{inr(c.fin.cost_to_agency)}</td>
              {c.fin.influencer_count > 0 && c.fin.missing_payout === c.fin.influencer_count ? (
                <td colSpan={2} className="p-2 text-right text-xs text-amber-300">Payouts missing</td>
              ) : (
                <>
                  <td className={`p-2 text-right tabular-nums ${c.fin.profit < 0 ? "text-red-300" : "text-zinc-200"}`}>
                    {inr(c.fin.profit)}
                    {c.fin.missing_payout > 0 && (
                      <div className="text-[11px] text-amber-300">partial · {c.fin.influencer_count - c.fin.missing_payout} of {c.fin.influencer_count} payouts</div>
                    )}
                  </td>
                  <td className="p-2 text-right tabular-nums text-zinc-200">{c.fin.profit_pct === null ? "–" : `${c.fin.profit_pct}%`}</td>
                </>
              )}
              <td className="whitespace-nowrap p-2 text-right">
                <Link href={`/campaigns/${c.id}/report`} className="rounded-full border border-[#FA7929] px-3 py-1 text-xs font-medium text-[#FA7929] transition hover:bg-[#FA7929] hover:text-white">
                  Client report
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
        {campaigns.length > 1 && (
          <tfoot className="bg-white/[0.04] font-medium text-zinc-100">
            <tr>
              <td className="p-2" colSpan={showBrand ? 5 : 4}>Total</td>
              <td className="p-2 text-right tabular-nums">{total.n}</td>
              <td className="p-2 text-right tabular-nums">{inr(total.client)}</td>
              <td className="p-2 text-right tabular-nums">{inr(total.agency)}</td>
              <td className={`p-2 text-right tabular-nums ${total.profit < 0 ? "text-red-300" : ""}`}>
                {inr(total.profit)}
                {total.missing > 0 && <div className="text-[11px] font-normal text-amber-300">partial · {total.missing} payout{total.missing > 1 ? "s" : ""} missing</div>}
              </td>
              <td className="p-2 text-right tabular-nums">{pct}</td>
              <td className="p-2" />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
