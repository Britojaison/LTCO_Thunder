"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { useActionState, useState } from "react";
import { updatePostUrlAction, type FormState } from "../../../deal-actions";
import { btnPrimary, btnSecondary, inputCls } from "@/components/ui";

export function EditPostUrlForm({ postId, currentUrl }: { postId: string; currentUrl: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(
    updatePostUrlAction.bind(null, postId),
    {},
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-xs font-medium text-[#526174] hover:text-[#18181B]"
      >
        Edit link
      </button>
    );
  }

  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-2">
      <input
        name="url"
        type="url"
        required
        aria-label="Edit Instagram Reel URL"
        defaultValue={(state.values?.url as string) ?? currentUrl}
        className={`${inputCls} min-w-[220px] flex-1`}
      />
      <PendingButton pending={pending} className={btnPrimary}>
        Save link
      </PendingButton>
      <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>
        Cancel
      </button>
      {state.error && <p className="w-full text-xs text-red-600">{state.error}</p>}
      {state.ok && <p className="w-full text-xs text-emerald-700">{state.ok}</p>}
    </form>
  );
}
