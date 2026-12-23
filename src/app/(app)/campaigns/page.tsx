import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Image from "next/image";
import Link from "next/link";
import plusIcon from "../../../../public/plus icon.png";
import importIcon from "../../../../public/import icon.png";
import { requireWorkspace } from "@/lib/auth";
import { listCampaigns, pipelineMix, campaignInfluencersMap, memberName } from "@/lib/services/campaigns";
import { buildLoginGreeting } from "@/lib/greeting";
import { WelcomeGreeting } from "./welcome-greeting";
import { listMembers } from "@/lib/services/team";
import { Card, btnPrimary } from "@/components/ui";
import { CampaignTable } from "./campaign-table";
import { CampaignCard } from "./campaign-cards";
import { isCampaignAwaitingClosure } from "./status-badge";
import { AnimatedDropdown } from "@/components/animated-dropdown";
import { GlassEntrance } from "../glass-entrance";

export const metadata = { title: "Campaigns" };

const SECTIONS = [
  ["live", "Active & Ongoing"],
  ["pending_closure", "Pending Closure / Review"],
  ["planning", "Planning"],
  ["completed", "Completed"],
  ["archived", "Archived"],
] as const;
const TABS = [["", "All"], ...SECTIONS] as const;

export default function CampaignsPage({ searchParams }: PageProps<"/campaigns">) {
  return (
    <section className="space-y-[30px]">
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
  const [records, team] = await Promise.all([
    listCampaigns(db, workspace.id, { status: status === "pending_closure" ? "live" : status, pocId: poc === "me" ? user.id : poc }).catch(() => []),
    listMembers(db, workspace.id),
  ]);

  return (
    <Suspense fallback={<StagePending value={80} label="Loading campaign metrics..." />}>
      <List auth={auth} status={status} poc={poc} view={view} records={records} team={team} />
    </Suspense>
  );
}

async function List({
  auth,
  status,
  poc,
  view,
  records,
  team,
}: {
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
  status: string;
  poc: string;
  view: "cards" | "table";
  records: Awaited<ReturnType<typeof listCampaigns>>;
  team: Awaited<ReturnType<typeof listMembers>>;
}) {
  const { db, workspace, user } = auth;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const sectionOf = (c: (typeof records)[number]) => isCampaignAwaitingClosure(c.status, c.end_date, today) ? "pending_closure" : c.status;
  const campaigns = status === "live" || status === "pending_closure" ? records.filter((c) => sectionOf(c) === status) : records;
  const campaignIds = campaigns.map((c) => c.id);
  const [mix, influencersByCampaign] = await Promise.all([
    pipelineMix(db, workspace.id, campaignIds).catch(() => new Map()),
    campaignInfluencersMap(db, workspace.id, campaignIds).catch(() => new Map()),
  ]);

  const qs = (o: Record<string, string>) => {
    const p = new URLSearchParams({ ...(status ? { status } : {}), ...(poc ? { poc } : {}), ...(view === "table" ? { view } : {}), ...o });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    const s = p.toString();
    return `/campaigns${s ? `?${s}` : ""}`;
  };
  const pocTabs: [string, string][] = [["", "Everyone"], ["me", "Mine"],
    ...team.filter((m) => m.user_id !== user.id).map((m) => [m.user_id, memberName(m)!] as [string, string]), ["none", "No POC"]];

  const currentMember = team.find((m) => m.user_id === user.id);
  const greeting = buildLoginGreeting({
    name: currentMember?.full_name ?? user.name,
    email: user.email,
    previousLoginAt: user.previous_login_at,
    loginCount: user.login_count,
  });

  return (
    <div className="space-y-5">
      <GlassEntrance>
        <WelcomeGreeting
          displayName={greeting.displayName}
          initialHeading={greeting.heading}
        />
        <div data-gsap-enter className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Link href="/campaigns/new" className={`${btnPrimary} h-10 min-w-[164px] gap-2 px-4 shadow-xs`}>
              <span>New campaign</span>
              <Image src={plusIcon} alt="" width={12} height={13} className="shrink-0" />
            </Link>
            <Link href="/import" className={`${btnPrimary} h-10 gap-2 px-4 shadow-xs`}>
              <span>Import</span>
              <Image src={importIcon} alt="" width={13} height={13} className="shrink-0" />
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <AnimatedDropdown label={`Filter: ${TABS.find(([key]) => key === status)?.[1] ?? "All"}`} ariaLabel="Filter by campaign status">
              {TABS.map(([key, label]) => (
                <Link key={key || "all"} href={qs({ status: key })} role="menuitem" data-menu-item className={`block rounded-lg px-3 py-2 text-xs ${key === status ? "bg-[#FA7929]/20 font-semibold text-[#FA7929]" : "text-[#475569] hover:bg-[#F4F4F5]"}`}>{label}</Link>
              ))}
            </AnimatedDropdown>
            <AnimatedDropdown label={`Owner: ${pocTabs.find(([key]) => key === poc)?.[1] ?? "Everyone"}`} ariaLabel="Filter by point of contact">
              {pocTabs.map(([key, label]) => (
                <Link key={key || "all"} href={qs({ poc: key })} role="menuitem" data-menu-item className={`block rounded-lg px-3 py-2 text-xs ${key === poc ? "bg-[#FA7929]/20 font-semibold text-[#FA7929]" : "text-[#475569] hover:bg-[#F4F4F5]"}`}>{label}</Link>
              ))}
            </AnimatedDropdown>
            <nav aria-label="Campaign view" className="flex items-center gap-0.5 rounded-full border border-[#E4E4E7] bg-[#FFFFFF]/90 p-1 shadow-xs backdrop-blur-md">
              <Link href={qs({ view: "" })} aria-label="Cards view" title="Cards view" aria-current={view === "cards" ? "page" : undefined} className={`grid size-7 place-items-center rounded-full transition ${view === "cards" ? "bg-[#FA7929]/20 text-[#FA7929]" : "text-[#64748B] hover:text-[#18181B]"}`}>
                <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z" /></svg>
              </Link>
              <Link href={qs({ view: "table" })} aria-label="Table view" title="Table view" aria-current={view === "table" ? "page" : undefined} className={`grid size-7 place-items-center rounded-full transition ${view === "table" ? "bg-[#FA7929]/20 text-[#FA7929]" : "text-[#64748B] hover:text-[#18181B]"}`}>
                <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>
              </Link>
            </nav>
          </div>
        </div>
      </GlassEntrance>

      {campaigns.length === 0 ? (
        <Card><p className="text-sm text-[#475569]">No campaigns here yet.</p></Card>
      ) : view === "table" ? (
        <CampaignTable campaigns={campaigns} today={today} />
      ) : (
        (() => {
          let cardIdx = 0;
          return SECTIONS.map(([key, label]) => {
            const list = campaigns.filter((c) => sectionOf(c) === key);
            if (!list.length) return null;
            return (
              <section key={key} className="space-y-3">
                <h2 className="text-base font-semibold text-[#18181B]">{label} <span className="font-normal text-[#64748B]">({list.length})</span></h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 auto-rows-fr">
                  {list.map((c) => {
                    const colorIndex = cardIdx++;
                    return (
                      <CampaignCard key={c.id} c={c} today={today} colorIndex={colorIndex}
                        mix={mix.get(c.id) ?? { total: 0, working: 0, confirmed: 0, done: 0, dropped: 0 }}
                        influencers={influencersByCampaign.get(c.id)} />
                    );
                  })}
                </div>
              </section>
            );
          });
        })()
      )}

      <p className="text-xs text-[#64748B]">Money is internal and never appears in client reports.</p>
    </div>
  );
}
