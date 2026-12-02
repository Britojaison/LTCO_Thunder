"use client";

import type { ComponentProps } from "react";
import { FormLoader } from "@/components/ui/form-loader";

export function AutoSubmitSelect(props: ComponentProps<"select">) {
  return (
    <span className="relative inline-flex items-center">
      <select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()} />
      <FormLoader message="Saving campaign" className="pointer-events-none absolute right-2 bg-white" />
    </span>
  );
}
