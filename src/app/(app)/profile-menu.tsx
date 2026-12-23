"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { SubmitButton } from "@/components/ui/submit-button";
import { switchWorkspace } from "./actions";

function computeInitials(name: string | null, email: string): string {
  const cleanName = name?.trim() ?? "";
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    const first = Array.from(parts[0] ?? "")[0] ?? "";
    const second = parts.length > 1 ? (Array.from(parts[1] ?? "")[0] ?? "") : "";
    const joined = `${first}${second}`.toUpperCase();
    if (joined) return joined;
  }

  const local = (email.split("@")[0] ?? "").trim();
  if (local) {
    const segments = local.split(/[._-]+/).filter(Boolean);
    if (segments.length >= 2) {
      return `${Array.from(segments[0])[0] ?? ""}${Array.from(segments[1])[0] ?? ""}`.toUpperCase();
    }
    return Array.from(local).slice(0, 2).join("").toUpperCase();
  }
  return "U";
}

export function ProfileMenu({
  userName,
  userEmail,
  workspaceId,
  workspaceName,
  workspaces,
}: {
  userName: string | null;
  userEmail: string;
  workspaceId: string;
  workspaceName: string;
  workspaces: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const prefersReducedMotion = useReducedMotion();

  const initials = computeInitials(userName, userEmail);
  const displayName = userName?.trim() || userEmail.split("@")[0] || "Account";

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Profile and workspace"
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${displayName} · ${workspaceName}`}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex h-[35px] w-[35px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#FFE5CE] text-xs font-semibold text-[#B9540C] ring-1 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A] ${
          open
            ? "bg-[#FFD8B8] ring-[#FF7A1A]/45"
            : "ring-[#FF7A1A]/20 hover:bg-[#FFD8B8]"
        }`}
      >
        {initials}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Account and workspace"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: "easeOut" }}
            className="absolute right-0 top-full z-50 mt-2.5 w-[280px] max-w-[calc(100vw-2rem)] rounded-[16px] border border-[#E4DCCD] bg-[#FFFCF6] p-4 shadow-[0_4px_12px_rgba(28,25,23,0.05),0_12px_32px_rgba(28,25,23,0.08)]"
          >
            {/* Account Section */}
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FFE5CE] text-sm font-semibold text-[#B9540C] ring-1 ring-[#FF7A1A]/20"
              >
                {initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[#1C1917]">{displayName}</p>
                <p className="mt-0.5 truncate text-xs text-[#6B7280]">{userEmail}</p>
              </div>
            </div>

            {/* Subtle Divider */}
            <div className="my-3.5 border-t border-[#E9E3D9]" />

            {/* Workspace Section */}
            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                Workspace
              </p>
              <div className="flex items-center gap-2 text-[#1C1917]">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E4DCCD] bg-white text-[#6B7280]">
                  <svg
                    className="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 21h18" />
                    <path d="M5 21V7l8-4v18" />
                    <path d="M19 21V11l-6-4" />
                    <path d="M9 9h.01M9 13h.01M9 17h.01" />
                  </svg>
                </span>
                <span className="min-w-0 truncate text-sm font-medium text-[#1C1917]">
                  {workspaceName}
                </span>
              </div>

              {workspaces.length > 1 && (
                <form action={switchWorkspace} className="mt-2 flex items-center gap-2 pt-1">
                  <select
                    name="workspaceId"
                    defaultValue={workspaceId}
                    aria-label="Switch workspace"
                    className="min-w-0 flex-1 rounded-lg border border-[#E4DCCD] bg-white px-2.5 py-1.5 text-xs text-[#1C1917] focus:border-[#FF7A1A] focus:outline-none"
                  >
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  <SubmitButton className="rounded-full bg-[#FF7A1A] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#F06B0C]">
                    Go
                  </SubmitButton>
                </form>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
