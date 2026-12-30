import Link from "next/link";
import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import {
  getDiscoveryJobWithProfiles,
  listRecentDiscoveryJobs,
  type DiscoveredProfileRow,
  type DiscoveryJobRow,
} from "@/lib/services/discovery-jobs";
import { instagramEnabled } from "@/lib/services/instagram";
import { SmartFinderClient } from "./finder-client";

export const metadata = { title: "Smart Influencer Finder" };

export default function SmartFinderPage() {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/influencers" className="hidden text-sm text-[#64748B] hover:underline md:inline-block">
            ← Influencers
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight text-[#18181B] md:mt-1">
            Smart Influencer Finder
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Discover eligible Instagram Business &amp; Creator accounts via search providers, Meta Hashtag &amp; Business Discovery APIs, verify niche and location, and save to your databank.
          </p>
        </div>
      </div>

      <ThunderLoadingBoundary message="Checking workspace...">
        <FinderGate />
      </ThunderLoadingBoundary>
    </section>
  );
}

async function FinderGate() {
  const auth = await requireWorkspace();
  return (
    <Suspense fallback={<StagePending value={55} label="Loading discovery jobs..." />}>
      <FinderLoader auth={auth} />
    </Suspense>
  );
}

async function FinderLoader({ auth }: { auth: Awaited<ReturnType<typeof requireWorkspace>> }) {
  let initialJob: DiscoveryJobRow | null = null;
  let initialProfiles: DiscoveredProfileRow[] = [];
  let migrationMissing = false;

  try {
    const recentJobs = await listRecentDiscoveryJobs(auth.db, auth.workspace.id, 1);
    initialJob = recentJobs[0] ?? null;

    if (initialJob) {
      const loaded = await getDiscoveryJobWithProfiles(auth.db, auth.workspace.id, initialJob.id);
      initialJob = loaded.job;
      initialProfiles = loaded.profiles;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/schema cache|does not exist|discovery_jobs/i.test(msg)) {
      migrationMissing = true;
    }
    initialJob = null;
    initialProfiles = [];
  }

  return (
    <SmartFinderClient
      initialJob={initialJob}
      initialProfiles={initialProfiles}
      igEnabled={instagramEnabled()}
      migrationMissing={migrationMissing}
    />
  );
}
