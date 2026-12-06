import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { listCampaigns, pipelineMix, memberName } from "@/lib/services/campaigns";
import { listMembers } from "@/lib/services/team";
import { signedUrls } from "@/lib/services/storage";
import { Card } from "@/components/ui";
import { CampaignTable } from "./campaign-table";
import { CampaignCard } from "./campaign-cards";
import { isCampaignAwaitingClosure } from "./status-badge";
import { listDueSnapshots } from "@/lib/services/posts";
import { DueSnapshots } from "@/components/due-snapshots";
import { inr } from "@/lib/format";
import { AnimatedDropdown } from "@/components/animated-dropdown";
import { GlassEntrance } from "../glass-entrance";
import "./campaigns.css";

export const metadata = { title: "Campaigns" };

const importButton = "campaigns-action campaigns-action-secondary";
const newCampaignButton = "campaigns-action campaigns-action-primary";

const SECTIONS = [
  ["live", "Active & Ongoing"],
  ["pending_closure", "Pending Closure / Review"],
  ["planning", "Planning"],
  ["completed", "Completed"],
  ["archived", "Archived"],
] as const;
const TABS = [["", "Unarchived"], ...SECTIONS, ["all", "All"]] as const;

function CampaignProgressRing({ value, label }: { value: number; label: string }) {
  const safeValue = Math.max(0, Math.min(100, value));
  return (
    <div className="campaigns-kpi-ring" role="img" aria-label={`${label}: ${safeValue}%`}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="17" className="campaigns-kpi-ring-track" />
        <circle cx="22" cy="22" r="17" className="campaigns-kpi-ring-progress" style={{ strokeDasharray: `${safeValue * 1.068} 107` }} />
      </svg>
      <span>{safeValue}%</span>
    </div>
  );
}

function CampaignKpiSparkline() {
  return (
    <svg className="campaigns-kpi-sparkline" viewBox="0 0 180 36" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="campaign-cost-spark-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff5a1f" stopOpacity=".18" /><stop offset="1" stopColor="#ff5a1f" stopOpacity="0" /></linearGradient></defs>
      <path d="M0 30 C20 28 25 23 42 25 S67 18 81 21 S110 12 124 17 S151 6 180 9 V36 H0Z" fill="url(#campaign-cost-spark-fill)" />
      <path d="M0 30 C20 28 25 23 42 25 S67 18 81 21 S110 12 124 17 S151 6 180 9" fill="none" stroke="#ff5a1f" strokeWidth="2" />
    </svg>
  );
}

export default function CampaignsPage({ searchParams }: PageProps<"/campaigns">) {
  return (
    <section className="campaigns-editorial space-y-6 overflow-x-clip px-2">
      <GlassEntrance>
        <div data-gsap-enter className="campaigns-page-heading">
          <div className="min-w-0">
            <h1 className="campaigns-display-title">CAMPAIGNS</h1>
            <p className="campaigns-page-description">Track your creator partnerships and campaign performance.</p>
          </div>
          <div className="campaigns-page-actions">
            <Link href="/import" className={importButton}>Import</Link>
            <Link href="/campaigns/new" className={newCampaignButton}><span aria-hidden="true" className="mr-2 text-lg leading-none">+</span>New campaign</Link>
          </div>
        </div>
      </GlassEntrance>
      <ThunderLoadingBoundary message="Checking workspace...">
        <CampaignsGate searchParams={searchParams} />
      </ThunderLoadingBoundary>
    </section>
  );
}

async function CampaignsGate({ searchParams }: { searchParams: PageProps<"/campaigns">["searchParams"] }) {
  const [sp, auth] = await Promise.all([searchParams, requireWorkspace()]);
  return (
    <Suspense fallback={<StagePending value={45} label="Loading campaigns..." />}>
      <CampaignsPrimary sp={sp} auth={auth} />
    </Suspense>
  );
}

async function CampaignsPrimary({
  sp,
  auth,
}: {
  sp: Awaited<PageProps<"/campaigns">["searchParams"]>;
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
}) {
  const { db, workspace, user } = auth;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const status = str("status"), poc = str("poc"), view = str("view") === "table" ? "table" : "cards";
  const mine = sp.due !== "all";
  const [records, dueAll, team] = await Promise.all([
    listCampaigns(db, workspace.id, { status: status === "pending_closure" ? "live" : status, pocId: poc === "me" ? user.id : poc }).catch(() => []),
    listDueSnapshots(db, workspace.id).catch(() => []),
    listMembers(db, workspace.id),
  ]);

  return (
    <Suspense fallback={<StagePending value={80} label="Loading campaign metrics..." />}>
      <List auth={auth} status={status} poc={poc} view={view} mine={mine} records={records} dueAll={dueAll} team={team} />
    </Suspense>
  );
}

