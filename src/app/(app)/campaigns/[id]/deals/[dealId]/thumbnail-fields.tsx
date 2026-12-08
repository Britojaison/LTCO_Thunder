"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { useActionState, useState, type MouseEvent } from "react";
import { btnPrimary, btnSecondary, Field, inputCls } from "@/components/ui";
import { httpsImageUrl, instagramPostLink } from "@/lib/reel-links";
import { updatePostThumbnailAction, type FormState } from "../../../deal-actions";

export function ThumbnailFields({ creatorHandle, reelUrl, initialUrl, canRemove = false }: {
  creatorHandle?: string; reelUrl?: string; initialUrl?: string; canRemove?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");

  async function findThumbnail(event: MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    const source = form?.elements.namedItem("url");
    const target = form?.elements.namedItem("thumbnailUrl");
    if (!(target instanceof HTMLInputElement)) return;
    const url = reelUrl || (source instanceof HTMLInputElement ? source.value : "");
    if (!instagramPostLink(url)) {
      setStatus("Enter a direct Instagram Reel or post URL first.");
      return;
    }
    const previous = target.value;
    setPending(true);
    setStatus("");
    try {
      const params = new URLSearchParams({ url, handle: creatorHandle ?? "" });
      const response = await fetch(`/api/reels/thumbnail?${params}`, { signal: AbortSignal.timeout(12000) });
      const data = response.ok ? await response.json() : null;
      if (!target.isConnected || target.value !== previous || (source instanceof HTMLInputElement && source.value !== url)) return;
      const thumbnail = httpsImageUrl(data?.thumbnailUrl);
      if (thumbnail) {
        target.value = thumbnail;
        setStatus("Thumbnail found. Save to use it.");
      } else {
        setStatus("No cover was available. Upload an image, paste an image URL, or save without a cover.");
      }
    } catch {
      setStatus("Lookup unavailable. You can still upload, paste an image URL, or save without a cover.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-52 flex-1">
          <Field label="Thumbnail URL">
            <input name="thumbnailUrl" type="url" maxLength={2048} defaultValue={initialUrl} placeholder="https://…" className={inputCls} />
          </Field>
        </div>
        <PendingButton pending={pending} type="button" className={btnSecondary} onClick={findThumbnail}>Find on Instagram</PendingButton>
      </div>
      <Field label="Upload thumbnail" hint="PNG, JPG or WebP under 900 KB. An upload takes priority over a URL.">
        <input name="thumbnailFile" type="file" accept="image/png,image/jpeg,image/webp" className={inputCls}
          onChange={(e) => e.currentTarget.setCustomValidity((e.currentTarget.files?.[0]?.size ?? 0) > 900_000 ? "Choose an image under 900 KB." : "")} />
      </Field>
      {canRemove && <label className="flex items-center gap-2 text-sm"><input name="removeThumbnail" type="checkbox" /> Remove thumbnail</label>}
      <p role="status" className="text-xs text-slate-600">{status}</p>
    </div>
  );
}

export function EditThumbnailForm({ postId, url, creatorHandle, thumbnailUrl, hasThumbnail }: {
  postId: string; url: string; creatorHandle?: string; thumbnailUrl?: string; hasThumbnail: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(updatePostThumbnailAction.bind(null, postId), {});
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">Edit Reel thumbnail</summary>
      <form action={action} className="mt-2 space-y-2">
        <fieldset className="space-y-2" disabled={pending}>
          <ThumbnailFields key={JSON.stringify([thumbnailUrl, state])} reelUrl={url} creatorHandle={creatorHandle}
            initialUrl={(state.values?.thumbnailUrl as string | undefined) ?? thumbnailUrl} canRemove={hasThumbnail} />
          <PendingButton pending={pending} className={btnPrimary}>Save thumbnail</PendingButton>
        </fieldset>
        {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
      </form>
    </details>
  );
}
