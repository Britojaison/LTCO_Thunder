import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign } from "@/lib/services/campaigns";
import { campaignPerformance, listDueSnapshots } from "@/lib/services/posts";
import { derive, sumMetrics, type Metrics } from "@/lib/services/metrics";
import { ServiceError } from "@/lib/services/errors";
import { btnPrimary, Card } from "@/components/ui";
import { DueSnapshots } from "@/components/due-snapshots";
import { RefreshPostsButton } from "@/components/instagram";
import { compact, inr } from "@/lib/format";
import { CampaignTabs } from "../../campaign-tabs";

export const metadata = { title: "Performance" };

export default function PerformancePage({ params, searchParams }: PageProps<"/campaigns/[id]/performance">) {
  return <ThunderLoadingBoundary><Perf params={params} searchParams={searchParams} /></ThunderLoadingBoundary>;
}

const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : compact(v));
const money2 = (v: number | null) => (v === null ? "–" : `₹${v}`);

async function Perf({ params, searchParams }: { params: PageProps<"/campaigns/[id]/performance">["params"]; searchParams: PageProps<"/campaigns/[id]/performance">["searchParams"] }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const basis = sp.basis === "payout" ? "payout" : "client";
  const { db, workspace } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  const [rows, due] = await Promise.all([campaignPerformance(db, workspace.id, id), listDueSnapshots(db, workspace.id, { campaignId: id })]);

  const lines = rows.map(({ deal, posts }) => {
    const m = sumMetrics(posts.map((p) => p.latest).filter(Boolean) as Metrics[]);
    const price = basis === "payout" ? deal.payout : deal.client_price;
    return { deal, posts, m, d: derive(m, price), price };
  });
  const withData = lines.filter((l) => l.posts.some((p) => p.latest));
  const total = sumMetrics(withData.map((l) => l.m));
  const totalPrice = withData.reduce((t, l) => t + (l.price ?? 0), 0);
  const td = derive(total, totalPrice || null);
  const cols = ["views", "likes", "comments", "shares", "saves", "reposts", "reach"] as const;

  return (
    <section className="space-y-6">
      {/* Row 1: Export CSV + Refresh posts (left) · Campaign title (center) · Brand (right) */}
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3 md:items-end">
        <div className="flex flex-wrap items-center gap-3 md:justify-self-start">
          <a href={`/campaigns/${id}/deals/export`} className={btnPrimary}>
            Export CSV
          </a>
          <RefreshPostsButton campaignId={id} label="Refresh posts" compact />
        </div>

        <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-zinc-100 sm:text-[36px] md:justify-self-center">
          {campaign.name}
        </h1>

        <div className="flex items-center gap-2.5 md:justify-self-end">
          <Link
            href={`/brands/${campaign.brand_id}`}
            className="text-sm font-medium leading-none text-zinc-200 transition hover:text-[#FA7929] sm:text-base"
          >
            {campaign.brand?.name}
          </Link>
        </div>
      </div>

      {/* Row 2: Tabs */}
      <CampaignTabs id={id} active="performance" compact />

      {/* Row 3: 5 KPI glass cards */}
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-5">
        {[
          ["Views", n(total.views)],
          ["Engagements", n(td.engagements)],
          ["Reach", n(total.reach)],
          ["Engagement rate", td.engagementRate === null ? "–" : `${td.engagementRate}%`],
          [`Cost per view (${basis === "payout" ? "payout" : "client"})`, money2(td.costPerView)],
        ].map(([label, value]) => (
          <div key={label} className="glass-card rounded-[20px] px-5 py-5">
            <dt className="text-xs font-normal text-zinc-400">{label}</dt>
            <dd className="kpi-number mt-1.5 tabular-nums text-zinc-100">{value}</dd>
          </div>
        ))}
      </dl>

      {/* Row 4: Costs based on segmented control */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="text-zinc-400">Costs based on:</span>
        <div className="inline-flex items-center rounded-xl border border-white/15 bg-white/[0.06] p-0.5 backdrop-blur-md">
          <Link
            href={`/campaigns/${id}/performance`}
            className={`rounded-[10px] px-3.5 py-1.5 text-xs transition ${
              basis === "client"
                ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-medium text-white shadow-[0_4px_12px_rgba(252,115,18,0.28),inset_0_1px_0_rgba(255,255,255,0.35)]"
                : "text-zinc-300 hover:text-white"
            }`}
          >
            Client cost
          </Link>
          <Link
            href={`/campaigns/${id}/performance?basis=payout`}
            className={`rounded-[10px] px-3.5 py-1.5 text-xs transition ${
              basis === "payout"
                ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-medium text-white shadow-[0_4px_12px_rgba(252,115,18,0.28),inset_0_1px_0_rgba(255,255,255,0.35)]"
                : "text-zinc-300 hover:text-white"
            }`}
          >
            Our cost
          </Link>
        </div>
      </div>

      {/* Row 5: Performance table + Snapshots due */}
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="glass-card overflow-x-auto rounded-[20px]">
          <table className="w-full text-sm text-zinc-200">
            <thead className="border-b border-white/10 bg-white/[0.04] text-left text-xs text-zinc-400">
              <tr>
                <th className="p-3">Influencer</th><th className="p-3 text-right">Posts</th>
                {cols.map((c) => <th key={c} className="p-3 text-right capitalize">{c}</th>)}
                <th className="p-3 text-right">ER</th><th className="p-3 text-right">₹/view</th><th className="p-3 text-right">₹/engagement</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(({ deal, posts, m, d, price }) => (
                <tr key={deal.id} className="border-b border-white/10">
                  <td className="p-3">
                    <Link href={`/campaigns/${id}/deals/${deal.id}`} className="font-medium text-[#FA7929] hover:underline">{deal.influencer?.name}</Link>
                    <div className="text-xs text-zinc-400">{[deal.product, price !== null ? inr(price) : "no price"].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="p-3 text-right tabular-nums">{posts.length || <span className="text-zinc-500">0</span>}</td>
                  {cols.map((c) => <td key={c} className="p-3 text-right tabular-nums">{n(m[c])}</td>)}
                  <td className="p-3 text-right tabular-nums">{d.engagementRate === null ? "–" : `${d.engagementRate}%`}</td>
                  <td className="p-3 text-right tabular-nums">{money2(d.costPerView)}</td>
                  <td className="p-3 text-right tabular-nums">{money2(d.costPerEngagement)}</td>
                </tr>
              ))}
            </tbody>
            {withData.length > 0 && (
              <tfoot className="bg-white/[0.04] font-medium text-zinc-100">
                <tr>
                  <td className="p-3">Total ({withData.length} with data)</td>
                  <td className="p-3 text-right tabular-nums">{lines.reduce((t, l) => t + l.posts.length, 0)}</td>
                  {cols.map((c) => <td key={c} className="p-3 text-right tabular-nums">{n(total[c])}</td>)}
                  <td className="p-3 text-right tabular-nums">{td.engagementRate === null ? "–" : `${td.engagementRate}%`}</td>
                  <td className="p-3 text-right tabular-nums">{money2(td.costPerView)}</td>
                  <td className="p-3 text-right tabular-nums">{money2(td.costPerEngagement)}</td>
                </tr>
              </tfoot>
            )}
          </table>
          {lines.length === 0 && <p className="p-4 text-sm text-zinc-400">No influencers in this campaign yet.</p>}
        </div>
        <DueSnapshots rows={due} showCampaign={false} />
      </div>
      <Card>
        <p className="text-xs text-zinc-400">
          Uses each post’s latest snapshot. Engagements = likes + comments + shares + saves + reposts. Engagement rate is per reach, or per views when reach
          isn’t entered. Totals and costs only count influencers who have numbers.
        </p>
      </Card>
    </section>
  );
}
