"use client";

import { useState, useTransition } from "react";
import { isValidInvoiceUrl } from "@/lib/import/payment-status";
import { updateInvoiceLinkAction } from "@/app/(app)/campaigns/deal-actions";

const iconProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  viewBox: "0 0 24 24",
  "aria-hidden": true as const,
};

function ExternalLinkIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps} className={className}>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps} className={className}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps} className={className}>
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps} className={className}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps} className={className}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function XIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps} className={className}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

export function InvoiceLinkControl({
  dealId,
  invoicePath,
  resolvedUrl,
  compact = false,
}: {
  dealId: string;
  invoicePath?: string | null;
  resolvedUrl?: string | null;
  compact?: boolean;
}) {
  const effectiveUrl =
    resolvedUrl || (invoicePath && isValidInvoiceUrl(invoicePath) ? invoicePath : null);
  const initialDraft = invoicePath && isValidInvoiceUrl(invoicePath) ? invoicePath : "";

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initialDraft);
  const [error, setError] = useState<string>();
  const [busy, start] = useTransition();

  const openEditor = () => {
    setDraft(invoicePath && isValidInvoiceUrl(invoicePath) ? invoicePath : "");
    setError(undefined);
    setEditing(true);
  };

  const save = () => {
    const trimmed = draft.trim();
    if (trimmed && !isValidInvoiceUrl(trimmed)) {
      setError("Enter a valid invoice URL starting with https:// or http://.");
      return;
    }
    setError(undefined);
    start(async () => {
      const res = await updateInvoiceLinkAction(dealId, trimmed || null);
      if (res.error) {
        setError(res.error);
      } else {
        setEditing(false);
      }
    });
  };

  const remove = () => {
    setError(undefined);
    start(async () => {
      const res = await updateInvoiceLinkAction(dealId, null);
      if (res.error) {
        setError(res.error);
      } else {
        setDraft("");
        setEditing(false);
      }
    });
  };

  if (editing) {
    return (
      <div className={compact ? "min-w-[200px] space-y-1" : "space-y-1.5"}>
        <div className="flex items-center gap-1.5">
          <input
            type="url"
            value={draft}
            disabled={busy}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              } else if (e.key === "Escape") {
                setEditing(false);
                setError(undefined);
              }
            }}
            placeholder="https://..."
            aria-label="Invoice link URL"
            className="w-full min-w-0 rounded-md border border-[#E4DCCD] bg-white px-2 py-1 text-xs text-[#1C1917] placeholder:text-[#9CA3AF] focus:border-[#FF7A1A] focus:outline-none"
          />
          <button
            type="button"
            disabled={busy}
            onClick={save}
            title="Save invoice link"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#FB923C] text-white transition-colors hover:bg-[#F97316] disabled:opacity-50"
          >
            <CheckIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setEditing(false);
              setError(undefined);
            }}
            title="Cancel"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#E4DCCD] bg-white text-[#6B7280] transition-colors hover:text-[#1C1917] disabled:opacity-50"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>
        {error && <p className="text-[11px] text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {effectiveUrl ? (
          <>
            <a
              href={effectiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-[#E4DCCD] bg-white px-2 py-0.5 text-[11px] font-medium text-[#1C1917] no-underline transition-colors hover:border-[#FF7A1A]/50 hover:text-[#FF7A1A]"
            >
              <ExternalLinkIcon className="h-3 w-3 shrink-0" />
              <span>View Invoice</span>
            </a>
            <button
              type="button"
              disabled={busy}
              onClick={openEditor}
              title="Edit invoice link"
              aria-label="Edit invoice link"
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[#6B7280] transition-colors hover:bg-[#F5F1E8] hover:text-[#1C1917] disabled:opacity-50"
            >
              <PencilIcon className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={remove}
              title="Remove invoice link"
              aria-label="Remove invoice link"
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[#6B7280] transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
            >
              <TrashIcon className="h-3 w-3" />
            </button>
          </>
        ) : (
          <>
            <span className="text-xs text-[#6B7280]">No invoice</span>
            <button
              type="button"
              disabled={busy}
              onClick={openEditor}
              className="inline-flex items-center gap-0.5 rounded-md border border-dashed border-[#D6CFC2] px-1.5 py-0.5 text-[11px] font-medium text-[#6B7280] transition-colors hover:border-[#FF7A1A]/50 hover:text-[#FF7A1A] disabled:opacity-50"
            >
              <PlusIcon className="h-3 w-3" />
              <span>Add</span>
            </button>
          </>
        )}
      </div>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
