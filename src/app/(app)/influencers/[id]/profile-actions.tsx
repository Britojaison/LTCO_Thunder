"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { useActionState, useState, useTransition } from "react";
import { blacklistAction, deleteInfluencerAction, restoreInfluencerAction, addPromoAction, saveCreatorPortraitAction, type FormState } from "../actions";
import { btnDanger, btnSecondary, btnPrimary, inputCls } from "@/components/ui";

export function CreatorPortraitControl({ id, hasPortrait }: { id: string; hasPortrait: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveCreatorPortraitAction.bind(null, id), {});
  return (
    <div className="space-y-2">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <label className="min-w-0 flex-1 text-sm font-medium">
          {hasPortrait ? "Replace portrait" : "Upload portrait"}
          <input type="file" name="portrait" required accept="image/jpeg,image/png,image/webp"
            aria-describedby={`portrait-help-${id}`} disabled={pending}
            onChange={(event) => {
              const input = event.currentTarget;
              input.setCustomValidity((input.files?.[0]?.size ?? 0) > 800_000 ? "Choose a portrait under 800 KB." : "");
            }}
            className={`${inputCls} mt-1 block text-xs`} />
        </label>
        <PendingButton pending={pending} className={`${btnPrimary} self-end`}>Save portrait</PendingButton>
      </form>
      <p id={`portrait-help-${id}`} className="text-xs text-stone-600">JPG, PNG or WebP up to 800 KB. An uploaded portrait takes priority over the Instagram cover.</p>
      {hasPortrait && (
        <form action={action}>
          <input type="hidden" name="remove" value="true" />
          <button type="submit" disabled={pending} className="text-xs font-semibold text-red-800 underline underline-offset-2">Remove portrait</button>
        </form>
      )}
      {state.error && <p role="alert" className="text-sm text-red-800">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-emerald-800">{state.ok}</p>}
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
  return (
    <form action={action} key={JSON.stringify(state)} className="mt-3 grid gap-2 sm:grid-cols-[1fr_150px_1fr_auto]">
      <input name="brand_name" required placeholder="Brand promoted" defaultValue={(state.values?.brand_name as string) ?? ""} className={inputCls} />
      <input name="promoted_on" type="date" required defaultValue={(state.values?.promoted_on as string) ?? ""} className={inputCls} />
      <input name="post_url" placeholder="Post link (optional)" defaultValue={(state.values?.post_url as string) ?? ""} className={inputCls} />
      <PendingButton pending={pending} className={btnPrimary}>Add</PendingButton>
      {state.error && <p className="text-sm text-red-600 sm:col-span-4">{state.error}</p>}
    </form>
  );
}
