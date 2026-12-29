"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { formToDefaults, formToObject } from "@/lib/form";
import { ServiceError } from "@/lib/services/errors";
import {
  moveDeal, updateDeal, updatePayment, removeDeal, addContact, updateDealProduct,
  createDealUpload, attachDealFile, detachDealFile, updateDealInvoiceLink, createStage, deleteStage, addDealToStage,
} from "@/lib/services/deals";
import { refreshPostsFromInstagram, type RefreshResult } from "@/lib/services/instagram";
import { addMultiplePosts, addPost, deletePost, DuplicateReelError, saveSnapshot, deleteSnapshot, createScreenshotUpload, updatePostThumbnail, updatePostUrl, type POST_FORMATS } from "@/lib/services/posts";
import { savePostMetricOverrides, type PostMetricOverrideEdit, type SaveMetricOverridesOptions } from "@/lib/services/metric-overrides";

export type DuplicateReelWarning = {
  title: string;
  message: string;
  existingUrl: string;
  influencerHandle?: string | null;
  viewHref?: string;
};

export type FormState = {
  error?: string;
  ok?: string;
  duplicate?: DuplicateReelWarning;
  values?: Record<string, string | string[]>;
};
const message = (e: unknown) => (e instanceof ServiceError ? e.message : "Something went wrong. Please try again.");

export async function moveDealAction(dealId: string, stageId: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await moveDeal(db, workspace.id, dealId, stageId);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function createStageAction(name: string, afterStageId?: string): Promise<{ error?: string; stage?: import("@/lib/services/deals").Stage }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const stage = await createStage(db, workspace.id, name, afterStageId);
    refresh();
    return { stage };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function deleteStageAction(stageId: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await deleteStage(db, workspace.id, stageId);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function addCreatorToBoardAction(campaignId: string, influencerId: string, stageId: string): Promise<{ error?: string; dealId?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const res = await addDealToStage(db, workspace.id, user.id, campaignId, influencerId, stageId);
    refresh();
    return { dealId: res.dealId };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function updateDealAction(dealId: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    await updateDeal(db, workspace.id, dealId, formToObject(form));
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  refresh();
  return { ok: "Saved" };
}

export async function updatePaymentAction(dealId: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    const status = await updatePayment(db, workspace.id, dealId, formToObject(form));
    refresh();
    return { ok: `Saved · ${status.replace("_", " ")}` };
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
}

export async function addContactAction(dealId: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    await addContact(db, workspace.id, user.id, dealId, formToObject(form));
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  refresh();
  return {};
}

export async function removeDealAction(campaignId: string, dealId: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await removeDeal(db, workspace.id, dealId);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/campaigns/${campaignId}/pipeline`);
}

export async function startUploadAction(dealId: string, kind: string, contentType: string, size: number) {
  const { db, workspace } = await requireWorkspace();
  try {
    return { ok: true as const, ...(await createDealUpload(db, workspace.id, dealId, kind, contentType, size)) };
  } catch (e) {
    return { ok: false as const, error: message(e) };
  }
}

export async function finishUploadAction(dealId: string, kind: string, path: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await attachDealFile(db, workspace.id, dealId, kind, path);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function removeFileAction(dealId: string, kind: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await detachDealFile(db, workspace.id, dealId, kind);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function updateInvoiceLinkAction(dealId: string, url: string | null): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await updateDealInvoiceLink(db, workspace.id, dealId, url);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

// ── Posts and metrics ────────────────────────────────────────

function thumbnailFields(form: FormData) {
  const file = form.get("thumbnailFile");
  return {
    file: file instanceof File && file.size > 0 ? file : null,
    url: String(form.get("thumbnailUrl") ?? ""),
    remove: form.get("removeThumbnail") === "on",
  };
}

export async function saveCampaignMetricOverridesAction(
  campaignId: string,
  edits: PostMetricOverrideEdit[],
  options?: SaveMetricOverridesOptions,
): Promise<{ ok?: string; error?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const res = await savePostMetricOverrides(db, workspace.id, user.id, edits, options);
    revalidatePath(`/campaigns/${campaignId}`);
    revalidatePath(`/campaigns/${campaignId}/performance`);
    revalidatePath(`/campaigns/${campaignId}/reels`);
    revalidatePath(`/campaigns/${campaignId}/report`);
    revalidatePath("/reels");
    revalidatePath("/dashboard");
    return { ok: `Updated metrics for ${res.updatedPosts} Reel${res.updatedPosts === 1 ? "" : "s"}.` };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function addPostAction(dealId: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace, user } = await requireWorkspace();
  const obj = formToObject(form);
  const rawUrl = String(obj.url ?? "");
  const urls = rawUrl
    .split(/[\r\n,]+/)
    .map((u) => u.trim())
    .filter(Boolean);

  try {
    if (urls.length > 1) {
      const format = (String(obj.format ?? "reel") || "reel") as (typeof POST_FORMATS)[number];
      const postedAt = obj.posted_at ? String(obj.posted_at) : null;
      const res = await addMultiplePosts(db, workspace.id, user.id, dealId, urls, format, postedAt);
      if (res.added === 0 && res.skippedDuplicates.length > 0) {
        return {
          duplicate: {
            title: "Reel already added",
            message: "This Reel already exists in this campaign.",
            existingUrl: res.skippedDuplicates[0]!,
          },
          values: formToDefaults(form),
        };
      }
      refresh();
      const dupNote =
        res.skippedDuplicates.length > 0
          ? ` (${res.skippedDuplicates.length} duplicate skipped)`
          : "";
      return { ok: `Added ${res.added} post${res.added === 1 ? "" : "s"}${dupNote}` };
    }

    await addPost(db, workspace.id, user.id, dealId, obj, thumbnailFields(form));
  } catch (e) {
    const values = formToDefaults(form);
    delete values.thumbnailFile;
    if (e instanceof DuplicateReelError) {
      const handle = e.duplicate.influencerHandle;
      return {
        duplicate: {
          title: "Reel already added",
          message: handle
            ? `This Reel already exists in this campaign under @${handle}.`
            : "This Reel already exists in this campaign.",
          existingUrl: e.duplicate.url,
          influencerHandle: handle,
          viewHref: e.duplicate.campaignId
            ? `/campaigns/${e.duplicate.campaignId}/deals/${e.duplicate.dealId}#post-${e.duplicate.postId}`
            : e.duplicate.url,
        },
        values,
      };
    }
    return { error: message(e), values };
  }
  refresh();
  return { ok: "Post added" };
}

