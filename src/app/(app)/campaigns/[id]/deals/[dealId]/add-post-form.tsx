"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { useActionState, useState } from "react";
import { addPostAction, type FormState } from "../../../deal-actions";
import { btnPrimary, btnSecondary, inputCls } from "@/components/ui";
import { ThumbnailFields } from "./thumbnail-fields";

export function AddPostForm({ dealId, startOpen, creatorHandle }: { dealId: string; startOpen: boolean; creatorHandle?: string }) {
  const [open, setOpen] = useState(startOpen);
  const [state, action, pending] = useActionState<FormState, FormData>(addPostAction.bind(null, dealId), {});
  const [warningDismissed, setWarningDismissed] = useState(false);

  if (!open) return <button type="button" onClick={() => setOpen(true)} className={btnSecondary}>+ Add post</button>;
  const v = state.values ?? {};
  const duplicate = !warningDismissed ? state.duplicate : undefined;

  return (
    <form
      action={(formData) => {
        setWarningDismissed(false);
        return action(formData);
      }}
      key={JSON.stringify(state)}
      className="grid gap-2 sm:grid-cols-[1fr_130px_190px_auto]"
    >
      <textarea
        name="url"
        rows={2}
        required
        aria-label="Instagram post or Reel URLs"
        placeholder="Paste one or more Instagram Reel URLs (one per line)…"
        defaultValue={(v.url as string) ?? ""}
        onChange={() => {
          if (!warningDismissed) setWarningDismissed(true);
        }}
        className={inputCls}
      />
      <select name="format" aria-label="Post format" defaultValue={(v.format as string) ?? "reel"} className={inputCls}>
        <option value="reel">Reel</option><option value="story">Story</option><option value="carousel">Carousel</option>
        <option value="collab">Collab post</option><option value="static">Static post</option>
      </select>
      <input name="posted_at" type="datetime-local" aria-label="Posted at" defaultValue={(v.posted_at as string) ?? ""} className={inputCls} />
      <PendingButton pending={pending} className={btnPrimary}>Add post</PendingButton>
      {duplicate && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E] sm:col-span-4"
        >
          <svg
            className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{duplicate.title}</p>
            <p>{duplicate.message}</p>
            <a
              href={duplicate.viewHref || duplicate.existingUrl}
              target={duplicate.viewHref?.startsWith("/") ? undefined : "_blank"}
              rel={duplicate.viewHref?.startsWith("/") ? undefined : "noreferrer"}
              className="inline-block font-semibold underline underline-offset-2 hover:opacity-80"
            >
              View existing Reel
            </a>
          </div>
        </div>
      )}
      <details className="sm:col-span-4" open={state.error && v.thumbnailUrl ? true : undefined}>
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Add a thumbnail (optional)</summary>
        <div className="mt-2">
          <ThumbnailFields creatorHandle={creatorHandle} initialUrl={v.thumbnailUrl as string | undefined} />
        </div>
      </details>
      {state.error && <p className="text-sm text-red-600 sm:col-span-4">{state.error}</p>}
      {state.ok && <p className="text-sm text-emerald-700 sm:col-span-4">{state.ok}. Its 24h, 7d and 30d snapshots will show as due on time.</p>}
    </form>
  );
}
