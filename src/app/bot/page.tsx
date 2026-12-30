import { Suspense } from "react";
import { MobileLoadingBoundary } from "@/components/mobile/mobile-loader";
import { ThunderBotShell } from "@/components/mobile/thunder-bot-shell";
import { requireUser, requireWorkspace } from "@/lib/auth";
import { loadMobileBotSession } from "@/lib/services/mobile-bot";

export const metadata = { title: "Thunder Bot" };

export default function BotPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <MobileLoadingBoundary label="Loading...">
      <Suspense fallback={null}>
        <BotContent searchParams={searchParams} />
      </Suspense>
    </MobileLoadingBoundary>
  );
}

async function BotContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser("/bot");
  const [sp, { db, user, workspace, workspaces }] = await Promise.all([
    searchParams,
    requireWorkspace(),
  ]);
  const { session } = await loadMobileBotSession(
    db,
    workspace.id,
    user.id,
    user.name ?? "",
    user.email,
  );
  const initialInstallPrompt = sp.install === "1";

  return (
    <ThunderBotShell
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
      }}
      activeWorkspace={{
        id: workspace.id,
        name: workspace.name,
      }}
      workspaces={workspaces.map((w) => ({
        id: w.id,
        name: w.name,
      }))}
      initialTimestamp={session.lastActivityAt}
      initialSession={session}
      initialInstallPrompt={initialInstallPrompt}
    />
  );
}
