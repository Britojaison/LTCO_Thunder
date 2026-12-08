"use client";

import { useFormStatus } from "react-dom";
import { ThunderLoader } from "./thunder-loader";

export function FormLoader({ message, className }: { message: string; className?: string }) {
  const { pending } = useFormStatus();
  return pending ? (
    <ThunderLoader variant="inline" logoSize={16} showProgress={false} showText={false} message={message} className={className} />
  ) : null;
}
