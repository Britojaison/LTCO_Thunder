import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { listWorkspaceReels } from "@/lib/services/reels";
import { ReelsClient } from "./reels-client";

export const metadata = { title: "Reels" };

export default function ReelsPage() {
  return (
    <section className="space-y-4">
      <div className="hidden flex-wrap items-end justify-between gap-3 md:flex">
        <h1 className="font-display text-[clamp(2rem,2.8vw,2.5rem)] font-bold leading-[0.92] tracking-[-0.015em] text-[#18181B]">Reels</h1>
      </div>
      <ThunderLoadingBoundary message="Checking workspace...">
        <ReelsGate />
      </ThunderLoadingBoundary>
    </section>
  );
}

async function ReelsGate() {
  const auth = await requireWorkspace();
  return (
    <Suspense fallback={<StagePending value={55} label="Loading campaign reels..." />}>
      <ReelsLoader auth={auth} />
    </Suspense>
  );
}

async function ReelsLoader({ auth }: { auth: Awaited<ReturnType<typeof requireWorkspace>> }) {
  const data = await listWorkspaceReels(auth.db, auth.workspace.id);
  return <ReelsClient data={data} />;
}
