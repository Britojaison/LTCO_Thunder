"use client";

import { PendingButton } from "@/components/ui/pending-button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import type { FormState } from "./actions";
import { btnPrimary, btnSecondary, Card, Field, inputCls } from "@/components/ui";
import { CardColorPicker } from "./card-color-picker";
import { InfluencerCostsSection, type CampaignCostDealItem } from "./influencer-costs-section";

type Initial = {
  brand_id?: string; name?: string; brief?: string | null; objective?: string | null;
  start_date?: string | null; end_date?: string | null; status?: string; card_color?: string | null; poc_id?: string | null;
  deliverables?: { format: string; count: number }[];
};

export function CampaignForm({ action, deleteAction, brands, members, initial = {}, deals, cancelHref, submitLabel, headerTitle }: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  deleteAction?: () => Promise<{ error?: string }>;
  brands: { id: string; name: string }[];
  members: { user_id: string; name: string }[];
  initial?: Initial;
  deals?: CampaignCostDealItem[];
  cancelHref: string;
  submitLabel: string;
  headerTitle?: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedToast, setDeletedToast] = useState(false);
  const v = state.values;
  const s = (k: keyof Initial) => (v?.[k] as string | undefined) ?? ((initial[k] as string | null | undefined) ?? "");
  const deliv = (f: string) => (v?.[`deliv_${f}`] as string | undefined) ?? String(initial.deliverables?.find((d) => d.format === f)?.count ?? "");

  async function handleConfirmDelete() {
    if (!deleteAction) return;
    setDeleting(true);
    setDeleteError(null);
    const res = await deleteAction();
    if (res.error) {
      setDeleteError(res.error);
      setDeleting(false);
      return;
    }
    setConfirmOpen(false);
    setDeletedToast(true);
    router.push("/campaigns");
    router.refresh();
  }

  return (
    <form action={formAction} key={JSON.stringify(v ?? "init")} className="w-full space-y-5">
      {headerTitle && (
        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 truncate text-2xl font-semibold">{headerTitle}</h1>
          <PendingButton
            pending={pending || deleting}
            className="inline-flex h-[42px] shrink-0 items-center justify-center rounded-[12px] bg-[#FB923C] px-5 text-sm font-medium text-white transition hover:bg-[#F97316] disabled:opacity-50"
          >
            {submitLabel}
          </PendingButton>
        </div>
      )}
      {state.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Brand *">
            <select name="brand_id" required defaultValue={s("brand_id")} className={inputCls}>
              <option value="">Choose a brand</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="Campaign name *"><input name="name" required defaultValue={s("name")} className={inputCls} /></Field>
          <Field label="Start date"><input name="start_date" type="date" defaultValue={s("start_date")} className={inputCls} /></Field>
          <Field label="End date"><input name="end_date" type="date" defaultValue={s("end_date")} className={inputCls} /></Field>
          <Field label="Status">
            <select name="status" defaultValue={s("status") || "planning"} className={inputCls}>
              <option value="planning">Planning</option><option value="live">Live</option>
              <option value="completed">Completed</option><option value="archived">Archived</option>
            </select>
          </Field>
          <Field label="POC *" hint="Team member responsible for this campaign">
            <select name="poc_id" required defaultValue={s("poc_id")} className={inputCls}>
              <option value="">Choose a team member</option>
              {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
            </select>
          </Field>
          <Field label="Objective"><input name="objective" placeholder="e.g. Launch awareness in Tamil Nadu" defaultValue={s("objective")} className={inputCls} /></Field>
        </div>
        <div className="mt-3">
          <Field label="Brief" hint="Optional"><textarea name="brief" rows={5} defaultValue={s("brief")} className={inputCls} /></Field>
        </div>
        <div className="mt-4 border-t border-[#E4E4E7] pt-4">
          <CardColorPicker name="card_color" defaultValue={s("card_color") || null} />
        </div>
      </Card>
      <Card title="Deliverables required">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["reel", "Reels"], ["story", "Stories"], ["carousel", "Carousels"], ["collab", "Collab posts"]].map(([f, label]) => (
            <Field key={f} label={label}><input name={`deliv_${f}`} type="number" min={0} defaultValue={deliv(f)} className={inputCls} /></Field>
          ))}
        </div>
      </Card>
      {deals ? (
        <InfluencerCostsSection
          deals={deals}
          restoredJson={typeof v?.deal_costs_json === "string" ? v.deal_costs_json : undefined}
        />
      ) : (
        <p className="text-xs text-[#71717A]">Cost to client, cost to agency and profit are calculated from each influencer’s deal in this campaign.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!headerTitle && <PendingButton pending={pending || deleting} className={btnPrimary}>{submitLabel}</PendingButton>}
          <Link href={cancelHref} className={btnSecondary}>Cancel</Link>
        </div>
        {deleteAction && (
          <button
            type="button"
            disabled={pending || deleting}
            onClick={() => {
              setDeleteError(null);
              setConfirmOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-full border border-[#EF4444]/60 bg-[rgba(239,68,68,0.12)] px-4 py-2 text-sm font-medium text-[#F87171] transition hover:bg-[rgba(239,68,68,0.22)] disabled:opacity-50"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
            </svg>
            <span>Delete campaign</span>
          </button>
        )}
      </div>

      {deletedToast && (
        <div role="status" className="fixed bottom-5 right-5 z-50 rounded-2xl border border-emerald-500/30 bg-[#F8F9FB] px-4 py-3 text-sm text-[#4ADE80] shadow-xl">
          Campaign deleted. Redirecting to Campaigns…
        </div>
      )}

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-campaign-title"
            className="w-full max-w-md rounded-2xl border border-[#E4E4E7] bg-[#F8F9FB] p-6 shadow-2xl"
          >
            <h2 id="delete-campaign-title" className="text-lg font-semibold text-[#18181B]">
              Delete {initial.name || "this campaign"}?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#71717A]">
              Removing this campaign cannot be undone and will unlink its assigned influencers.
            </p>
            {deleteError && <p role="alert" className="mt-3 text-sm text-[#DC2626]">{deleteError}</p>}
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmOpen(false)}
                className="rounded-full border border-[#E4E4E7] bg-[#F8F9FB] px-4 py-2 text-sm font-medium text-[#18181B] transition hover:bg-[#27272F] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="rounded-full bg-[#DC2626] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {deleting ? "Deleting…" : "Delete campaign"}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
