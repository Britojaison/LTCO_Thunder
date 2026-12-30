"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { InstagramFill } from "@/components/instagram";
import { SetReminderButton } from "@/components/reminders/set-reminder-button";
import { PendingButton } from "@/components/ui/pending-button";
import { quickAddAction, type QuickAddState } from "../actions";
import { DuplicateCampaignDialog } from "../campaign-card-menu";

export function MobileCampaignActionsBar({
  campaignId,
  campaignName,
  products,
}: {
  campaignId: string;
  campaignName: string;
  products: string[];
}) {
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setAddSheetOpen(true)}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#FB923C] px-4 text-xs font-semibold text-white transition hover:bg-[#F97316] active:scale-[0.98]"
        >
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>Add Influencer</span>
        </button>

        <Link
          href={`/campaigns/${campaignId}/report`}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] bg-white px-3.5 text-xs font-medium text-[#1C1917] transition active:scale-[0.98]"
        >
          Client Report
        </Link>

        <Link
          href={`/import?campaignId=${campaignId}`}
          aria-label="Import influencers"
          title="Import"
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#1C1917] transition active:scale-[0.98]"
        >
          Import
        </Link>

        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            aria-label="More campaign actions"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex h-[42px] w-[42px] items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#475569] transition hover:text-[#1C1917]"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="5" r="1.8" />
              <circle cx="12" cy="12" r="1.8" />
              <circle cx="12" cy="19" r="1.8" />
            </svg>
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-12 z-40 w-48 max-w-[calc(100vw-32px)] rounded-2xl border border-[#E5E7EB] bg-white p-1.5 shadow-xl"
            >
              <Link
                href={`/campaigns/${campaignId}/edit`}
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 text-xs font-medium text-[#1C1917] hover:bg-[#F7F8F8]"
              >
                Edit Campaign
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setDupOpen(true);
                }}
                className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-medium text-[#1C1917] hover:bg-[#F7F8F8]"
              >
                Duplicate Campaign
              </button>
              <div className="px-1 py-1">
                <SetReminderButton
                  prefill={{
                    campaignId,
                    defaultTitle: `Follow up on ${campaignName}`,
                    defaultPreset: "in_2_days",
                  }}
                  className="min-h-[38px] w-full justify-start rounded-xl border-0 bg-transparent px-2 text-xs font-medium text-[#1C1917] shadow-none hover:bg-[#F7F8F8]"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <DuplicateCampaignDialog
        open={dupOpen}
        onClose={() => setDupOpen(false)}
        campaignId={campaignId}
        campaignName={campaignName}
      />

      {addSheetOpen && (
        <MobileAddInfluencerSheet
          campaignId={campaignId}
          products={products}
          onClose={() => setAddSheetOpen(false)}
        />
      )}
    </>
  );
}

