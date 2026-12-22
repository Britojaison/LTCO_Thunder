import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { listWorkspaceReels } from "@/lib/services/reels";
import { ReelsClient } from "./reels-client";

export const metadata = { title: "Reels" };

export default function ReelsPage() {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-100">Reels</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Classify and rank campaign reels from best to worst performer across views, likes, and engagement.
          </p>
        </div>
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
