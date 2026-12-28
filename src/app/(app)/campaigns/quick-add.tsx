"use client";

import { PendingButton } from "@/components/ui/pending-button";
import Link from "next/link";
import { useActionState, useState } from "react";
import { quickAddAction, type QuickAddState } from "./actions";
import { btnPrimary, btnSecondary, inputCls } from "@/components/ui";
import { InstagramFill } from "@/components/instagram";

/** Add a brand-new (or existing) influencer to this campaign without leaving it. */
export function QuickAdd({
  campaignId,
  defaultOpen = false,
  defaultHandle = "",
  products = [],
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: {
  campaignId: string;
  defaultOpen?: boolean;
  defaultHandle?: string;
  products?: string[];
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  hideTrigger?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [state, action, pending] = useActionState<QuickAddState, FormData>(quickAddAction.bind(null, campaignId), {});
  const v = state.values ?? (state.result ? {} : { handle: defaultHandle });
  const s = (k: string) => (v[k] as string | undefined) ?? "";

  if (!open) {
    if (hideTrigger) return null;
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnSecondary}>
        Quick add new influencer
      </button>
    );
  }

  const r = state.result;
  return (
    <div className="glass-card rounded-[20px] p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-medium text-[#18181B]">Quick add to this campaign</h2>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[#64748B] hover:text-[#18181B] hover:underline">Close</button>
      </div>
      {r && (
        <p className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-[#059669]">
          {r.alreadyInCampaign
            ? <>@{r.handle} is already in this campaign. </>
            : <>{r.created ? "Created" : "Found"} @{r.handle} and added to this campaign as Shortlisted. </>}
          <Link href={`/campaigns/${campaignId}/deals/${r.dealId}`} className="font-medium underline text-emerald-200">Open deal</Link>
          <span className="text-[#059669]"> · or add the next one below</span>
        </p>
      )}
      {state.error && <p className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{state.error}</p>}
      <form action={action} key={JSON.stringify(state)} className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <input name="handle" required autoFocus placeholder="@handle or profile link *" defaultValue={s("handle")} className={inputCls} />
        <InstagramFill compact />
        <input name="name" placeholder="Name" defaultValue={s("name")} className={inputCls} />
        <input name="followers" inputMode="numeric" placeholder="Followers" defaultValue={s("followers")} className={inputCls} />
        <input name="city" placeholder="City" defaultValue={s("city")} className={inputCls} />
        <input name="phone" placeholder="Phone / WhatsApp" defaultValue={s("phone")} className={inputCls} />
        <input name="niche_tags" placeholder="Niches (comma separated)" defaultValue={s("niche_tags")} className={inputCls} />
        <input name="product" list="quick-products" placeholder="Product (optional)" defaultValue={s("product")} className={inputCls} />
        <datalist id="quick-products">{products.map((p) => <option key={p} value={p} />)}</datalist>
        <input name="client_price" inputMode="numeric" placeholder="Cost to client ₹ (optional)" defaultValue={s("client_price")} className={inputCls} />
        <input name="payout" inputMode="numeric" placeholder="Payout ₹ (optional)" defaultValue={s("payout")} className={inputCls} />
        <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-3">
          <PendingButton pending={pending} className={btnPrimary}>Add to campaign</PendingButton>
          <span className="text-xs text-[#64748B]">
            If the handle is already in your databank, the existing profile is used. Fill in the full profile later from the influencer page.
          </span>
        </div>
      </form>
    </div>
  );
}
