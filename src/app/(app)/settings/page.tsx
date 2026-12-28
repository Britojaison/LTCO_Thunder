import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { env } from "@/lib/env";
import { getBranding, listMembers, listOpenInvites, teamHistory, PRESET_COLORS } from "@/lib/services/team";
import { signedUrls } from "@/lib/services/storage";
import { getWorkspaceReelSyncOverview } from "@/lib/services/reels-sync";
import { SettingsTabsClient } from "./settings-tabs-client";

export const metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <section className="w-full space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#1C1917]">Settings</h1>
        <p className="mt-1 text-sm text-[#78716C]">
          Manage your profile, team members, branding, Reels sync, and activity log.
        </p>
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
    teamHistory(db, workspace.id, 100).catch(() => []),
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
  const mine = members.find((m) => m.user_id === user.id);

  return (
    <SettingsTabsClient
      me={user.id}
      userEmail={user.email}
      myFullName={mine?.full_name ?? user.name ?? null}
      members={members}
      invites={invites}
      history={history}
      siteUrl={env.NEXT_PUBLIC_SITE_URL}
      branding={branding}
      logoUrl={branding.logo_path ? urls[branding.logo_path] : undefined}
      presets={PRESET_COLORS}
      reelSyncOverview={reelSyncOverview}
    />
  );
}
