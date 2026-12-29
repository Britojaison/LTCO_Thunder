import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign } from "@/lib/services/campaigns";
import { campaignPerformance } from "@/lib/services/posts";
import { derive, getMetricDisplayAvailability, sumMetrics, type Metrics } from "@/lib/services/metrics";
import { ServiceError } from "@/lib/services/errors";
import { btnPrimary, Card } from "@/components/ui";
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
  const rows = await campaignPerformance(db, workspace.id, id);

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

        <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-[#18181B] sm:text-[36px] md:justify-self-center">
          {campaign.name}
        </h1>

        <div className="flex items-center gap-2.5 md:justify-self-end">
          <Link
            href={`/brands/${campaign.brand_id}`}
            className="text-sm font-medium leading-none text-[#18181B] transition hover:text-[#FA7929] sm:text-base"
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
            <dt className="text-xs font-normal text-[#64748B]">{label}</dt>
            <dd className="kpi-number mt-1.5 tabular-nums text-[#18181B]">{value}</dd>
          </div>
        ))}
      </dl>

      {/* Row 4: Costs based on segmented control */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="text-[#64748B]">Costs based on:</span>
        <div className="inline-flex items-center rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] p-0.5 backdrop-blur-md">
          <Link
            href={`/campaigns/${id}/performance`}
            className={`rounded-[10px] px-3.5 py-1.5 text-xs transition ${
              basis === "client"
                ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-medium text-white shadow-[0_4px_12px_rgba(252,115,18,0.28),inset_0_1px_0_rgba(255,255,255,0.35)]"
                : "text-[#475569] hover:text-[#18181B]"
            }`}
          >
            Client cost
          </Link>
          <Link
            href={`/campaigns/${id}/performance?basis=payout`}
            className={`rounded-[10px] px-3.5 py-1.5 text-xs transition ${
              basis === "payout"
                ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-medium text-white shadow-[0_4px_12px_rgba(252,115,18,0.28),inset_0_1px_0_rgba(255,255,255,0.35)]"
                : "text-[#475569] hover:text-[#18181B]"
            }`}
          >
            Our cost
          </Link>
        </div>
      </div>

      {/* Row 5: Performance table */}
      <div className="glass-card overflow-x-auto rounded-[20px]">
          <table className="w-full text-sm text-[#18181B]">
            <thead className="border-b border-[#E4E4E7] bg-[#F8F9FB] text-left text-xs text-[#64748B]">
              <tr>
                <th className="p-3">Influencer</th><th className="p-3 text-right">Posts</th>
                {cols.map((c) => <th key={c} className="p-3 text-right capitalize">{c}</th>)}
                <th className="p-3 text-right">ER</th><th className="p-3 text-right">₹/view</th><th className="p-3 text-right">₹/engagement</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(({ deal, posts, m, d, price }) => (
                <tr key={deal.id} className="border-b border-[#E4E4E7]">
                  <td className="p-3">
                    <Link href={`/campaigns/${id}/deals/${deal.id}`} className="font-medium text-[#FA7929] hover:underline">{deal.influencer?.name}</Link>
                    <div className="text-xs text-[#64748B]">{[deal.product, price !== null ? inr(price) : "no price"].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="p-3 text-right tabular-nums">{posts.length || <span className="text-zinc-500">0</span>}</td>
                  {cols.map((c) => {
                    const hasSnap = posts.some((p) => Boolean(p.latest));
                    const avail = getMetricDisplayAvailability(c, m, { hasSnapshot: hasSnap });
                    return (
                      <td key={c} title={avail.label} className="p-3 text-right tabular-nums">
                        {avail.state === "hidden" ? (
                          <span className="text-xs text-[#64748B]">Hidden</span>
                        ) : (
                          n(m[c])
                        )}
                      </td>
                    );
                  })}
                  <td
                    className="p-3 text-right tabular-nums"
                    title={d.isPartialEr ? "Partial: calculated without missing/hidden likes" : undefined}
                  >
                    {d.engagementRate === null ? "–" : `${d.engagementRate}%`}
                    {d.isPartialEr && <span className="ml-0.5 text-[10px] text-amber-700">*</span>}
                  </td>
                  <td className="p-3 text-right tabular-nums">{money2(d.costPerView)}</td>
                  <td
                    className="p-3 text-right tabular-nums"
                    title={d.isPartialCpe ? "Partial: calculated without missing/hidden likes" : undefined}
                  >
                    {money2(d.costPerEngagement)}
                    {d.isPartialCpe && <span className="ml-0.5 text-[10px] text-amber-700">*</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            {withData.length > 0 && (
              <tfoot className="bg-[#F8F9FB] font-medium text-[#18181B]">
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
          {lines.length === 0 && <p className="p-4 text-sm text-[#64748B]">No influencers in this campaign yet.</p>}
      </div>
      <Card>
        <p className="text-xs text-[#64748B]">
          Uses each post’s latest available metrics. Engagements = likes + comments + shares + saves + reposts. Engagement rate is per reach, or per views when reach
          isn’t entered. Totals and costs only count influencers who have numbers.
        </p>
      </Card>
    </section>
  );
}
