import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign, campaignOverview, campaignActivity, memberName } from "@/lib/services/campaigns";
import { listMembers } from "@/lib/services/team";
import { signedUrls } from "@/lib/services/storage";
import { ServiceError } from "@/lib/services/errors";
import { Card } from "@/components/ui";
import { CampaignDetailHighlights } from "@/components/money";
import { cap, compact, dateIN, dateTimeIN, inr } from "@/lib/format";
import { StatusBadge } from "../status-badge";
import { CampaignTabs } from "../campaign-tabs";
import { brandProducts } from "@/lib/services/deals";
import { QuickAdd } from "../quick-add";
import { setPocAction, setStatusAction } from "../actions";
import { AutoSubmitSelect } from "./auto-submit-select";

export const metadata = { title: "Campaign" };

const toolbarSelect = "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700";
const toolbarButton = "inline-flex h-9 items-center justify-center rounded-lg text-sm font-medium";
const toolbarSecondary = `${toolbarButton} border border-slate-200 bg-white px-3.5 text-slate-700 hover:bg-slate-50`;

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
  const [ov, urls, team, activity] = await Promise.all([
    campaignOverview(db, workspace.id, id), signedUrls(db, [campaign.brand?.logo_path]),
    listMembers(db, workspace.id), campaignActivity(db, workspace.id, id),
  ]);
  const logo = campaign.brand?.logo_path ? urls[campaign.brand.logo_path] : undefined;
  const findHref = `/influencers?competitor_brand_id=${campaign.brand_id}&competitor_days=90`;

  const products = await brandProducts(db, workspace.id, campaign.brand_id);
  const noPayouts = ov.fin.influencer_count > 0 && ov.fin.missing_payout === ov.fin.influencer_count;
  const incomplete = [
    ov.fin.missing_client_price ? `${ov.fin.missing_client_price} influencer${ov.fin.missing_client_price > 1 ? "s" : ""} without a client price` : "",
    ov.fin.missing_payout ? `${ov.fin.missing_payout} without a payout` : "",
  ].filter(Boolean);
  const financialNote = incomplete.length ? `Incomplete: ${incomplete.join(", ")}. Totals count those as ₹0.` : undefined;
  return (
    <section className="space-y-4">
      <Link href="/campaigns" className="text-sm text-zinc-500 hover:underline">← Campaigns</Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-12 w-12 rounded-md border border-zinc-200 object-contain" />
          )}
          <div>
            <Link href={`/brands/${campaign.brand_id}`} className="text-sm text-zinc-500 hover:underline">{campaign.brand?.name}</Link>
            <h1 className="flex items-center gap-2 text-2xl font-semibold">{campaign.name} <StatusBadge status={campaign.status} /></h1>
            <p className="text-sm text-zinc-500">
              {campaign.start_date ? `${dateIN(campaign.start_date)} – ${dateIN(campaign.end_date)}` : "No dates set"}
              {" · POC: "}{campaign.poc ? <span className="font-medium text-zinc-700">{campaign.poc}</span> : <span className="text-amber-700">not set</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 whitespace-nowrap">
          <form action={setPocAction.bind(null, id)} className="flex items-center gap-2.5">
            <label htmlFor="poc" className="inline-flex h-9 items-center text-xs font-medium text-slate-500">POC</label>
            <AutoSubmitSelect key={campaign.poc_id ?? ""} id="poc" name="poc_id" defaultValue={campaign.poc_id ?? ""} className={toolbarSelect}>
              <option value="">Not set</option>
              {team.map((m) => <option key={m.user_id} value={m.user_id}>{memberName(m)}</option>)}
            </AutoSubmitSelect>
          </form>
          <form action={setStatusAction.bind(null, id)} className="flex items-center gap-2.5">
            <AutoSubmitSelect key={campaign.status} name="status" aria-label="Campaign status" defaultValue={campaign.status} className={toolbarSelect}>
              <option value="planning">Planning</option><option value="live">Live</option>
              <option value="completed">Completed</option><option value="archived">Archived</option>
            </AutoSubmitSelect>
          </form>
          <Link href={`/campaigns/${id}/add`} className={`${toolbarButton} bg-[#ff5a1f] px-4 text-white hover:bg-[#e64a13]`}>Add influencers</Link>
          <Link href={`/campaigns/${id}/report`} className={toolbarSecondary}>Client report</Link>
          <Link href={`/campaigns/${id}/edit`} className={toolbarSecondary}>Edit</Link>
        </div>
      </div>

      <CampaignTabs id={id} active="overview" />
      <QuickAdd products={products} campaignId={id} defaultOpen={ov.deals.length === 0} />

      <CampaignDetailHighlights
        financials={{
          costToClient: inr(ov.fin.cost_to_client),
          costToAgency: noPayouts ? "Not entered" : inr(ov.fin.cost_to_agency),
          profit: noPayouts ? "Payouts missing" : inr(ov.fin.profit),
          profitPercent: noPayouts || ov.fin.profit_pct === null ? "—" : `${ov.fin.profit_pct}%`,
        }}
        stages={ov.stages.map((stage) => ({ key: stage.id, label: stage.name, count: stage.count }))}
        note={financialNote}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Influencers" className="lg:col-span-2">
          {ov.deals.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No influencers yet. <Link href={`/campaigns/${id}/add`} className="underline">Add influencers from your databank</Link>, or use the full <Link href={findHref} className="underline">influencer search</Link>.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-zinc-500">
                  <tr><th className="py-1">Influencer</th><th>Stage</th><th className="text-right">Cost to client</th><th className="text-right">Cost to agency</th><th className="text-right">Profit</th><th className="text-right">Profit %</th></tr>
                </thead>
                <tbody>
                  {ov.deals.map((d) => (
                    <tr key={d.id} className={`border-t border-zinc-100 ${d.dropped ? "text-zinc-400 line-through" : ""}`}>
                      <td className="py-1.5">
                        <Link href={`/campaigns/${id}/deals/${d.id}`} className="font-medium text-blue-700 underline decoration-blue-200 underline-offset-2 hover:decoration-blue-700">{d.influencer?.name ?? "–"}</Link>
                        <span className="ml-1 text-xs text-zinc-400">{d.influencer ? `@${d.influencer.handle} · ${compact(d.influencer.followers)}` : ""}</span>
                        {d.product && <span className="ml-1 rounded bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-800">{d.product}</span>}
                      </td>
                      <td>{d.stage}</td>
                      {d.client_price === null && d.payout === null ? (
                        <td colSpan={2} className="text-right">
                          <Link href={`/campaigns/${id}/deals/${d.id}`} className="text-xs font-medium text-blue-700 hover:underline">Set price →</Link>
                        </td>
                      ) : (
                        <>
                          <td className="text-right tabular-nums">{inr(d.client_price)}</td>
                          <td className="text-right tabular-nums">{inr(d.payout)}</td>
                        </>
                      )}
                      <td className="text-right tabular-nums">{inr(d.margin)}</td>
                      <td className="text-right tabular-nums">{d.margin_pct === null ? "–" : `${d.margin_pct}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-zinc-400">Click an influencer’s name to open their deal: price, payout, contract, contact log and payment. Use the Pipeline tab to move them through stages.</p>
            </div>
          )}
        </Card>
        <Card title="Details">
          <dl className="space-y-2 text-sm">
            <div><dt className="text-xs text-zinc-500">Objective</dt><dd>{campaign.objective || "–"}</dd></div>
            <div>
              <dt className="text-xs text-zinc-500">Deliverables required</dt>
              <dd>{campaign.deliverables.length ? campaign.deliverables.map((d) => `${d.count} ${cap(d.format)}${d.count > 1 ? "s" : ""}`).join(", ") : "–"}</dd>
            </div>
            <div><dt className="text-xs text-zinc-500">Brief</dt><dd className="whitespace-pre-line">{campaign.brief || "–"}</dd></div>
          </dl>
        </Card>
      </div>

      <Card title="Activity">
        {activity.length === 0 ? (
          <p className="text-sm text-zinc-500">No activity recorded yet.</p>
        ) : (
          <ol className="space-y-1.5 text-sm">
            {activity.map((a, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-32 shrink-0 text-xs tabular-nums text-zinc-400">{dateTimeIN(a.at)}</span>
                <span><span className="font-medium">{a.who}</span> {a.text}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </section>
  );
}
