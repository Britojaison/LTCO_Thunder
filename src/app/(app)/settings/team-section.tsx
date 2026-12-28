"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { PendingButton } from "@/components/ui/pending-button";
import { inviteAction, removeMemberAction, revokeInviteAction, type State } from "./actions";

type Member = { user_id: string; full_name: string | null; email: string; joined_at: string };
type Invite = {
  id: string;
  email: string;
  token: string;
  created_at: string;
  expires_at: string;
  expired: boolean;
};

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

function CopyLink({ link, email, agency }: { link: string; email: string; agency: string }) {
  const [copied, setCopied] = useState(false);
  const text = `You're invited to join ${agency} on Thunder. Sign in or create an account with ${email}, then open: ${link}`;
  return (
    <span className="flex flex-wrap items-center gap-3 text-xs">
      <button
        type="button"
        className="font-medium text-[#F97316] hover:underline"
        onClick={async () => {
          await navigator.clipboard.writeText(link);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copied!" : "Copy link"}
      </button>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(text)}`}
        target="_blank"
        rel="noreferrer"
        className="font-medium text-[#15803D] hover:underline"
      >
        WhatsApp
      </a>
      <a
        href={`mailto:${email}?subject=${encodeURIComponent(`Join ${agency} on Thunder`)}&body=${encodeURIComponent(text)}`}
        className="font-medium text-[#526174] hover:underline"
      >
        Email
      </a>
    </span>
  );
}

export function TeamSection({
  members,
  invites,
  me,
  siteUrl,
  agency,
}: {
  members: Member[];
  invites: Invite[];
  me: string;
  siteUrl: string;
  agency: string;
}) {
  const [inv, inviteFormAction, inviting] = useActionState<State, FormData>(inviteAction, {});
  const [busy, start] = useTransition();
  const [removeError, setRemoveError] = useState<string>();
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [confirmMember, setConfirmMember] = useState<Member | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpenId) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpenId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpenId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpenId]);

  useEffect(() => {
    if (!inviteOpen && !confirmMember) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setInviteOpen(false);
        setConfirmMember(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [inviteOpen, confirmMember]);

  return (
    <div className="space-y-5">
      <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1C1917]">
              Team Members ({members.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#78716C]">
              Everyone in the team has full access to workspace campaigns, influencers, and reports.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[#FB923C] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#F97316]"
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M8 3.25v9.5M3.25 8h9.5" />
            </svg>
            <span>Invite Member</span>
          </button>
        </div>

        {removeError && (
          <p className="mt-3 rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {removeError}
          </p>
        )}

        <div className="mt-5 overflow-x-auto rounded-[14px] border border-[#E5E7EB]">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-[#E5E7EB] bg-[#F9FBFA] text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Email</th>
                <th className="w-[140px] px-4 py-3">Joined</th>
                <th className="w-[72px] px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] bg-[#FFFFFF]">
              {members.map((m) => {
                const isMe = m.user_id === me;
                const displayName = m.full_name?.trim() || m.email;
                const initials = getInitials(m.full_name, m.email);
                return (
                  <tr key={m.user_id} className="transition-colors hover:bg-[#F9FBFA]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFE5CE] text-[11px] font-semibold text-[#B9540C]"
                        >
                          {initials}
                        </span>
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium text-[#1C1917]">
                            {displayName}
                          </span>
                          {isMe && (
                            <span className="inline-flex shrink-0 rounded-full border border-[#FED7AA] bg-[#FFF7ED] px-2 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                              You
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[#526174]">{m.email}</td>
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-[#78716C]">
                      {new Date(m.joined_at).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!isMe ? (
                        <div
                          ref={menuOpenId === m.user_id ? menuRef : undefined}
                          className="relative inline-block text-left"
                        >
                          <button
                            type="button"
                            aria-label={`Actions for ${displayName}`}
                            aria-haspopup="menu"
                            aria-expanded={menuOpenId === m.user_id}
                            onClick={() =>
                              setMenuOpenId((prev) => (prev === m.user_id ? null : m.user_id))
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#6B7280] transition-colors hover:bg-[#F3F4F6] hover:text-[#1C1917]"
                          >
                            <svg
                              className="h-4 w-4"
                              viewBox="0 0 24 24"
                              fill="currentColor"
                              aria-hidden="true"
                            >
                              <circle cx="12" cy="5" r="1.75" />
                              <circle cx="12" cy="12" r="1.75" />
                              <circle cx="12" cy="19" r="1.75" />
                            </svg>
                          </button>

                          {menuOpenId === m.user_id && (
                            <div
                              role="menu"
                              className="absolute right-0 top-full z-30 mt-1 w-40 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-1 shadow-md"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenuOpenId(null);
                                  setConfirmMember(m);
                                }}
                                className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#DC2626] transition-colors hover:bg-rose-50"
                              >
                                Remove member
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#9CA3AF]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {invites.length > 0 && (
          <div className="mt-6 border-t border-[#E5E7EB] pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
              Pending Invites ({invites.length})
            </h3>
            <ul className="mt-2.5 divide-y divide-[#F3F4F6]">
              {invites.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[#1C1917]">{i.email}</span>
                    {i.expired ? (
                      <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                        Expired
                      </span>
                    ) : (
                      <span className="text-[#78716C]">
                        expires {new Date(i.expires_at).toLocaleDateString("en-IN")}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    {!i.expired && (
                      <CopyLink
                        link={`${siteUrl}/invite/${i.token}`}
                        email={i.email}
                        agency={agency}
                      />
                    )}
                    <form action={revokeInviteAction}>
                      <input type="hidden" name="id" value={i.id} />
                      <SubmitButton className="text-xs font-medium text-[#6B7280] hover:text-[#DC2626]">
                        Revoke
                      </SubmitButton>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-[#78716C]">
              To renew an expired invite, create it again for the same email.
            </p>
          </div>
        )}
      </section>

      {/* Invite Member Modal */}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInviteOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Invite Member"
            className="w-full max-w-md rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#1C1917]">Invite Member</h3>
              <button
                type="button"
                aria-label="Close invite modal"
                onClick={() => setInviteOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#1C1917]"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>

            <p className="mt-1 text-xs text-[#78716C]">
              They sign in or create an account with that exact email, open the link, and join. Links last 14 days.
            </p>

            <form action={inviteFormAction} className="mt-4 space-y-3">
              <div>
                <label htmlFor="invite-email" className="block text-xs font-medium text-[#1C1917]">
                  Teammate email
                </label>
                <input
                  id="invite-email"
                  name="email"
                  type="email"
                  required
                  placeholder="teammate@agency.com"
                  className="mt-1.5 h-10 w-full rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm text-[#1C1917] placeholder:text-[#9CA3AF] focus:border-[#FB923C] focus:outline-none focus:ring-2 focus:ring-[#FB923C]/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="h-9 rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#1C1917] hover:bg-[#F9FBFA]"
                >
                  Close
                </button>
                <PendingButton
                  pending={inviting}
                  className="inline-flex h-9 items-center justify-center rounded-[10px] bg-[#FB923C] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#F97316] disabled:opacity-50"
                >
                  Create invite link
                </PendingButton>
              </div>
            </form>

            {inv.error && (
              <p className="mt-3 rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {inv.error}
              </p>
            )}

            {inv.link && (
              <div className="mt-4 rounded-[12px] border border-emerald-200 bg-emerald-50/50 p-3.5 text-xs">
                <p className="font-medium text-emerald-800">{inv.ok}. Send them this link:</p>
                <code className="my-1.5 block break-all rounded bg-white px-2 py-1.5 text-[11px] text-[#1C1917]">
                  {inv.link}
                </code>
                <CopyLink link={inv.link} email={inv.email ?? ""} agency={agency} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Remove Member Confirmation Modal */}
      {confirmMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmMember(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm member removal"
            className="w-full max-w-md rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-lg"
          >
            <h3 className="text-base font-semibold text-[#1C1917]">
              Remove {confirmMember.full_name || confirmMember.email}?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#78716C]">
              They will lose workspace access immediately. Their campaigns and deals remain intact without a POC/owner, and this removal is recorded in the Activity Log.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmMember(null)}
                className="h-9 rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#1C1917] hover:bg-[#F9FBFA]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  start(async () => {
                    const r = await removeMemberAction(confirmMember.user_id);
                    setRemoveError(r.error);
                    setConfirmMember(null);
                  })
                }
                className="h-9 rounded-[10px] bg-[#DC2626] px-4 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? "Removing..." : "Remove member"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
