"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { useActionState, useEffect } from "react";
import { createWorkspaceAction, type OnboardingState } from "./actions";

export function OnboardingForm() {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(createWorkspaceAction, {});
  useEffect(() => { if (state.redirectTo) window.location.replace(state.redirectTo); }, [state.redirectTo]);
  const busy = pending || Boolean(state.redirectTo);
  return (
    <form action={action} className="space-y-3">
      <label className="block">
        <span className="text-sm text-zinc-600">Your name</span>
        <input name="fullName" className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2" />
      </label>
      <label className="block">
        <span className="text-sm text-zinc-600">Agency name</span>
        <input name="name" required maxLength={120} className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2" />
      </label>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <PendingButton pending={busy} className="w-full rounded-lg bg-[#FF7A1A] px-3 py-2.5 font-semibold text-white transition hover:bg-[#e86b10] disabled:opacity-50">
        Create workspace
      </PendingButton>
    </form>
  );
}
