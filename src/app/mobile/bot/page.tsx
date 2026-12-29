import { MobileLoadingBoundary } from "@/components/mobile/mobile-loader";
import { ThunderBotShell } from "@/components/mobile/thunder-bot-shell";
import { requireUser, requireWorkspace } from "@/lib/auth";
import { loadMobileBotSession } from "@/lib/services/mobile-bot";

export const metadata = { title: "Thunder Bot" };

export default function MobileBotPage() {
  return (
    <MobileLoadingBoundary label="Loading...">
      <MobileBotContent />
    </MobileLoadingBoundary>
  );
}

async function MobileBotContent() {
  await requireUser("/mobile/bot");
  const { db, user, workspace, workspaces } = await requireWorkspace();
  const { session } = await loadMobileBotSession(
    db,
    workspace.id,
    user.id,
    user.name ?? "",
    user.email,
  );

  return (
    <ThunderBotShell
      key={workspace.id}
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
    />
  );
}
