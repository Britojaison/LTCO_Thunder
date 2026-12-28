"use client";

import type { ComponentProps } from "react";
import { FormLoader } from "@/components/ui/form-loader";

export function SelectChevron() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
    >
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AutoSubmitSelect({ pendingMessage = "Saving campaign", ...props }: ComponentProps<"select"> & { pendingMessage?: string }) {
  return (
    <span className="relative inline-flex items-center">
      <select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()} />
      <FormLoader message={pendingMessage} className="pointer-events-none absolute right-2" />
    </span>
  );
}