async function List({
  auth,
  status,
  poc,
  view,
  mine,
  records,
  dueAll,
  team,
}: {
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
  status: string;
  poc: string;
  view: "cards" | "table";
  mine: boolean;
  records: Awaited<ReturnType<typeof listCampaigns>>;
  dueAll: Awaited<ReturnType<typeof listDueSnapshots>>;
  team: Awaited<ReturnType<typeof listMembers>>;
}) {
  const { db, workspace, user } = auth;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const sectionOf = (c: (typeof records)[number]) => isCampaignAwaitingClosure(c.status, c.end_date, today) ? "pending_closure" : c.status;
  const campaigns = status === "live" || status === "pending_closure" ? records.filter((c) => sectionOf(c) === status) : records;
  const campaignIds = campaigns.map((c) => c.id);
  const [mix, logos, creatorRows] = await Promise.all([
    pipelineMix(db, workspace.id, campaignIds).catch(() => new Map()),
    signedUrls(db, [...new Set(campaigns.map((c) => c.brand_logo).filter(Boolean))] as string[]).catch(() => ({} as Record<string, string>)),
    campaignIds.length
      ? Promise.resolve(db.from("deals_thunder").select("campaign_id, influencer:influencers_thunder(name)").eq("workspace_id", workspace.id).in("campaign_id", campaignIds).is("deleted_at", null).limit(200)).then(({ data }) => data ?? []).catch(() => [])
      : Promise.resolve([]),
  ]);
  const creatorInitialsByCampaign = new Map<string, string[]>();
  for (const row of creatorRows) {
    const relation = row.influencer;
    const creator = Array.isArray(relation) ? relation[0] : relation;
    if (!creator?.name) continue;
    const initials = creator.name.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase();
    const names = creatorInitialsByCampaign.get(row.campaign_id) ?? [];
    if (initials && !names.includes(initials)) creatorInitialsByCampaign.set(row.campaign_id, [...names, initials]);
  }
  const due = mine ? dueAll.filter((d) => d.owner_id === user.id) : dueAll;
  const dueBy = new Map<string, number>();
  for (const d of dueAll) dueBy.set(d.campaign_id, (dueBy.get(d.campaign_id) ?? 0) + 1);

  const qs = (o: Record<string, string>) => {
    const p = new URLSearchParams({ ...(status ? { status } : {}), ...(poc ? { poc } : {}), ...(view === "table" ? { view } : {}), ...o });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    const s = p.toString();
    return `/campaigns${s ? `?${s}` : ""}`;
  };
  const pill = (on: boolean) => `campaigns-filter-pill${on ? " campaigns-filter-pill-active" : ""}`;
  const pocTabs: [string, string][] = [["", "Everyone"], ["me", "Mine"],
    ...team.filter((m) => m.user_id !== user.id).map((m) => [m.user_id, memberName(m)!] as [string, string]), ["none", "No POC"]];

  // Summary for what's on screen.
  const sum = campaigns.reduce((t, c) => ({
    live: t.live + (sectionOf(c) === "live" ? 1 : 0), infl: t.infl + c.fin.influencer_count, client: t.client + c.fin.cost_to_client,
    profit: t.profit + c.fin.profit, missing: t.missing + c.fin.missing_payout,
  }), { live: 0, infl: 0, client: 0, profit: 0, missing: 0 });
  const visibleCampaignIds = new Set(campaignIds);
  const visibleDue = dueAll.filter((row) => visibleCampaignIds.has(row.campaign_id));
  const dueOnScreen = visibleDue.length;
  const overdueSnapshots = visibleDue.filter((row) => row.late).length;
  const dueTodaySnapshots = visibleDue.filter((row) => !row.late && new Date(row.due_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === today).length;
  const pendingClosureCount = campaigns.filter((c) => sectionOf(c) === "pending_closure").length;
  const completedCount = campaigns.filter((c) => c.status === "completed").length;
  const confirmedInfluencers = [...mix.values()].reduce((total, item) => total + item.confirmed, 0);
  const confirmedPercent = sum.infl ? Math.round((confirmedInfluencers / sum.infl) * 100) : 0;
  const creatorBadges = [...new Set(campaignIds.flatMap((id) => creatorInitialsByCampaign.get(id) ?? []))].slice(0, 2);
  const remainingInfluencers = Math.max(0, sum.infl - creatorBadges.length);
  const payoutCompletion = sum.infl ? Math.round(((sum.infl - sum.missing) / sum.infl) * 100) : 0;
  const stats = [
    ["Live campaigns", String(sum.live)],
    ["Influencers", String(sum.infl)],
    ["Cost to client", inr(sum.client)],
    ["Profit", sum.missing ? "—" : inr(sum.profit)],
    ["Snapshots due", String(dueOnScreen)],
  ] as const;
  const kpiIcons = [
    <span key="live" aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-[#fff0e8] text-[#ff5a1f]">
      <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" /><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
        <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
        <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" /><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
      </svg>
    </span>,
    <span key="influencers" aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-[#eff4f8] text-[#52677f]">
      <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    </span>,
    <span key="cost" aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-[#eff4f8] text-[#52677f]">
      <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 3h12" /><path d="M6 8h12" /><path d="m6 13 8.5 8" />
        <path d="M6 13h3" /><path d="M9 13c6.667 0 6.667-10 0-10" />
      </svg>
    </span>,
    <span key="profit" aria-hidden="true" className={`inline-flex size-6 shrink-0 items-center justify-center rounded-lg ${sum.missing ? "bg-[#fff0e8] text-[#d94c1b]" : "bg-[#eaf2e8] text-[#42633b]"}`}>
      <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" />
      </svg>
    </span>,
    <span key="snapshots" aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-[#fff0e8] text-[#ff5a1f]">
      <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
      </svg>
    </span>,
  ];

  return (
    <>
      <div className="campaigns-toolbar">
        <nav aria-label="Campaign status" className="campaigns-status-tabs">
          {TABS.map(([key, label]) => <Link key={key} href={qs({ status: key })} aria-current={key === status ? "page" : undefined} className={pill(key === status)}>{label}</Link>)}
        </nav>
        <div className="campaigns-toolbar-controls">
          <div className="campaigns-poc-filter">
            <AnimatedDropdown label={`POC: ${pocTabs.find(([key]) => key === poc)?.[1] ?? "Everyone"}`} ariaLabel="Filter by point of contact">
              {pocTabs.map(([key, label]) => <Link key={key || "all"} href={qs({ poc: key })} role="menuitem" data-menu-item className={`campaigns-dropdown-option${key === poc ? " campaigns-dropdown-option-active" : ""}`}>{label}</Link>)}
            </AnimatedDropdown>
          </div>
          <nav aria-label="Campaign view" className="campaigns-view-switch">
            <Link href={qs({ view: "" })} aria-current={view === "cards" ? "page" : undefined} className={`campaigns-view-pill ${view === "cards" ? "campaigns-view-pill-active" : ""}`}>
              <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z" /></svg>Cards
            </Link>
            <Link href={qs({ view: "table" })} aria-current={view === "table" ? "page" : undefined} className={`campaigns-view-pill ${view === "table" ? "campaigns-view-pill-active" : ""}`}>
              <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M2 3h12M2 7h12M2 11h12M2 14h12" /></svg>Table
            </Link>
          </nav>
        </div>
      </div>

      <dl className="campaigns-kpi-strip mt-7 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 md:mt-8 lg:grid-cols-5">
        {stats.map(([label, value], index) => (
          <div key={label} className={`campaigns-kpi-card campaigns-kpi-card-${["live", "influencers", "cost", "profit", "snapshots"][index]}`}>
            <div className="campaigns-kpi-heading">
              <dt className="campaigns-kpi-label">{kpiIcons[index]}<span>{label}</span></dt>
              {index === 0 ? <span className="campaigns-kpi-live-badge">LIVE</span> : null}
              {index === 1 || index === 2 ? <span className="campaigns-kpi-period">Current view</span> : null}
              {index === 3 ? <span className={`campaigns-kpi-alert${sum.missing ? "" : " campaigns-kpi-alert-ok"}`}>{sum.missing ? "Urgent" : "Up to date"}</span> : null}
            </div>
            <dd className={`campaigns-kpi-value${index === 0 ? " campaigns-kpi-value-live" : ""}`}>{value}</dd>

            {index === 0 && (
              <div className="campaigns-kpi-detail">
                <svg className="campaigns-kpi-radar" viewBox="0 0 64 64" aria-hidden="true">
                  <circle cx="32" cy="32" r="10" />
                  <circle cx="32" cy="32" r="20" />
                  <circle cx="32" cy="32" r="29" />
                  <circle cx="32" cy="32" r="2.5" className="campaigns-kpi-radar-dot" />
                </svg>
                <div className="campaigns-kpi-statusbar" role="img" aria-label={`${sum.live} live, ${pendingClosureCount} pending closure, ${completedCount} completed`}>
                  <span className="campaigns-kpi-status-live" style={{ width: `${campaigns.length ? (sum.live / campaigns.length) * 100 : 0}%` }} />
                  <span className="campaigns-kpi-status-pending" style={{ width: `${campaigns.length ? (pendingClosureCount / campaigns.length) * 100 : 0}%` }} />
                  <span className="campaigns-kpi-status-complete" style={{ width: `${campaigns.length ? (completedCount / campaigns.length) * 100 : 0}%` }} />
                </div>
                <div className="campaigns-kpi-breakdown"><span>Pending Closure <b>{pendingClosureCount}</b></span><span>Completed <b>{completedCount}</b></span><span>Live <b>{sum.live}</b></span></div>
              </div>
            )}

            {index === 1 && (
              <div className="campaigns-kpi-detail">
                <div className="campaigns-kpi-progress-label"><span>Confirmed</span><b>{confirmedInfluencers} <i>/</i> {sum.infl} capacity</b></div>
                <div className="campaigns-kpi-progress" role="meter" aria-label="Confirmed influencers" aria-valuemin={0} aria-valuemax={Math.max(sum.infl, 1)} aria-valuenow={confirmedInfluencers}><span className="campaigns-kpi-progress-influencers" style={{ width: `${confirmedPercent}%` }} /></div>
                <div className="campaigns-kpi-avatar-row" aria-label={`${sum.infl} influencers in this view`}>
                  {creatorBadges.map((initials, i) => <span className={`campaigns-kpi-avatar campaigns-kpi-avatar-${i}`} key={initials}>{initials}</span>)}
                  {remainingInfluencers > 0 && <span className="campaigns-kpi-avatar campaigns-kpi-avatar-more">+{remainingInfluencers}</span>}
                  {sum.infl === 0 && <span className="campaigns-kpi-note">No influencers in this view</span>}
                </div>
              </div>
            )}

            {index === 2 && <CampaignKpiSparkline />}

            {index === 3 && (
              <div className="campaigns-kpi-profit-detail">
                <div className="campaigns-kpi-profit-note">{sum.missing ? `${sum.missing} payout${sum.missing === 1 ? "" : "s"} missing` : "Payouts entered"}</div>
                <CampaignProgressRing value={payoutCompletion} label="Payouts entered" />
              </div>
            )}

            {index === 4 && (
              <div className="campaigns-kpi-detail">
                <div className="campaigns-kpi-snapshotbar" role="img" aria-label={`${overdueSnapshots} overdue, ${dueTodaySnapshots} due today`}>
                  <span className="campaigns-kpi-snapshot-overdue" style={{ width: `${dueOnScreen ? (overdueSnapshots / dueOnScreen) * 100 : 0}%` }} />
                  <span className="campaigns-kpi-snapshot-today" style={{ width: `${dueOnScreen ? (dueTodaySnapshots / dueOnScreen) * 100 : 0}%` }} />
                </div>
                <div className="campaigns-kpi-breakdown"><span>Overdue <b>{overdueSnapshots}</b></span><span>Due Today <b>{dueTodaySnapshots}</b></span></div>
                <Link href="#snapshots-due" className="campaigns-kpi-snapshot-link">Review snapshots <span aria-hidden="true">&darr;</span></Link>
              </div>
            )}
          </div>
        ))}
      </dl>

      {campaigns.length === 0 ? (
        <Card className="campaigns-empty-state"><p className="text-sm text-zinc-600">No campaigns here yet.</p></Card>
      ) : view === "table" ? (
        <CampaignTable campaigns={campaigns} today={today} />
      ) : (
        SECTIONS.map(([key, label]) => {
          const list = campaigns.filter((c) => sectionOf(c) === key);
          if (!list.length) return null;
          return (
            <section key={key} className="campaigns-section mt-9 space-y-3 md:mt-10">
              <h2 className="campaigns-section-title">{label} <span>({list.length})</span></h2>
              <div className="campaigns-card-grid">
                {list.map((c) => (
                  <CampaignCard key={c.id} c={c} today={today}
                    mix={mix.get(c.id) ?? { total: 0, working: 0, confirmed: 0, done: 0, dropped: 0 }}
                    due={dueBy.get(c.id) ?? 0} logo={c.brand_logo ? logos[c.brand_logo] : undefined}
                    />
                ))}
              </div>
            </section>
          );
        })
      )}

      <div id="snapshots-due" className="campaigns-due-snapshots mt-9 md:mt-10">
        <DueSnapshots
          rows={due}
          title={mine ? "My snapshots due" : "All snapshots due"}
          actions={
            <span className="campaigns-due-filters">
              <Link href={qs({ due: "" })} className={`campaigns-due-filter${mine ? " campaigns-due-filter-active" : ""}`}>Mine</Link>
              <Link href={qs({ due: "all" })} className={`campaigns-due-filter${!mine ? " campaigns-due-filter-active" : ""}`}>Everyone</Link>
            </span>
          }
        />
      </div>
      <p className="text-xs text-zinc-500">Money is internal and never appears in client reports.</p>
    </>
  );
}
