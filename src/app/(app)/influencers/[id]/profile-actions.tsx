"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { blacklistAction, deleteInfluencerAction, restoreInfluencerAction, addPromoAction, saveCreatorPortraitAction, type FormState } from "../actions";
import type { CreatorCardImages } from "@/lib/services/influencers";
import { btnDanger, btnSecondary, btnPrimary, inputCls } from "@/components/ui";

export function DirectoryImageCardBody({
  id,
  name,
  handle,
  hasPortrait,
  images,
}: {
  id: string;
  name: string;
  handle?: string | null;
  hasPortrait: boolean;
  images?: CreatorCardImages;
}) {
  const router = useRouter();
  const [fileName, setFileName] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [state, action, pending] = useActionState<FormState, FormData>(
    async (prev, formData) => {
      const res = await saveCreatorPortraitAction(id, prev, formData);
      if (res.ok) {
        setPreviewUrl(null);
        setFileName("");
        setFailed(new Set());
        router.refresh();
      }
      return res;
    },
    {},
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const coverEndpoint = handle
    ? `/api/influencers/${id}/cover${images?.instagram && failed.has(images.instagram) ? "?stale=1" : ""}`
    : undefined;
  const activeUrl =
    previewUrl ??
    [images?.portrait, images?.instagram, coverEndpoint].find((url) => url && !failed.has(url));

  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? "")
      .join("")
      .toUpperCase() || "?";

  return (
    <div className="flex flex-1 flex-col justify-between gap-3">
      <div className="relative aspect-[4/5] min-h-[260px] max-h-72 w-full overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900">
        {activeUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={activeUrl}
            src={activeUrl}
            alt={name}
            referrerPolicy={activeUrl.startsWith("http") ? "no-referrer" : undefined}
            onError={() => {
              if (activeUrl === previewUrl) {
                setPreviewUrl(null);
              } else {
                setFailed((prev) => new Set(prev).add(activeUrl));
              }
            }}
            className="h-full w-full object-cover object-top"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-500">
            <span className="flex h-16 w-16 items-center justify-center rounded-full border border-zinc-700/70 bg-zinc-800/80 text-xl font-semibold text-zinc-200">
              {initials}
            </span>
            <span className="text-xs text-zinc-400">No portrait yet</span>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <form action={action} className="flex items-center gap-2">
          <label className="flex h-9 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100">
            <svg className="h-3.5 w-3.5 shrink-0 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" x2="12" y1="3" y2="15" />
            </svg>
            <span className="truncate">{fileName || (hasPortrait ? "Replace portrait…" : "Upload portrait…")}</span>
            <input
              type="file"
              name="portrait"
              required
              accept="image/jpeg,image/png,image/webp"
              aria-describedby={`portrait-help-${id}`}
              disabled={pending}
              onChange={(event) => {
                const input = event.currentTarget;
                const file = input.files?.[0];
                const tooBig = (file?.size ?? 0) > 800_000;
                input.setCustomValidity(tooBig ? "Choose a portrait under 800 KB." : "");
                if (file && !tooBig) {
                  setFileName(file.name);
                  setPreviewUrl(URL.createObjectURL(file));
                } else {
                  setFileName("");
                  setPreviewUrl(null);
                }
              }}
              className="sr-only"
            />
          </label>
          <PendingButton pending={pending} className={`${btnPrimary} !h-9 !min-h-9 shrink-0 !px-3.5 !text-xs`}>
            Save portrait
          </PendingButton>
        </form>
        <p id={`portrait-help-${id}`} className="text-[11px] text-zinc-400">
          JPG, PNG or WebP up to 800 KB. Uploaded portrait overrides the Instagram cover.
        </p>
        {hasPortrait && (
          <form action={action}>
            <input type="hidden" name="remove" value="true" />
            <button type="submit" disabled={pending} className="text-xs font-medium text-rose-400 underline underline-offset-2 hover:text-rose-300">
              Remove portrait
            </button>
          </form>
        )}
        {state.error && <p role="alert" className="text-xs text-rose-400">{state.error}</p>}
        {state.ok && <p role="status" className="text-xs text-emerald-400">{state.ok}</p>}
        {handle && <p className="text-[11px] text-zinc-400">Use Update from Instagram to refresh the cover.</p>}
      </div>
    </div>
  );
}

export function CreatorPortraitControl({ id, hasPortrait }: { id: string; hasPortrait: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveCreatorPortraitAction.bind(null, id), {});
  const [fileName, setFileName] = useState<string>("");
  return (
    <div className="space-y-2">
      <form action={action} className="flex items-center gap-2">
        <label className="flex h-9 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100">
          <svg className="h-3.5 w-3.5 shrink-0 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" x2="12" y1="3" y2="15" />
          </svg>
          <span className="truncate">{fileName || (hasPortrait ? "Replace portrait…" : "Upload portrait…")}</span>
          <input
            type="file"
            name="portrait"
            required
            accept="image/jpeg,image/png,image/webp"
            aria-describedby={`portrait-help-${id}`}
            disabled={pending}
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              setFileName(file?.name ?? "");
              input.setCustomValidity((file?.size ?? 0) > 800_000 ? "Choose a portrait under 800 KB." : "");
            }}
            className="sr-only"
          />
        </label>
        <PendingButton pending={pending} className={`${btnPrimary} !h-9 !min-h-9 shrink-0 !px-3.5 !text-xs`}>
          Save portrait
        </PendingButton>
      </form>
      <p id={`portrait-help-${id}`} className="text-[11px] text-zinc-400">
        JPG, PNG or WebP up to 800 KB. Uploaded portrait overrides the Instagram cover.
      </p>
      {hasPortrait && (
        <form action={action}>
          <input type="hidden" name="remove" value="true" />
          <button type="submit" disabled={pending} className="text-xs font-medium text-rose-400 underline underline-offset-2 hover:text-rose-300">
            Remove portrait
          </button>
        </form>
      )}
      {state.error && <p role="alert" className="text-xs text-rose-400">{state.error}</p>}
      {state.ok && <p role="status" className="text-xs text-emerald-400">{state.ok}</p>}
    </div>
  );
}

