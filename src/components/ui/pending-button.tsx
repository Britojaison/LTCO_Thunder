import type { ComponentProps } from "react";
import { ThunderLoader } from "./thunder-loader";

type PendingButtonProps = ComponentProps<"button"> & { pending: boolean };

export function PendingButton({ pending, children, disabled, ...props }: PendingButtonProps) {
  return (
    <button {...props} disabled={disabled || pending} aria-busy={pending || undefined}>
      <span className="relative inline-grid align-middle">
        <span className={`inline-flex items-center ${pending ? "opacity-0" : ""}`}>{children}</span>
        {pending && (
          <span className="pointer-events-none absolute inset-0 grid place-items-center">
            <ThunderLoader
              variant="inline"
              logoSize={16}
              showProgress={false}
              showText={false}
              aria-hidden="true"
              className="[.text-white_&]:bg-white"
            />
          </span>
        )}
      </span>
    </button>
  );
}
