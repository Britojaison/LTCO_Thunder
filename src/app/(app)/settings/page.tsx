import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { env } from "@/lib/env";
import { getBranding, listMembers, listOpenInvites, teamHistory, PRESET_COLORS } from "@/lib/services/team";
import { dateTimeIN } from "@/lib/format";
import { signedUrls } from "@/lib/services/storage";
import { getWorkspaceReelSyncOverview } from "@/lib/services/reels-sync";
import { Card } from "@/components/ui";
import { SignOutControl } from "../sign-out-control";
import { BrandingForm } from "./branding-form";
import { ReelsSyncSection } from "./reels-sync-section";
import { TeamSection } from "./team-section";

export const metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <section className="w-full space-y-4">
      <div className="flex max-w-5xl flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[#18191c]">Settings</h1>
          <p className="mt-1 text-sm text-[#6b7280]">Manage your workspace, team, and client branding.</p>
        </div>
        <SignOutControl variant="button" />
      </div>
      <ThunderLoadingBoundary message="Checking workspace...">
        <SettingsGate />
      </ThunderLoadingBoundary>
    </section>
  );
}

async function SettingsGate() {
  const auth = await requireWorkspace();
  return (
    <Suspense fallback={<StagePending value={45} label="Loading workspace settings..." />}>
      <SettingsPrimary auth={auth} />
    </Suspense>
  );
}

async function SettingsPrimary({ auth }: { auth: Awaited<ReturnType<typeof requireWorkspace>> }) {
  const { db, workspace } = auth;
  const [branding, members, invites, history, reelSyncOverview] = await Promise.all([
    getBranding(db, workspace.id),
    listMembers(db, workspace.id),
    listOpenInvites(db, workspace.id).catch(() => []),
    teamHistory(db, workspace.id).catch(() => []),
    getWorkspaceReelSyncOverview(db, workspace.id).catch(() => null),
  ]);
  return (
    <Suspense fallback={<StagePending value={80} label="Loading branding assets..." />}>
      <Settings
        auth={auth}
        branding={branding}
        members={members}
        invites={invites}
        history={history}
        reelSyncOverview={reelSyncOverview}
      />
    </Suspense>
  );
}

async function Settings({
  auth,
  branding,
  members,
  invites,
  history,
  reelSyncOverview,
}: {
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
  branding: Awaited<ReturnType<typeof getBranding>>;
  members: Awaited<ReturnType<typeof listMembers>>;
  invites: Awaited<ReturnType<typeof listOpenInvites>>;
  history: Awaited<ReturnType<typeof teamHistory>>;
  reelSyncOverview: Awaited<ReturnType<typeof getWorkspaceReelSyncOverview>> | null;
}) {
  const { db, user } = auth;
  const urls = await signedUrls(db, [branding.logo_path]).catch(() => ({} as Record<string, string>));
  return (
    <div className="w-full max-w-5xl space-y-4">
      <div data-animate="card">
        <TeamSection members={members} invites={invites} me={user.id} siteUrl={env.NEXT_PUBLIC_SITE_URL} agency={branding.name} />
      </div>
      <div data-animate="card">
        <Card title="Team history">
        {history.length === 0 ? <p className="text-sm text-zinc-500">No changes yet.</p> : (
          <ol className="space-y-1.5 text-sm">
            {history.map((h, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-32 shrink-0 text-xs tabular-nums text-[#64748B]">{dateTimeIN(h.at)}</span>
                <span>{h.text}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 text-xs text-[#64748B]">Removed members keep their name in all campaign and deal history. Their campaigns stay; reassign a POC from each campaign.</p>
        </Card>
      </div>
      <div data-animate="card">
        <BrandingForm name={branding.name} color={branding.color} logoUrl={branding.logo_path ? urls[branding.logo_path] : undefined} presets={PRESET_COLORS} />
      </div>
      {reelSyncOverview && (
        <div data-animate="card">
          <ReelsSyncSection
            initialState={reelSyncOverview.state}
            initialAttentionReels={reelSyncOverview.attentionReels}
          />
        </div>
      )}
      <div data-animate="card">
        <Card title="Coming next in settings">
          <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-600">
            <li>Editable lists: niches, content styles, cities, languages</li>
            <li>Pipeline stages: rename, reorder, add</li>
            <li>Fit score weights</li>
            <li>Full CSV export</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