function MobileAddInfluencerSheet({
  campaignId,
  products,
  onClose,
}: {
  campaignId: string;
  products: string[];
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"quick" | "databank">("quick");
  const [showOptional, setShowOptional] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const dragStartY = useRef<number | null>(null);

  const [state, action, pending] = useActionState<QuickAddState, FormData>(
    quickAddAction.bind(null, campaignId),
    {},
  );
  const v = state.values ?? {};
  const s = (k: string) => (v[k] as string | undefined) ?? "";

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (dirty && !state.result) setConfirmDiscard(true);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dirty, onClose, state.result]);

  const requestClose = () => {
    if (dirty && !state.result) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  if (typeof document === "undefined") return null;

  const r = state.result;

  return createPortal(
    <div
      className="fixed inset-0 z-[1250] bg-black/35 backdrop-blur-[3px] md:hidden"
      onClick={requestClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add influencer to campaign"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: dragOffset > 0 ? `translateY(${dragOffset}px)` : undefined,
        }}
        className="fixed inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[24px] border-t border-[#E5E7EB] bg-white shadow-2xl transition-transform duration-150"
      >
        {/* Swipe Handle & Header */}
        <div
          onPointerDown={(e) => {
            dragStartY.current = e.clientY;
          }}
          onPointerMove={(e) => {
            if (dragStartY.current === null) return;
            const delta = Math.max(0, e.clientY - dragStartY.current);
            setDragOffset(delta);
          }}
          onPointerUp={() => {
            if (dragOffset > 80) {
              setDragOffset(0);
              dragStartY.current = null;
              requestClose();
              return;
            }
            setDragOffset(0);
            dragStartY.current = null;
          }}
          onPointerCancel={() => {
            setDragOffset(0);
            dragStartY.current = null;
          }}
          className="shrink-0 touch-none px-4 pb-3 pt-3"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" />
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#1C1917]">Add Influencer</h2>
            <button
              type="button"
              onClick={requestClose}
              className="inline-flex min-h-[36px] items-center rounded-full px-3 text-xs font-medium text-[#6B7280]"
            >
              Close
            </button>
          </div>

          {/* Two Mode Options */}
          <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F7F8F8] p-1">
            <button
              type="button"
              onClick={() => setTab("databank")}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
                tab === "databank"
                  ? "bg-white text-[#1C1917] shadow-xs"
                  : "text-[#6B7280]"
              }`}
            >
              Select from Databank
            </button>
            <button
              type="button"
              onClick={() => setTab("quick")}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
                tab === "quick"
                  ? "bg-white text-[#FB923C] shadow-xs"
                  : "text-[#6B7280]"
              }`}
            >
              Quick Add Influencer
            </button>
          </div>
        </div>

        {/* Unsaved Changes Warning */}
        {confirmDiscard && (
          <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span>Discard unsaved influencer details?</span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="font-medium text-[#6B7280]"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={onClose}
                className="font-semibold text-[#DC2626]"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Sheet Body */}
        {tab === "databank" ? (
          <div className="flex-1 overflow-y-auto px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-2">
            <div className="rounded-[16px] border border-[#E5E7EB] bg-[#F7F8F8] p-4 text-center">
              <p className="text-sm font-medium text-[#1C1917]">
                Browse your workspace influencer databank
              </p>
              <p className="mt-1 text-xs text-[#6B7280]">
                Filter by niche, followers, city, or favourites and add multiple creators at once.
              </p>
              <Link
                href={`/campaigns/${campaignId}/add`}
                onClick={onClose}
                className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#FB923C] px-4 text-sm font-semibold text-white"
              >
                Open Influencer Databank
              </Link>
            </div>
          </div>
        ) : (
          <form
            action={action}
            key={JSON.stringify(state)}
            onInput={() => {
              setDirty(true);
              setConfirmDiscard(false);
            }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-4">
              {r && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  {r.alreadyInCampaign
                    ? `@${r.handle} is already in this campaign. `
                    : `${r.created ? "Created" : "Found"} @${r.handle} and added as Shortlisted. `}
                  <Link href={`/campaigns/${campaignId}/deals/${r.dealId}`} className="font-semibold underline">
                    Open deal
                  </Link>
                </div>
              )}
              {state.error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {state.error}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569]">
                  Instagram Handle or URL *
                </label>
                <div className="flex items-center gap-2">
                  <input
                    name="handle"
                    required
                    placeholder="@handle or profile link"
                    defaultValue={s("handle")}
                    className="h-11 min-w-0 flex-1 rounded-xl border border-[#E5E7EB] bg-[#F7F8F8] px-3 text-sm text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                  />
                  <InstagramFill compact />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569]">Name</label>
                  <input
                    name="name"
                    placeholder="Creator name"
                    defaultValue={s("name")}
                    className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8F8] px-3 text-sm text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569]">Followers</label>
                  <input
                    name="followers"
                    inputMode="numeric"
                    placeholder="e.g. 50000"
                    defaultValue={s("followers")}
                    className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8F8] px-3 text-sm text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569]">City</label>
                <input
                  name="city"
                  placeholder="City"
                  defaultValue={s("city")}
                  className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8F8] px-3 text-sm text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                />
              </div>

              {/* Expandable Optional Fields */}
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8F8]">
                <button
                  type="button"
                  onClick={() => setShowOptional((v) => !v)}
                  aria-expanded={showOptional}
                  className="flex min-h-[42px] w-full items-center justify-between px-3 text-xs font-semibold text-[#1C1917]"
                >
                  <span>Optional Contact, Niches &amp; Pricing</span>
                  <span className="text-[#FB923C]">{showOptional ? "Hide" : "Show"}</span>
                </button>

                {showOptional && (
                  <div className="space-y-2.5 border-t border-[#E5E7EB] p-3">
                    <input
                      name="phone"
                      placeholder="Phone / WhatsApp"
                      defaultValue={s("phone")}
                      className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                    />
                    <input
                      name="niche_tags"
                      placeholder="Niches (comma separated)"
                      defaultValue={s("niche_tags")}
                      className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                    />
                    <input
                      name="product"
                      list="mobile-quick-products"
                      placeholder="Product (optional)"
                      defaultValue={s("product")}
                      className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                    />
                    <datalist id="mobile-quick-products">
                      {products.map((p) => (
                        <option key={p} value={p} />
                      ))}
                    </datalist>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        name="client_price"
                        inputMode="numeric"
                        placeholder="Client cost ₹"
                        defaultValue={s("client_price")}
                        className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                      />
                      <input
                        name="payout"
                        inputMode="numeric"
                        placeholder="Payout ₹"
                        defaultValue={s("payout")}
                        className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Pinned Sheet Footer */}
            <div className="shrink-0 border-t border-[#E5E7EB] bg-white px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-3">
              <PendingButton
                pending={pending}
                className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-[#FB923C] px-4 text-sm font-semibold text-white transition hover:bg-[#F97316] disabled:opacity-60"
              >
                Add to Campaign
              </PendingButton>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
