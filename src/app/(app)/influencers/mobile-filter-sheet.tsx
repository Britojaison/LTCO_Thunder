"use client";

import { useState, type ReactNode } from "react";

export function MobileFilterSheet({
  activeCount,
  iconOnly = false,
  children,
}: {
  activeCount: number;
  iconOnly?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Filter influencers"
        className={
          iconOnly
            ? `relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border transition ${
                activeCount > 0
                  ? "border-[#FB923C] bg-[#FFF0E3] text-[#FB923C]"
                  : "border-[#E5E7EB] bg-white text-[#475569]"
              }`
            : "creator-control min-h-[44px]"
        }
      >
        {iconOnly ? (
          <>
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
            </svg>
            {activeCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FB923C] px-1 text-[10px] font-semibold text-white">
                {activeCount}
              </span>
            )}
          </>
        ) : (
          <>
            <span>Filters</span>
            {activeCount > 0 && <span className="creator-count">{activeCount}</span>}
          </>
        )}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[1100] bg-black/35 backdrop-blur-[2px]"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filter influencers"
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 max-h-[84dvh] overflow-y-auto rounded-t-[24px] border-t border-[#E4E4E7] bg-white px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-3 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#18181B]">Filters</h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-xs font-medium text-[#64748B] hover:bg-[#F4F4F5]"
              >
                Close
              </button>
            </div>
            <div onSubmit={() => setOpen(false)}>{children}</div>
          </div>
        </div>
      )}
    </div>
  );
}