export function BlacklistControl({ id, blacklisted }: { id: string; blacklisted: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(blacklistAction.bind(null, id), {});
  const [open, setOpen] = useState(false);
  if (blacklisted)
    return (
      <form action={action}>
        <input type="hidden" name="blacklisted" value="false" />
        <PendingButton pending={pending} className={btnSecondary}>Remove from blacklist</PendingButton>
      </form>
    );
  if (!open) return <button onClick={() => setOpen(true)} className={btnDanger}>Blacklist</button>;
  return (
    <form action={action} className="flex flex-wrap gap-2">
      <input type="hidden" name="blacklisted" value="true" />
      <input name="reason" required placeholder="Reason (internal)" className={`${inputCls} w-56`} />
      <PendingButton pending={pending} className={btnDanger}>Confirm blacklist</PendingButton>
      <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>Cancel</button>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}

export function DeleteControl({ id, deleted }: { id: string; deleted: boolean }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  if (deleted)
    return (
      <span className="flex items-center gap-2">
        <button disabled={pending} className={btnSecondary}
          onClick={() => start(async () => setError((await restoreInfluencerAction(id)).error))}>Restore</button>
        {error && <span className="text-sm text-red-600">{error}</span>}
      </span>
    );
  if (!confirm) return <button onClick={() => setConfirm(true)} className={btnDanger}>Delete</button>;
  return (
    <span className="flex items-center gap-2 text-sm">
      Delete this profile? It can be restored for 30 days.
      <PendingButton pending={pending} className={btnDanger} onClick={() => start(() => deleteInfluencerAction(id))}>Yes, delete</PendingButton>
      <button onClick={() => setConfirm(false)} className={btnSecondary}>Cancel</button>
    </span>
  );
}

export function AddPromoForm({ influencerId }: { influencerId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addPromoAction.bind(null, influencerId), {});
  const promoInputCls =
    "h-10 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-[#FA7929] focus:outline-none";
  return (
    <form action={action} key={JSON.stringify(state)} className="mt-3 grid items-center gap-2.5 sm:grid-cols-[1fr_160px_1fr_auto]">
      <input name="brand_name" required placeholder="Brand promoted" defaultValue={(state.values?.brand_name as string) ?? ""} className={promoInputCls} />
      <input name="promoted_on" type="date" required defaultValue={(state.values?.promoted_on as string) ?? ""} className={`${promoInputCls} [color-scheme:dark]`} />
      <input name="post_url" placeholder="Post link (optional)" defaultValue={(state.values?.post_url as string) ?? ""} className={promoInputCls} />
      <PendingButton pending={pending} className={`${btnPrimary} !h-10 !min-h-10 px-5`}>Add</PendingButton>
      {state.error && <p className="text-xs text-rose-400 sm:col-span-4">{state.error}</p>}
    </form>
  );
}
