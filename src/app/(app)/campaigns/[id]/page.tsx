import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign, campaignOverview, campaignActivity, memberName } from "@/lib/services/campaigns";
import { recordRecentView } from "@/lib/services/productivity";
import { DuplicateCampaignButton } from "../campaign-card-menu";
import { campaignPerformance } from "@/lib/services/posts";
import { sumMetrics, type Metrics } from "@/lib/services/metrics";
import { listMembers } from "@/lib/services/team";
import { signedUrls } from "@/lib/services/storage";
import { ServiceError } from "@/lib/services/errors";
import { btnPrimary, btnSecondary, pillControlCls, pillSelectCls } from "@/components/ui";
import { cap, dateIN, inr } from "@/lib/format";
import { CampaignTabs } from "../campaign-tabs";
import { brandProducts } from "@/lib/services/deals";
import { QuickAdd } from "../quick-add";
import { CampaignInfluencersTable } from "./campaign-influencers-table";
import { CampaignActivityCard } from "./campaign-activity-card";
import { setPocAction, setStatusAction } from "../actions";
import { AutoSubmitSelect, SelectChevron } from "./auto-submit-select";
import { SetReminderButton } from "@/components/reminders/set-reminder-button";
import { MobileCampaignActionsBar } from "./mobile-campaign-overview";

export const metadata = { title: "Campaign" };

const SOFT_IVORY_CARD =
  "rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-none";

const STATUS_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  planning: { label: "Planning", cls: "border-[#E4DCCD] bg-white text-[#6B7280]" },
  live: { label: "Live", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  completed: { label: "Completed", cls: "border-sky-200 bg-sky-50 text-sky-700" },
  archived: { label: "Archived", cls: "border-[#E4DCCD] bg-[#F5F1E8] text-[#6B7280]" },
};

function stageBarColor(name: string): string {
  const lower = name.toLowerCase();
  if (lower === "shortlisted") return "#94A3B8";
  if (lower === "contacted") return "#F59E0B";
  if (lower === "confirmed") return "#3B82F6";
  if (lower === "content review") return "#8B5CF6";
  if (lower === "posted") return "#FF7A1A";
  if (lower === "data collected") return "#14B8A6";
  if (lower === "dropped") return "#E11D48";
  if (lower === "paid") return "#047857";
  return "#6B7280";
}

export default function CampaignPage({ params }: PageProps<"/campaigns/[id]">) {
  return <ThunderLoadingBoundary><Overview params={params} /></ThunderLoadingBoundary>;
}