export async function updatePostUrlAction(postId: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    await updatePostUrl(db, workspace.id, postId, String(form.get("url") ?? ""));
  } catch (e) {
    return { error: message(e), values: { url: String(form.get("url") ?? "") } };
  }
  refresh();
  return { ok: "Link updated" };
}

export async function updatePostThumbnailAction(postId: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    await updatePostThumbnail(db, workspace.id, postId, thumbnailFields(form));
  } catch (e) {
    return { error: message(e), values: { thumbnailUrl: String(form.get("thumbnailUrl") ?? "") } };
  }
  refresh();
  return { ok: "Thumbnail saved" };
}

export async function deletePostAction(postId: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await deletePost(db, workspace.id, postId);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function saveSnapshotAction(postId: string, form: FormData): Promise<FormState> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    await saveSnapshot(db, workspace.id, user.id, postId, formToObject(form));
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  refresh();
  return { ok: "Metrics saved" };
}

export async function deleteSnapshotAction(snapshotId: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await deleteSnapshot(db, workspace.id, snapshotId);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function startScreenshotUploadAction(postId: string, contentType: string, size: number) {
  const { db, workspace } = await requireWorkspace();
  try {
    return { ok: true as const, ...(await createScreenshotUpload(db, workspace.id, postId, contentType, size)) };
  } catch (e) {
    return { ok: false as const, error: message(e) };
  }
}

export async function updateProductAction(dealId: string, product: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await updateDealProduct(db, workspace.id, dealId, product);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

/** Pulls likes and comments from Instagram for one deal's posts, or a whole campaign's. */
export async function refreshPostsIgAction(target: { dealId?: string; campaignId?: string }): Promise<{ error?: string; result?: RefreshResult }> {
  const { db, workspace, user } = await requireWorkspace();
  if (!target.dealId && !target.campaignId) return { error: "Nothing to refresh" };
  try {
    const result = await refreshPostsFromInstagram(db, workspace.id, user.id, target);
    refresh();
    return { result };
  } catch (e) {
    return { error: message(e) };
  }
}
