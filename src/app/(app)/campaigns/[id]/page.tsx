import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign, campaignOverview, campaignActivity, memberName } from "@/lib/services/campaigns";
import { campaignPerformance } from "@/lib/services/posts";
import { sumMetrics, type Metrics } from "@/lib/services/metrics";
import { listMembers } from "@/lib/services/team";
import { signedUrls } from "@/lib/services/storage";
import { ServiceError } from "@/lib/services/errors";
import { btnPrimary, btnSecondary, Card, pillControlCls, pillSelectCls } from "@/components/ui";
import { MoneyCards } from "@/components/money";
import { cap, compact, dateIN, dateTimeIN, inr } from "@/lib/format";
import { CampaignTabs } from "../campaign-tabs";
import { brandProducts } from "@/lib/services/deals";
import { QuickAdd } from "../quick-add";
import { setPocAction, setStatusAction } from "../actions";
import { AutoSubmitSelect, SelectChevron } from "./auto-submit-select";

export const metadata = { title: "Campaign" };

export default function CampaignPage({ params }: PageProps<"/campaigns/[id]">) {
  return <ThunderLoadingBoundary><Overview params={params} /></ThunderLoadingBoundary>;
}

async function Overview({ params }: { params: PageProps<"/campaigns/[id]">["params"] }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  const [ov, urls, team, activity, perfRows] = await Promise.all([
    campaignOverview(db, workspace.id, id), signedUrls(db, [campaign.brand?.logo_path]),
    listMembers(db, workspace.id), campaignActivity(db, workspace.id, id),
    campaignPerformance(db, workspace.id, id),
  ]);
  const metricsByDeal = new Map<string, { views: number; likes: number }>();
  let totalViews = 0;
  let totalLikes = 0;
  for (const row of perfRows) {
    const m = sumMetrics(row.posts.map((p) => p.latest).filter(Boolean) as Metrics[]);
    const v = m.views ?? 0;
    const l = m.likes ?? 0;
    metricsByDeal.set(row.deal.id, { views: v, likes: l });
    totalViews += v;
    totalLikes += l;
  }
  const logo = campaign.brand?.logo_path ? urls[campaign.brand.logo_path] : undefined;
  const findHref = `/influencers?competitor_brand_id=${campaign.brand_id}&competitor_days=90`;

  const products = await brandProducts(db, workspace.id, campaign.brand_id);
  return (
    <section className="space-y-6">
      {/* Row 1: Action pills (left) · Campaign title (center) · Brand (right) */}
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3 md:items-end">
        <div className="flex flex-wrap items-center gap-3 md:justify-self-start">
          <Link href={`/campaigns/${id}/add`} className={btnPrimary}>
            Add influencer
          </Link>
          <Link href={`/campaigns/${id}/report`} className={btnSecondary}>
            Client report
          </Link>
        </div>

        <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-zinc-100 sm:text-[36px] md:justify-self-center">
          {campaign.name}
        </h1>

        <div className="flex items-center gap-2.5 md:justify-self-end">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-7 w-7 rounded-lg border border-white/15 bg-white/5 object-contain" />
          )}
          <Link
            href={`/brands/${campaign.brand_id}`}
            className="text-sm font-medium leading-none text-zinc-200 transition hover:text-[#FA7929] sm:text-base"
          >
            {campaign.brand?.name}
          </Link>
        </div>
      </div>

      {/* Row 2: Tabs (left) · Owner / Status / Edit pills (right) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CampaignTabs id={id} active="overview" compact />

        <div className="flex flex-wrap items-center gap-2.5 whitespace-nowrap">
          <form action={setPocAction.bind(null, id)} className="flex items-center gap-2.5">
            <label htmlFor="poc" className="text-xs font-normal text-zinc-400">Owner</label>
            <div className="relative">
              <AutoSubmitSelect key={campaign.poc_id ?? ""} id="poc" name="poc_id" defaultValue={campaign.poc_id ?? ""} className={pillSelectCls}>
                <option value="">Not set</option>
                {team.map((m) => <option key={m.user_id} value={m.user_id}>{memberName(m)}</option>)}
              </AutoSubmitSelect>
              <SelectChevron />
            </div>
          </form>

          <form action={setStatusAction.bind(null, id)} className="flex items-center">
            <div className="relative">
              <AutoSubmitSelect key={campaign.status} name="status" aria-label="Campaign status" defaultValue={campaign.status} className={pillSelectCls}>
                <option value="planning">Planning</option>
                <option value="live">Live</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </AutoSubmitSelect>
              <SelectChevron />
            </div>
          </form>

          <Link href={`/campaigns/${id}/edit`} className={`${pillControlCls} inline-flex items-center gap-1.5`}>
            <span>Edit</span>
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5 text-zinc-300">
              <path
                d="M11.333 2a1.886 1.886 0 0 1 2.667 2.667L5.333 13.333 2 14l.667-3.333L11.333 2Z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
        </div>
      </div>

      {/* Row 3: Quick add button */}
      <div>
        <QuickAdd products={products} campaignId={id} defaultOpen={ov.deals.length === 0} />
      </div>

      {/* Row 4: 4 KPI glass cards */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="glass-card rounded-[20px] p-5">
          <dt className="text-xs text-zinc-400">Cost to client</dt>
          <dd className="kpi-number mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{inr(ov.fin.cost_to_client)}</dd>
        </div>
        <div className="glass-card rounded-[20px] p-5">
          <dt className="text-xs text-zinc-400">Cost to agency</dt>
          <dd className="kpi-number mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{ov.fin.cost_to_agency ? inr(ov.fin.cost_to_agency) : "NOT ENTERED"}</dd>
        </div>
        <div className="glass-card rounded-[20px] p-5">
          <dt className="text-xs text-zinc-400">Cumulative views</dt>
          <dd className="kpi-number mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{totalViews > 0 ? compact(totalViews) : "–"}</dd>
        </div>
        <div className="glass-card rounded-[20px] p-5">
          <dt className="text-xs text-zinc-400">Cumulative likes</dt>
          <dd className="kpi-number mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{totalLikes > 0 ? compact(totalLikes) : "–"}</dd>
        </div>
      </dl>

      {/* Row 5: Full-width horizontal stage breakdown */}
      <div className="glass-card rounded-[20px] p-6">
        <h2 className="text-sm font-normal text-zinc-200">Influencers by stage</h2>
        <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-5 text-center sm:grid-cols-4 lg:grid-cols-8">
          {ov.stages.map((s) => (
            <div key={s.id} className="flex flex-col items-center">
              <div className={`kpi-number tabular-nums ${s.count ? "text-zinc-100" : "text-zinc-200/85"}`}>{s.count}</div>
              <div className={`mt-1 text-xs ${s.count ? "text-zinc-400" : "text-zinc-500"}`}>{s.name}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Influencers" className="lg:col-span-2">
          {ov.deals.length === 0 ? (
            <p className="text-sm text-zinc-400">
              No influencers yet. <Link href={`/campaigns/${id}/add`} className="text-[#FA7929] underline">Add influencers from your databank</Link>, or use the full <Link href={findHref} className="text-[#FA7929] underline">influencer search</Link>.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-sm">
                  <thead className="border-b border-white/10 bg-white/[0.04] text-left text-xs text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Influencer</th>
                      <th className="px-3 py-2.5 font-medium">Stage</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Cost to client</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Cost to agency</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Views</th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Likes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ov.deals.map((d) => (
                      <tr key={d.id} className={`border-t border-white/10 first:border-t-0 ${d.dropped ? "text-zinc-500 line-through" : "text-zinc-200"}`}>
                        <td className="px-4 py-2.5">
                          <Link href={`/campaigns/${id}/deals/${d.id}`} className="font-medium text-[#FA7929] underline decoration-[#FA7929]/40 underline-offset-2 hover:decoration-[#FA7929]">{d.influencer?.name ?? "–"}</Link>
                          <span className="ml-1.5 text-xs text-zinc-400">{d.influencer ? `@${d.influencer.handle} · ${compact(d.influencer.followers)}` : ""}</span>
                          {d.product && <span className="ml-1.5 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] text-zinc-200">{d.product}</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-zinc-300">{d.stage}</td>
                        {d.client_price === null && d.payout === null ? (
                          <td colSpan={2} className="whitespace-nowrap px-3 py-2.5 text-right">
                            <Link href={`/campaigns/${id}/deals/${d.id}`} className="text-xs font-medium text-[#FA7929] hover:underline">Set price →</Link>
                          </td>
                        ) : (
                          <>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(d.client_price)}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(d.payout)}</td>
                          </>
                        )}
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(d.margin)}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{d.margin_pct === null ? "–" : `${d.margin_pct}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-zinc-500">Click an influencer’s name to open their deal: price, payout, contract, contact log and payment. Use the Pipeline tab to move them through stages.</p>
            </div>
          )}
        </Card>
        <Card title="Details">
          <dl className="space-y-3 text-sm text-zinc-200">
            <div><dt className="text-xs text-zinc-400">Dates</dt><dd>{campaign.start_date ? `${dateIN(campaign.start_date)} – ${dateIN(campaign.end_date)}` : "No dates set"}</dd></div>
            <div><dt className="text-xs text-zinc-400">Objective</dt><dd>{campaign.objective || "–"}</dd></div>
            <div>
              <dt className="text-xs text-zinc-400">Deliverables required</dt>
              <dd>{campaign.deliverables.length ? campaign.deliverables.map((d) => `${d.count} ${cap(d.format)}${d.count > 1 ? "s" : ""}`).join(", ") : "–"}</dd>
            </div>
            <div><dt className="text-xs text-zinc-400">Brief</dt><dd className="whitespace-pre-line">{campaign.brief || "–"}</dd></div>
          </dl>
        </Card>
      </div>

      <Card title="Activity">
        {activity.length === 0 ? (
          <p className="text-sm text-zinc-400">No activity recorded yet.</p>
        ) : (
          <ol className="space-y-2 text-sm text-zinc-300">
            {activity.map((a, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-32 shrink-0 text-xs tabular-nums text-zinc-500">{dateTimeIN(a.at)}</span>
                <span><span className="font-medium text-zinc-100">{a.who}</span> {a.text}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </section>
  );
}
