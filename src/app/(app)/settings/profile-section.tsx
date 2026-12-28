"use client";

import { useActionState, useState } from "react";
import { PendingButton } from "@/components/ui/pending-button";
import { myNameAction, type State } from "./actions";

function getInitials(name: string | null | undefined, email: string): string {
  const source = (name ?? "").trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }
  return (email.split("@")[0] ?? "U").slice(0, 2).toUpperCase();
}

export function ProfileSection({
  fullName,
  email,
}: {
  fullName: string | null;
  email: string;
}) {
  const [state, action, pending] = useActionState<State, FormData>(myNameAction, {});
  const [nameInput, setNameInput] = useState(fullName ?? "");
  const initials = getInitials(nameInput || fullName, email);

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
        {/* User Summary */}
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#FFE5CE] text-lg font-semibold text-[#B9540C]"
          >
            {initials}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-[#1C1917]">
              {nameInput.trim() || fullName || email}
            </h2>
            <p className="mt-0.5 truncate text-sm text-[#78716C]">{email}</p>
          </div>
        </div>
      </div>

      <form action={action} className="mt-6 max-w-xl space-y-4 border-t border-[#E5E7EB] pt-6">
        <div>
          <label htmlFor="profile-full-name" className="block text-xs font-medium text-[#1C1917]">
            Full name
          </label>
          <p className="mt-0.5 text-xs text-[#78716C]">
            Shown on campaigns, deals, and contact logs across your workspace.
          </p>
          <input
            id="profile-full-name"
            name="full_name"
            type="text"
            required
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Your name"
            className="mt-2 h-10 w-full rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm text-[#1C1917] placeholder:text-[#9CA3AF] focus:border-[#FB923C] focus:outline-none focus:ring-2 focus:ring-[#FB923C]/20"
          />
        </div>

        <div>
          <label htmlFor="profile-email" className="block text-xs font-medium text-[#1C1917]">
            Email address
          </label>
          <input
            id="profile-email"
            type="email"
            value={email}
            disabled
            readOnly
            className="mt-1.5 h-10 w-full cursor-not-allowed rounded-[10px] border border-[#E5E7EB] bg-[#F9FBFA] px-3 text-sm text-[#78716C]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <PendingButton
            pending={pending}
            className="inline-flex h-9 items-center justify-center rounded-[10px] bg-[#FB923C] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#F97316] disabled:opacity-50"
          >
            Save Changes
          </PendingButton>
          {state.ok && <span className="text-xs font-medium text-[#15803D]">{state.ok}</span>}
          {state.error && <span className="text-xs font-medium text-[#DC2626]">{state.error}</span>}
        </div>
      </form>
    </section>
  );
}
