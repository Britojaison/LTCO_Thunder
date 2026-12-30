"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { btnPrimary, btnSecondary, inputCls } from "@/components/ui";
import { duplicateCampaignAction, togglePinCampaignAction } from "./actions";

const labelCls = "mb-1 block text-xs font-medium text-[#475569]";

export function PinBadgeIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="#FB923C"
      stroke="#FB923C"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label="Pinned campaign"
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

export function DuplicateCampaignDialog({
  open,
  onClose,
  campaignId,
  campaignName,
}: {
  open: boolean;
  onClose: () => void;
  campaignId: string;
  campaignName: string;
}) {
  if (!open || typeof document === "undefined") return null;
  return (
    <DuplicateCampaignDialogInner
      key={`${campaignId}-${campaignName}`}
      onClose={onClose}
      campaignId={campaignId}
      campaignName={campaignName}
    />
  );
}

function DuplicateCampaignDialogInner({
  onClose,
  campaignId,
  campaignName,
}: {
  onClose: () => void;
  campaignId: string;
  campaignName: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(`${campaignName} (Copy)`);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [copyInfluencers, setCopyInfluencers] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name for the duplicated campaign.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await duplicateCampaignAction(campaignId, {
        name: trimmed,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        copyInfluencers,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      onClose();
      if (res.id) {
        router.push(`/campaigns/${res.id}`);
      } else {
        router.refresh();
      }
    });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-campaign-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md space-y-4 rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="duplicate-campaign-title" className="text-base font-semibold text-[#1C1917]">
              Duplicate campaign
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Creates a new Planning campaign copying brand, objective, brief, deliverables, and card color.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg px-2 py-1 text-sm text-[#64748B] hover:bg-[#F4F4F5] hover:text-[#18181B]"
          >
            ×
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="dup-camp-name" className={labelCls}>
              New campaign name *
            </label>
            <input
              id="dup-camp-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
              required
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="dup-camp-start" className={labelCls}>
                Start date
              </label>
              <input
                id="dup-camp-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="dup-camp-end" className={labelCls}>
                End date
              </label>
              <input
                id="dup-camp-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FBFA] p-3 text-xs text-[#1C1917]">
            <input
              type="checkbox"
              checked={copyInfluencers}
              onChange={(e) => setCopyInfluencers(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#D4D4D8] accent-[#FB923C]"
            />
            <span>
              <span className="font-medium">Copy influencer assignments</span>
              <span className="block text-[#64748B]">
                Adds assigned influencers as Shortlisted. Reels, metrics, payments, and invoices are not copied.
              </span>
            </span>
          </label>
        </div>

        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btnSecondary} disabled={pending}>
            Cancel
          </button>
          <button type="submit" className={btnPrimary} disabled={pending}>
            {pending ? "Duplicating..." : "Duplicate campaign"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export function CampaignCardMenu({
  campaignId,
  campaignName,
  pinned,
  onPinChange,
}: {
  campaignId: string;
  campaignName: string;
  pinned: boolean;
  onPinChange?: (nextPinned: boolean) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinPending, startPinTransition] = useTransition();
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen && !pinError) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setPinError(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setPinError(null);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, pinError]);

  const handleTogglePin = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(false);
    setPinError(null);
    const prevPinned = pinned;
    const optimistic = !prevPinned;
    onPinChange?.(optimistic);
    startPinTransition(async () => {
      const res = await togglePinCampaignAction(campaignId);
      if (res.error) {
        onPinChange?.(prevPinned);
        setPinError(res.error);
        return;
      }
      if (typeof res.pinned === "boolean") {
        onPinChange?.(res.pinned);
      }
    });
  };

  return (
    <div ref={menuRef} className="relative z-20 inline-flex items-center">
      <button
        type="button"
        aria-label={`Campaign actions for ${campaignName}`}
        aria-expanded={menuOpen}
        disabled={pinPending}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setMenuOpen((v) => !v);
        }}
        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[#E5E7EB]/80 bg-[#FFFFFF]/80 text-[#475569] transition hover:border-[#D1D5DB] hover:bg-[#FFFFFF] hover:text-[#1C1917]"
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>

      {menuOpen && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-8 z-30 w-44 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-1 shadow-sm"
        >
          <button
            type="button"
            role="menuitem"
            onClick={handleTogglePin}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#1C1917] transition hover:bg-[#F9FBFA]"
          >
            <PinBadgeIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{pinned ? "Unpin campaign" : "Pin campaign"}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuOpen(false);
              setDupOpen(true);
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#1C1917] transition hover:bg-[#F9FBFA]"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0 text-[#64748B]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
              <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
            </svg>
            <span>Duplicate campaign</span>
          </button>
        </div>
      )}

      {pinError && (
        <div
          role="alert"
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-8 z-30 w-56 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 shadow-sm"
        >
          {pinError}
        </div>
      )}

      <DuplicateCampaignDialog
        open={dupOpen}
        onClose={() => setDupOpen(false)}
        campaignId={campaignId}
        campaignName={campaignName}
      />
    </div>
  );
}

export function DuplicateCampaignButton({
  campaignId,
  campaignName,
  className,
}: {
  campaignId: string;
  campaignName: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className ?? btnSecondary}
      >
        Duplicate
      </button>
      <DuplicateCampaignDialog
        open={open}
        onClose={() => setOpen(false)}
        campaignId={campaignId}
        campaignName={campaignName}
      />
    </>
  );
}
