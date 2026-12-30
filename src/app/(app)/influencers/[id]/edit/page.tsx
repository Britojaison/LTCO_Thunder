import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { workspaceVocab } from "@/lib/services/lists";
import { getInfluencer } from "@/lib/services/influencers";
import { ServiceError } from "@/lib/services/errors";
import { InfluencerForm } from "../../influencer-form";
import { updateInfluencerAction } from "../../actions";
import { CreatorPortraitControl } from "../profile-actions";

export const metadata = { title: "Edit influencer" };

export default function EditInfluencerPage({ params }: PageProps<"/influencers/[id]/edit">) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Edit influencer</h1>
      <ThunderLoadingBoundary>
        <EditForm params={params} />
      </ThunderLoadingBoundary>
    </section>
  );
}

async function EditForm({ params }: { params: PageProps<"/influencers/[id]/edit">["params"] }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const [influencer, vocab] = await Promise.all([
    getInfluencer(db, workspace.id, id).catch((e) => {
      if (e instanceof ServiceError && e.code === "not_found") notFound();
      throw e;
    }),
    workspaceVocab(db, workspace.id),
  ]);
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-[#18181B]">Profile Portrait</h2>
        <CreatorPortraitControl id={id} hasPortrait={Boolean(influencer.portrait_path)} />
      </div>
      <InfluencerForm
        action={updateInfluencerAction.bind(null, id)}
        initial={influencer}
        vocab={vocab}
        cancelHref={`/influencers/${id}`}
        submitLabel="Save changes"
      />
    </div>
  );
}
