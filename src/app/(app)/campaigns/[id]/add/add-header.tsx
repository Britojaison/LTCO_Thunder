"use client";

import Link from "next/link";
import { useState } from "react";
import { btnPrimary } from "@/components/ui";
import { QuickAdd } from "../../quick-add";

export function AddHeader({
  campaignId,
  campaignName,
  products,
  defaultOpen,
  defaultHandle,
}: {
  campaignId: string;
  campaignName: string;
  products: string[];
  defaultOpen: boolean;
  defaultHandle: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3 md:items-end">
        <div className="flex flex-wrap items-center gap-3 md:justify-self-start">
          <button type="button" onClick={() => setOpen((o) => !o)} className={btnPrimary}>
            Quick add
          </button>
        </div>

        <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-[#18181B] sm:text-[36px] md:justify-self-center">
          {campaignName}
        </h1>

        <div className="flex items-center md:justify-self-end">
          <Link
            href={`/campaigns/${campaignId}`}
            className="inline-flex items-center rounded-full px-3 py-1.5 text-sm font-normal leading-none text-[#475569] transition hover:bg-[#F8F9FB] hover:text-[#18181B] sm:text-base"
          >
            Close
          </Link>
        </div>
      </div>

      <QuickAdd
        campaignId={campaignId}
        products={products}
        defaultHandle={defaultHandle}
        open={open}
        onOpenChange={setOpen}
        hideTrigger
      />
    </div>
  );
}
