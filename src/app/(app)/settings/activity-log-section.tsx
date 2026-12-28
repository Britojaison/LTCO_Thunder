"use client";

import { useMemo, useState } from "react";
import type { TeamEvent, TeamEventCategory } from "@/lib/services/team";

const PAGE_SIZE = 10;

const CATEGORY_LABELS: Record<TeamEventCategory, string> = {
  joined: "Joined",
  added: "Added",
  invited: "Invited",
  revoked: "Invite cancelled",
  removed: "Removed",
};

const CATEGORY_BADGE_CLS: Record<TeamEventCategory, string> = {
  joined: "border-emerald-200 bg-emerald-50 text-emerald-700",
  added: "border-sky-200 bg-sky-50 text-sky-700",
  invited: "border-amber-200 bg-amber-50 text-amber-800",
  revoked: "border-[#E5E7EB] bg-[#F9FBFA] text-[#6B7280]",
  removed: "border-rose-200 bg-rose-50 text-rose-700",
};

function formatDatePart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

function formatTimePart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

export function ActivityLogSection({ history }: { history: TeamEvent[] }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<"all" | TeamEventCategory>("all");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((ev) => {
      if (category !== "all" && ev.category !== category) return false;
      if (!q) return true;
      return (
        ev.text.toLowerCase().includes(q) ||
        (ev.actor ?? "").toLowerCase().includes(q)
      );
    });
  }, [history, search, category]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[#1C1917]">Activity Log</h2>
          <p className="mt-0.5 text-xs text-[#78716C]">
            Team joins, invitations, revocations, and member removals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search member or activity..."
            aria-label="Search activity log"
            className="h-9 w-full rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-xs text-[#1C1917] placeholder:text-[#9CA3AF] focus:border-[#FB923C] focus:outline-none sm:w-56"
          />

          <select
            aria-label="Filter by activity type"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as "all" | TeamEventCategory);
              setPage(1);
            }}
            className="h-9 rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-xs font-medium text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
          >
            <option value="all">All activities</option>
            <option value="joined">Joined</option>
            <option value="added">Added</option>
            <option value="invited">Invited</option>
            <option value="revoked">Invite cancelled</option>
            <option value="removed">Removed</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-5 rounded-[14px] border border-[#E5E7EB] bg-[#F9FBFA] px-4 py-8 text-center">
          <p className="text-xs text-[#78716C]">
            {history.length === 0
              ? "No team activity recorded yet."
              : "No activity records match your current filters."}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-5 overflow-x-auto rounded-[14px] border border-[#E5E7EB]">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-[#E5E7EB] bg-[#F9FBFA] text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                <tr>
                  <th className="w-[120px] px-4 py-3">Date</th>
                  <th className="w-[96px] px-4 py-3">Time</th>
                  <th className="w-[180px] px-4 py-3">Member</th>
                  <th className="px-4 py-3">Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] bg-[#FFFFFF]">
                {paged.map((ev, idx) => (
                  <tr key={`${ev.at}-${idx}`} className="transition-colors hover:bg-[#F9FBFA]">
                    <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums text-[#1C1917]">
                      {formatDatePart(ev.at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-[#78716C]">
                      {formatTimePart(ev.at)}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#1C1917]">
                      <span className="block truncate">{ev.actor ?? "System"}</span>
                    </td>
                    <td className="px-4 py-3 text-[#374151]">
                      <div className="flex flex-wrap items-center gap-2">
                        {ev.category && (
                          <span
                            className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${CATEGORY_BADGE_CLS[ev.category]}`}
                          >
                            {CATEGORY_LABELS[ev.category]}
                          </span>
                        )}
                        <span>{ev.text}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#78716C]">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#F9FBFA] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Previous
                </button>
                <span className="px-2 tabular-nums text-[#1C1917]">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#F9FBFA] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </>
      )}

      <p className="mt-4 border-t border-[#F3F4F6] pt-3 text-xs text-[#78716C]">
        Removed members keep their name in all campaign and deal history. Their campaigns stay; reassign a POC from each campaign.
      </p>
    </section>
  );
}
