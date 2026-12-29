"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { extractInstagramSearchHandle, instagramPostLink } from "@/lib/reel-links";
import { ServiceError } from "@/lib/services/errors";
import { createInfluencer, findByHandle } from "@/lib/services/influencers";
import { instagramEnabled, lookupProfile } from "@/lib/services/instagram";
import { addPost, DuplicateReelError, findWorkspaceReelByShortcode } from "@/lib/services/posts";
import { addDealToStage, listStages } from "@/lib/services/deals";

export type QuickAddInspection =
  | {
      kind: "profile";
      handle: string;
      canonicalUrl: string;
      existing: { id: string; name: string; handle: string } | null;
      discovered: { name: string | null; followers: number | null } | null;
    }
  | {
      kind: "reel";
      normalizedUrl: string;
      shortcode: string;
      duplicates: Array<{
        campaignId: string | null;
        campaignName: string | null;
        influencerName: string | null;
      }>;
    }
  | {
      kind: "invalid";
      error: string;
    };

export async function inspectQuickAddLinkAction(rawUrl: string): Promise<QuickAddInspection> {
  const { db, workspace } = await requireWorkspace();
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { kind: "invalid", error: "Please paste an Instagram profile or Reel link." };
  }

  const post = instagramPostLink(trimmed);
  if (post) {
    const matches = await findWorkspaceReelByShortcode(db, workspace.id, post.permalink).catch(() => []);
    return {
      kind: "reel",
      normalizedUrl: post.permalink,
      shortcode: post.code,
      duplicates: matches.map((m) => ({
        campaignId: m.campaignId,
        campaignName: m.campaignName,
        influencerName: m.influencerName,
      })),
    };
  }

  const profile = extractInstagramSearchHandle(trimmed);
  if (profile) {
    const existing = await findByHandle(db, workspace.id, profile.handle).catch(() => null);
    let discovered: { name: string | null; followers: number | null } | null = null;
    if (!existing && instagramEnabled()) {
      const ig = await lookupProfile(profile.handle, []).catch(() => null);
      if (ig) {
        discovered = { name: ig.name ?? null, followers: ig.followers ?? null };
      }
    }
    return {
      kind: "profile",
      handle: profile.handle,
      canonicalUrl: `https://www.instagram.com/${profile.handle}/`,
      existing: existing ? { id: existing.id, name: existing.name, handle: existing.handle } : null,
      discovered,
    };
  }

  return {
    kind: "invalid",
    error: "Only Instagram profile links (e.g. instagram.com/username) and Reel links are supported.",
  };
}

export async function quickAddInfluencerAction(input: {
  name: string;
  handle: string;
  instagram_url: string;
  followers?: string;
}): Promise<{ ok?: string; id?: string; error?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const id = await createInfluencer(db, workspace.id, user.id, {
      name: input.name.trim() || input.handle,
      handle: input.handle,
      instagram_url: input.instagram_url,
      followers: input.followers?.trim() ? Number(input.followers) : undefined,
    });
    revalidatePath("/influencers");
    revalidatePath("/quick-add");
    revalidatePath("/dashboard");
    return { ok: "Influencer added.", id };
  } catch (e) {
    return { error: e instanceof ServiceError ? e.message : "Could not add influencer." };
  }
}

export async function quickAddReelAction(input: {
  url: string;
  campaignId: string;
  influencerId: string;
}): Promise<{ ok?: string; error?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  if (!input.campaignId || !input.influencerId) {
    return { error: "Please select both a campaign and an influencer." };
  }

  try {
    const { data: existingDeal } = await db
      .from("deals_thunder")
      .select("id")
      .eq("workspace_id", workspace.id)
      .eq("campaign_id", input.campaignId)
      .eq("influencer_id", input.influencerId)
      .is("deleted_at", null)
      .maybeSingle();

    let dealId = existingDeal?.id as string | undefined;
    if (!dealId) {
      const stages = await listStages(db, workspace.id);
      const firstStage = stages[0];
      if (!firstStage) {
        return { error: "No pipeline stage found for this workspace." };
      }
      const created = await addDealToStage(
        db,
        workspace.id,
        user.id,
        input.campaignId,
        input.influencerId,
        firstStage.id,
      );
      dealId = created.dealId;
    }

    await addPost(db, workspace.id, user.id, dealId, {
      url: input.url,
      format: "reel",
    });

    revalidatePath("/reels");
    revalidatePath(`/campaigns/${input.campaignId}`);
    revalidatePath(`/campaigns/${input.campaignId}/reels`);
    revalidatePath(`/campaigns/${input.campaignId}/performance`);
    revalidatePath("/quick-add");
    revalidatePath("/dashboard");
    return { ok: "Reel added to campaign." };
  } catch (e) {
    if (e instanceof DuplicateReelError) {
      return { error: e.message };
    }
    return { error: e instanceof ServiceError ? e.message : "Could not add Reel." };
  }
}