async function Overview({ params }: { params: PageProps<"/campaigns/[id]">["params"] }) {
  const { id } = await params;
  const { db, workspace, user } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  void recordRecentView(db, workspace.id, user.id, "campaign", id).catch(() => undefined);
  const [ov, urls, team, activity] = await Promise.all([
    campaignOverview(db, workspace.id, id),
    signedUrls(db, [campaign.brand?.logo_path]),
    listMembers(db, workspace.id),
    campaignActivity(db, workspace.id, id),
  ]);
  const logo = campaign.brand?.logo_path ? urls[campaign.brand.logo_path] : undefined;
  const findHref = `/influencers?competitor_brand_id=${campaign.brand_id}&competitor_days=90`;
  const products = await brandProducts(db, workspace.id, campaign.brand_id);

  const statusMeta = STATUS_BADGE_MAP[campaign.status] ?? {
    label: cap(campaign.status),
    cls: "border-[#E4DCCD] bg-white text-[#6B7280]",
  };
  const dateLabel = campaign.start_date
    ? `${dateIN(campaign.start_date)} – ${dateIN(campaign.end_date)}`
    : campaign.end_date
      ? `Ends ${dateIN(campaign.end_date)}`
      : "No dates set";

  const fin = ov.fin;
  const noPayouts = fin.influencer_count > 0 && fin.missing_payout === fin.influencer_count;
  const partialPayouts = fin.missing_payout > 0 && !noPayouts;
  const totalStageCount = ov.stages.reduce((sum, s) => sum + s.count, 0);

  return (
    <section className="space-y-4 md:space-y-6">
      {/* Mobile Header (< 768px) — uses default MobileBackButton in AppHeader */}
      <header className="space-y-3 md:hidden">
        <div className="space-y-1.5">
          <h1 className="break-words text-[22px] font-bold leading-tight tracking-tight text-[#1C1917]">
            {campaign.name}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6B7280]">
            <Link
              href={`/brands/${campaign.brand_id}`}
              className="inline-flex items-center gap-1.5 font-medium text-[#1C1917]"
            >
              {logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logo}
                  alt=""
                  className="h-4 w-4 rounded border border-[#E5E7EB] bg-white object-contain"
                />
              )}
              <span>{campaign.brand?.name}</span>
            </Link>
            <span aria-hidden="true">·</span>
            <span>{dateLabel}</span>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.cls}`}
            >
              {statusMeta.label}
            </span>
          </div>
        </div>

        <MobileCampaignActionsBar
          campaignId={id}
          campaignName={campaign.name}
          products={products}
        />

        <div className="grid grid-cols-2 gap-2">
          <form action={setPocAction.bind(null, id)} className="relative min-w-0">
            <AutoSubmitSelect
              key={`m-poc-${campaign.poc_id ?? ""}`}
              name="poc_id"
              aria-label="Campaign owner"
              defaultValue={campaign.poc_id ?? ""}
              className="min-h-[40px] w-full appearance-none rounded-xl border border-[#E5E7EB] bg-white pl-3 pr-8 text-xs font-medium text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
            >
              <option value="">Owner: Not set</option>
              {team.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  Owner: {memberName(m)}
                </option>
              ))}
            </AutoSubmitSelect>
            <SelectChevron />
          </form>

          <form action={setStatusAction.bind(null, id)} className="relative min-w-0">
            <AutoSubmitSelect
              key={`m-status-${campaign.status}`}
              name="status"
              aria-label="Campaign status"
              defaultValue={campaign.status}
              className="min-h-[40px] w-full appearance-none rounded-xl border border-[#E5E7EB] bg-white pl-3 pr-8 text-xs font-medium text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
            >
              <option value="planning">Planning</option>
              <option value="live">Live</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </AutoSubmitSelect>
            <SelectChevron />
          </form>
        </div>

        <div className="sticky top-0 z-20 -mx-4 border-b border-[#E5E7EB] bg-[#F7F8F8]/95 px-4 backdrop-blur-sm">
          <CampaignTabs id={id} active="overview" compact />
        </div>
      </header>

      {/* Desktop Header (768px+, preserved unchanged) */}
      <header className="hidden space-y-4 md:block">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          {/* Left: Breadcrumb, Bold Title, Brand / Dates / Status */}
          <div className="min-w-0 space-y-2">
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[#6B7280]">
              <Link href="/campaigns" className="transition-colors hover:text-[#1C1917]">
                Campaigns
              </Link>
              <span aria-hidden="true">/</span>
              <span className="truncate font-medium text-[#1C1917]">{campaign.name}</span>
            </nav>

            <h1 className="truncate text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
              {campaign.name}
            </h1>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#6B7280]">
              <Link
                href={`/brands/${campaign.brand_id}`}
                className="inline-flex items-center gap-1.5 font-medium text-[#1C1917] transition-colors hover:text-[#FF7A1A]"
              >
                {logo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logo}
                    alt=""
                    className="h-5 w-5 rounded border border-[#E4DCCD] bg-white object-contain"
                  />
                )}
                <span>{campaign.brand?.name}</span>
              </Link>
              <span aria-hidden="true" className="text-[#E4DCCD]">•</span>
              <span>{dateLabel}</span>
              <span aria-hidden="true" className="text-[#E4DCCD]">•</span>
              <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.cls}`}>
                {statusMeta.label}
              </span>
            </div>
          </div>

          {/* Right: Action Controls & Selectors */}
          <div className="flex flex-col items-start gap-2.5 xl:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/campaigns/${id}/add`} className={`${btnPrimary} h-9 px-4 text-xs sm:text-sm`}>
                Add influencer
              </Link>
              <Link href={`/import?campaignId=${id}`} className={`${btnSecondary} h-9 px-4 text-xs sm:text-sm`}>
                Import
              </Link>
              <Link href={`/campaigns/${id}/report`} className={`${btnSecondary} h-9 px-4 text-xs sm:text-sm`}>
                Client report
              </Link>
              <DuplicateCampaignButton
                campaignId={id}
                campaignName={campaign.name}
                className={`${btnSecondary} h-9 px-4 text-xs sm:text-sm`}
              />
              <SetReminderButton
                prefill={{
                  campaignId: id,
                  defaultTitle: `Follow up on ${campaign.name}`,
                  defaultPreset: "in_2_days",
                }}
                className="h-9 px-3.5 text-xs sm:text-sm"
              />
              <Link href={`/campaigns/${id}/edit`} className={`${pillControlCls} inline-flex items-center gap-1.5`}>
                <span>Edit</span>
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5 text-[#6B7280]">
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

            <div className="flex flex-wrap items-center gap-2">
              <QuickAdd products={products} campaignId={id} defaultOpen={ov.deals.length === 0} />

              <form action={setPocAction.bind(null, id)} className="flex items-center gap-2">
                <label htmlFor="poc" className="text-xs font-medium text-[#6B7280]">Owner</label>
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
            </div>
          </div>
        </div>

        {/* 2. Campaign Navigation Tabs */}
        <div className="border-b border-[#E9E3D9]">
          <CampaignTabs id={id} active="overview" compact />
        </div>
      </header>

      {/* 3. Mobile Compact Financial Overview (< 768px) */}
      <section className="rounded-[20px] border border-[#E5E7EB] bg-white p-4 shadow-none md:hidden">
        <h2 className="text-sm font-semibold text-[#1C1917]">Financial overview</h2>
        <div className="mt-3 grid grid-cols-2 divide-x divide-[#F3D5B5] rounded-[14px] bg-[#FFF2E6] p-3.5">
          <div className="min-w-0 pr-3">
            <p className="text-[11px] font-medium text-[#6B7280]">Profit</p>
            <p
              className={`mt-1 text-lg font-bold tabular-nums ${
                noPayouts
                  ? "text-[#1C1917]"
                  : fin.profit < 0
                    ? "text-[#DC2626]"
                    : "text-[#047857]"
              }`}
            >
              {noPayouts ? "—" : inr(fin.profit)}
            </p>
          </div>
          <div className="min-w-0 pl-3.5">
            <p className="text-[11px] font-medium text-[#6B7280]">Profit %</p>
            <p
              className={`mt-1 text-lg font-bold tabular-nums ${
                noPayouts || fin.profit_pct === null
                  ? "text-[#1C1917]"
                  : fin.profit < 0
                    ? "text-[#DC2626]"
                    : "text-[#047857]"
              }`}
            >
              {noPayouts || fin.profit_pct === null ? "—" : `${fin.profit_pct}%`}
            </p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 divide-x divide-[#E5E7EB]">
          <div className="min-w-0 pr-3">
            <p className="text-[11px] font-medium text-[#6B7280]">Cost to client</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums text-[#1C1917]">
              {fin.influencer_count > 0 && fin.missing_client_price === fin.influencer_count
                ? "—"
                : inr(fin.cost_to_client)}
            </p>
          </div>
          <div className="min-w-0 pl-3.5">
            <p className="text-[11px] font-medium text-[#6B7280]">Cost to agency</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums text-[#1C1917]">
              {noPayouts ? "—" : inr(fin.cost_to_agency)}
            </p>
          </div>
        </div>
        {(noPayouts || partialPayouts || fin.missing_client_price > 0) && (
          <p className="mt-2.5 rounded-lg bg-[#FFFBEB] px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
            {noPayouts
              ? "Payouts missing — profit cannot be calculated yet."
              : "Partial financial data entered."}
          </p>
        )}
      </section>

      {/* 3. Desktop Financial Summary Cards (4 equal columns) */}
      <dl className="hidden grid-cols-1 gap-4 sm:grid-cols-2 md:grid lg:grid-cols-4">
        <div className={SOFT_IVORY_CARD}>
          <dt className="text-xs font-medium text-[#6B7280]">Cost to client</dt>
          <dd className="mt-2 text-2xl font-bold tabular-nums text-[#1C1917]">
            {fin.influencer_count > 0 && fin.missing_client_price === fin.influencer_count
              ? "—"
              : inr(fin.cost_to_client)}
          </dd>
          {fin.missing_client_price > 0 && (
            <p className="mt-1 text-xs font-medium text-amber-700">
              {fin.missing_client_price === fin.influencer_count
                ? "Not entered"
                : `${fin.missing_client_price} missing client price`}
            </p>
          )}
        </div>

        <div className={SOFT_IVORY_CARD}>
          <dt className="text-xs font-medium text-[#6B7280]">Cost to agency</dt>
          <dd className="mt-2 text-2xl font-bold tabular-nums text-[#1C1917]">
            {noPayouts ? "—" : inr(fin.cost_to_agency)}
          </dd>
          {noPayouts ? (
            <p className="mt-1 text-xs font-medium text-amber-700">Not entered</p>
          ) : partialPayouts ? (
            <p className="mt-1 text-xs font-medium text-amber-700">
              {fin.missing_payout} payout{fin.missing_payout === 1 ? "" : "s"} missing
            </p>
          ) : null}
        </div>

        <div className={SOFT_IVORY_CARD}>
          <dt className="text-xs font-medium text-[#6B7280]">Profit</dt>
          <dd
            className={`mt-2 text-2xl font-bold tabular-nums ${
              noPayouts
                ? "text-[#1C1917]"
                : fin.profit < 0
                  ? "text-[#DC2626]"
                  : "text-[#047857]"
            }`}
          >
            {noPayouts ? "—" : inr(fin.profit)}
          </dd>
          {noPayouts ? (
            <p className="mt-1 text-xs font-medium text-[#DC2626]">Payouts missing</p>
          ) : partialPayouts ? (
            <p className="mt-1 text-xs font-medium text-amber-700">Partial payouts</p>
          ) : null}
        </div>

        <div className={SOFT_IVORY_CARD}>
          <dt className="text-xs font-medium text-[#6B7280]">Profit %</dt>
          <dd
            className={`mt-2 text-2xl font-bold tabular-nums ${
              noPayouts || fin.profit_pct === null
                ? "text-[#1C1917]"
                : fin.profit < 0
                  ? "text-[#DC2626]"
                  : "text-[#047857]"
            }`}
          >
            {noPayouts || fin.profit_pct === null ? "—" : `${fin.profit_pct}%`}
          </dd>
          {noPayouts ? (
            <p className="mt-1 text-xs font-medium text-[#DC2626]">Payouts missing</p>
          ) : partialPayouts ? (
            <p className="mt-1 text-xs font-medium text-amber-700">Based on entered payouts</p>
          ) : null}
        </div>
      </dl>

      {/* 4. Campaign Progress (Segmented Stage Distribution) */}
      <section className={SOFT_IVORY_CARD}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#1C1917]">Campaign progress</h2>
          <span className="text-xs font-medium tabular-nums text-[#6B7280]">
            {totalStageCount} influencer{totalStageCount === 1 ? "" : "s"}
          </span>
        </div>

        <div
          aria-label="Campaign stage distribution"
          className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-[#E9E3D9]"
        >
          {totalStageCount > 0 &&
            ov.stages
              .filter((s) => s.count > 0)
              .map((s) => (
                <div
                  key={s.id}
                  title={`${s.name}: ${s.count}`}
                  style={{
                    width: `${(s.count / totalStageCount) * 100}%`,
                    backgroundColor: stageBarColor(s.name),
                  }}
                  className="h-full transition-[width] duration-200"
                />
              ))}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {ov.stages.map((s) => (
            <div key={s.id} className="min-w-0">
              <div className="text-lg font-bold tabular-nums text-[#1C1917]">{s.count}</div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: stageBarColor(s.name) }}
                />
                <span className="truncate text-xs font-normal text-[#6B7280]">{s.name}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Full-Width Influencer Table */}
      <section className={SOFT_IVORY_CARD}>
        {ov.deals.length === 0 ? (
          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-[#1C1917]">Influencers (0)</h2>
            <p className="text-sm text-[#6B7280]">
              No influencers yet.{" "}
              <Link href={`/campaigns/${id}/add`} className="font-medium text-[#FF7A1A] underline underline-offset-2">
                Add influencers from your databank
              </Link>
              , or use the full{" "}
              <Link href={findHref} className="font-medium text-[#FF7A1A] underline underline-offset-2">
                influencer search
              </Link>
              .
            </p>
          </div>
        ) : (
          <CampaignInfluencersTable campaignId={id} deals={ov.deals} />
        )}
      </section>

      {/* 6. Two-Column Campaign Details & Recent Activity */}
      <div className="grid grid-cols-1 items-start gap-6 pb-[calc(88px+env(safe-area-inset-bottom))] md:pb-0 lg:grid-cols-2">
        <section className={SOFT_IVORY_CARD}>
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#E9E3D9] pb-3">
            <h2 className="text-sm font-semibold text-[#1C1917]">Campaign details</h2>
            <Link
              href={`/campaigns/${id}/edit`}
              className="text-xs font-medium text-[#FF7A1A] transition-colors hover:text-[#F06B0C] hover:underline"
            >
              Edit
            </Link>
          </div>
          <dl className="divide-y divide-[#E9E3D9] text-sm">
            <div className="flex flex-col gap-1 py-2.5 first:pt-0 sm:flex-row sm:justify-between sm:gap-4">
              <dt className="shrink-0 text-xs font-medium text-[#6B7280]">Campaign dates</dt>
              <dd className="text-left text-[#1C1917] sm:text-right">{dateLabel}</dd>
            </div>
            <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:justify-between sm:gap-4">
              <dt className="shrink-0 text-xs font-medium text-[#6B7280]">Objective</dt>
              <dd className={campaign.objective ? "text-left text-[#1C1917] sm:text-right" : "text-[#6B7280]"}>
                {campaign.objective || "Not added"}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:justify-between sm:gap-4">
              <dt className="shrink-0 text-xs font-medium text-[#6B7280]">Deliverables required</dt>
              <dd className={campaign.deliverables.length ? "text-left text-[#1C1917] sm:text-right" : "text-[#6B7280]"}>
                {campaign.deliverables.length
                  ? campaign.deliverables.map((d) => `${d.count} ${cap(d.format)}${d.count > 1 ? "s" : ""}`).join(", ")
                  : "Not added"}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-2.5 last:pb-0">
              <dt className="text-xs font-medium text-[#6B7280]">Brief</dt>
              <dd className={campaign.brief ? "whitespace-pre-line text-[#1C1917]" : "text-[#6B7280]"}>
                {campaign.brief || "Not added"}
              </dd>
            </div>
          </dl>
        </section>

        <CampaignActivityCard activity={activity} />
      </div>
    </section>
  );
}
