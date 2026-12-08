"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { PendingButton } from "./pending-button";

export function SubmitButton(props: ComponentProps<"button">) {
  const { pending } = useFormStatus();
  return <PendingButton type="submit" {...props} pending={pending} />;
}
