"use client";

import { useActionState } from "react";
import { PendingButton } from "@/components/ui/pending-button";
import { briefSearchAction, type FormState } from "./actions";
import { inputCls } from "@/components/ui";

export function BriefSearchForm({ initial, enabled, view }: { initial?: string; enabled: boolean; view?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(briefSearchAction, {});
  const value = (state.values?.brief as string | undefined) ?? initial ?? "";
  return (
    <form action={action} className="flex flex-col gap-2" key={value}>
      {view && <input type="hidden" name="view" value={view} />}
      <label htmlFor="creator-brief" className="text-sm font-semibold">Campaign brief</label>
      <input
        id="creator-brief"
        name="brief"
        defaultValue={value}
        disabled={!enabled}
        placeholder={enabled ? "Describe the brief: “Tamil mom creators in Coimbatore, 20k–100k, under ₹10k a reel”" : "Brief search needs ANTHROPIC_API_KEY in the environment variables"}
        className={`${inputCls} flex-1`}
      />
      <PendingButton pending={pending} disabled={!enabled} className="creator-control creator-primary self-start">
        Find matches
      </PendingButton>
      {state.error && <p className="text-sm text-red-600 sm:basis-full">{state.error}</p>}
    </form>
  );
}
