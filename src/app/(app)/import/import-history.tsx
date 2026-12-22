"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { PendingButton } from "@/components/ui/pending-button";
import { btnDanger, Card } from "@/components/ui";
import { dateTimeIN } from "@/lib/format";
import type { ImportJobItem, ImportRowResultItem } from "./types";

const SOURCE_LABEL: Record<string, string> = {
  csv: "CSV",
  excel: "Excel",
  google_sheets: "Google Sheets",
  urls: "Quick URLs",
};

function emailInitials(email: string | null | undefined): string {
  const local = (email ?? "").split("@")[0]?.trim() ?? "";
  if (!local) return "WM";
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

function statusPillConfig(status: string): { label: string; badgeCls: string; dotCls: string } {
  const label = status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  if (status === "completed") {
    return {
      label,
      badgeCls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      dotCls: "bg-emerald-400",
    };
  }
  if (status === "processing" || status === "partially_completed") {
    return {
      label,
      badgeCls: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      dotCls: "bg-amber-400",
    };
  }
  if (status === "failed") {
    return {
      label,
      badgeCls: "border-rose-500/30 bg-rose-500/10 text-rose-300",
      dotCls: "bg-rose-400",
    };
  }
  return {
    label,
    badgeCls: "border-zinc-700 bg-zinc-800/80 text-zinc-300",
    dotCls: "bg-zinc-400",
  };
}

export function ImportHistory({
  jobs,
  currentUserId,
  userRole,
  onRefresh,
}: {
  jobs: ImportJobItem[];
  currentUserId: string;
  userRole: string;
  onRefresh: () => Promise<void>;
}) {
  const [selectedJob, setSelectedJob] = useState<{ job: ImportJobItem; rows: ImportRowResultItem[] } | null>(null);
  const [loadingJobId, setLoadingJobId] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState<"all" | "7" | "30" | "90">("all");
  const [dateCutoff, setDateCutoff] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [openMenuJobId, setOpenMenuJobId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok?: string; error?: string }>({});

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (dateRange !== "all" && dateCutoff !== null) {
        const ts = new Date(job.created_at).getTime();
        if (!Number.isFinite(ts) || ts < dateCutoff) return false;
      }
      if (q) {
        const campName = job.campaign?.name ?? job.campaign_name ?? "";
        const hay = `${job.file_name || ""} ${campName} ${job.created_by_email || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobs, dateRange, dateCutoff, searchQuery]);

  const HISTORY_PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / HISTORY_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedJobs = useMemo(
    () => filteredJobs.slice((safePage - 1) * HISTORY_PAGE_SIZE, safePage * HISTORY_PAGE_SIZE),
    [filteredJobs, safePage],
  );

  useEffect(() => {
    if (!openMenuJobId) return;
    const onDocClick = () => setOpenMenuJobId(null);
    window.addEventListener("click", onDocClick);
    return () => window.removeEventListener("click", onDocClick);
  }, [openMenuJobId]);

  useEffect(() => {
    if (!selectedJob) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedJob(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedJob]);

  const canRollback = (job: ImportJobItem) => {
    if (job.rolled_back_at || job.status === "rolled_back" || job.status === "cancelled" || job.status === "failed") {
      return false;
    }
    if (job.created_count + job.updated_count + job.merged_count === 0) return false;
    return userRole === "owner" || userRole === "admin" || job.created_by === currentUserId;
  };

  async function viewDetails(jobId: string) {
    setLoadingJobId(jobId);
    setFeedback({});
    try {
      const res = await fetch(`/api/imports/jobs/${jobId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load import details");
      setSelectedJob(data);
    } catch (err) {
      setFeedback({ error: err instanceof Error ? err.message : "Could not load details" });
    } finally {
      setLoadingJobId(null);
    }
  }

  async function handleRollback(jobId: string) {
    if (!window.confirm("Roll back this import? Unmodified newly created influencers will be removed and unmodified fields will be restored. Subsequent edits made by your team will be preserved.")) {
      return;
    }
    setBusyJobId(jobId);
    setFeedback({});
    try {
      const res = await fetch(`/api/imports/jobs/${jobId}/rollback`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Rollback failed");
      setFeedback({
        ok: `Rolled back job: ${data.revertedCreates} created removed, ${data.revertedUpdates} updates reverted${
          data.skippedModified ? `, ${data.skippedModified} preserved (modified later)` : ""
        }.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ error: err instanceof Error ? err.message : "Rollback failed" });
    } finally {
      setBusyJobId(null);
    }
  }

  return (
    <Card className="border-zinc-800/80 bg-[#121216]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold text-zinc-100">Import History</h2>
          <span className="rounded-full border border-zinc-800 bg-[#1A1A20] px-2.5 py-0.5 text-xs font-medium text-zinc-300 tabular-nums">
            {filteredJobs.length} {filteredJobs.length === 1 ? "file" : "files"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search file, campaign, user…"
              className="h-9 w-52 rounded-lg border border-zinc-800 bg-[#1A1A20] pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#FA7929] focus:outline-none sm:w-60"
            />
          </div>
          <select
            aria-label="Date range"
            value={dateRange}
            onChange={(e) => {
              const next = e.target.value as "all" | "7" | "30" | "90";
              setDateRange(next);
              setDateCutoff(next === "all" ? null : Date.now() - Number(next) * 24 * 60 * 60 * 1000);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-zinc-800 bg-[#1A1A20] px-3 text-xs font-medium text-zinc-200 focus:border-[#FA7929] focus:outline-none"
          >
            <option value="all">All dates</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <PendingButton
            type="button"
            pending={refreshing}
            onClick={() => startRefresh(onRefresh)}
            className="inline-flex h-9 items-center rounded-lg border border-zinc-800 bg-[#1A1A20] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-white"
          >
            Refresh
          </PendingButton>
        </div>
      </div>

      {feedback.ok && (
        <p className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">{feedback.ok}</p>
      )}
      {feedback.error && (
        <p className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{feedback.error}</p>
      )}

      {filteredJobs.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-400">
          {jobs.length === 0 ? "No imports have been executed in this workspace yet." : "No imports match the selected date range."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-xs xl:text-sm">
            <colgroup>
              <col className="w-[25%]" />
              <col className="w-[11%]" />
              <col className="w-[16%]" />
              <col className="w-[4.6%]" />
              <col className="w-[4.6%]" />
              <col className="w-[4.6%]" />
              <col className="w-[4.6%]" />
              <col className="w-[4.6%]" />
              <col className="w-[12%]" />
              <col className="w-[13%] min-w-[176px]" />
            </colgroup>
            <thead className="border-b border-zinc-800 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              <tr>
                <th rowSpan={2} className="px-2.5 py-2.5 align-middle">File / Source</th>
                <th rowSpan={2} className="px-2.5 py-2.5 align-middle">Campaign</th>
                <th rowSpan={2} className="px-2.5 py-2.5 align-middle">Imported By</th>
                <th colSpan={5} className="border-b border-zinc-800/80 px-2 py-1.5 text-center align-middle text-[10px] tracking-widest text-zinc-400">
                  Metrics
                </th>
                <th rowSpan={2} className="min-w-[144px] px-2.5 py-2.5 pr-4 align-middle">Status</th>
                <th rowSpan={2} className="w-[176px] min-w-[176px] px-2.5 py-2.5 text-right align-middle">Actions</th>
              </tr>
              <tr>
                <th className="min-w-[58px] px-2 py-2 text-center align-middle whitespace-nowrap text-[11px] font-medium tracking-wider text-zinc-400">Total</th>
                <th className="min-w-[68px] px-2 py-2 text-center align-middle whitespace-nowrap text-[11px] font-medium tracking-wider text-zinc-400">Created</th>
                <th className="min-w-[68px] px-2 py-2 text-center align-middle whitespace-nowrap text-[11px] font-medium tracking-wider text-zinc-400">Updated</th>
                <th className="min-w-[68px] px-2 py-2 text-center align-middle whitespace-nowrap text-[11px] font-medium tracking-wider text-zinc-400">Skipped</th>
                <th className="min-w-[60px] px-2 py-2 text-center align-middle whitespace-nowrap text-[11px] font-medium tracking-wider text-zinc-400">Failed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {paginatedJobs.map((job) => {
                const fileName = job.file_name || "Untitled import";
                const isExcel = job.source_type === "excel" || /\.xlsx?$/i.test(fileName);
                const updatedTotal = job.updated_count + job.merged_count;
                const statusCfg = statusPillConfig(job.status);

                const camp = job.campaign ?? (
                  job.campaign_name
                    ? {
                        id: job.campaign_id ?? null,
                        name: job.campaign_name,
                        status: (job.campaign_deleted || !job.campaign_id ? "deleted" : "active") as "active" | "deleted",
                      }
                    : { id: null, name: null, status: "none" as const }
                );

                return (
                  <tr key={job.id} className="transition-colors hover:bg-zinc-900/40">
                    <td className="px-2 py-3 align-middle xl:px-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                            isExcel
                              ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-400"
                              : "border-cyan-500/25 bg-cyan-500/10 text-cyan-400"
                          }`}
                        >
                          <svg
                            className="h-3.5 w-3.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <path d="M8 13h8" />
                            <path d="M8 17h8" />
                          </svg>
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-zinc-100 xl:text-sm" title={fileName}>
                            {fileName}
                          </div>
                          <div className="truncate text-[11px] text-zinc-400">
                            {SOURCE_LABEL[job.source_type] ?? job.source_type}
                            {job.sheet_name && job.sheet_name !== "CSV" ? ` · ${job.sheet_name}` : ""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3 align-middle xl:px-2.5">
                      {camp.status === "active" && camp.name ? (
                        camp.id ? (
                          <Link
                            href={`/campaigns/${camp.id}`}
                            title={camp.name}
                            className="inline-block max-w-[130px] truncate whitespace-nowrap rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:text-white"
                          >
                            {camp.name}
                          </Link>
                        ) : (
                          <span
                            title={camp.name}
                            className="inline-block max-w-[130px] truncate whitespace-nowrap rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs font-medium text-zinc-200"
                          >
                            {camp.name}
                          </span>
                        )
                      ) : camp.status === "deleted" && camp.name && camp.name !== "Campaign Deleted" ? (
                        <span
                          title={camp.name}
                          className="inline-block max-w-[130px] truncate whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900/60 px-2 py-0.5 text-xs text-zinc-400"
                        >
                          {camp.name}
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="px-2 py-3 align-middle xl:px-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800 text-[10px] font-semibold text-zinc-200"
                        >
                          {emailInitials(job.created_by_email)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs text-zinc-200" title={job.created_by_email || "Workspace member"}>
                            {job.created_by_email || "Workspace member"}
                          </div>
                          <div className="truncate text-[11px] text-zinc-400 whitespace-nowrap">
                            {dateTimeIN(job.created_at)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3 text-center align-middle text-xs font-semibold tabular-nums text-zinc-100">
                      {job.total_rows}
                    </td>
                    <td className="px-2 py-3 text-center align-middle tabular-nums">
                      <span className="inline-flex min-w-[1.75rem] justify-center rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-400">
                        {job.created_count}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-center align-middle tabular-nums">
                      <span className="inline-flex min-w-[1.75rem] justify-center rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-400">
                        {updatedTotal}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-center align-middle tabular-nums">
                      <span className="inline-flex min-w-[1.75rem] justify-center rounded-full bg-zinc-800 px-1.5 py-0.5 text-[11px] font-medium text-zinc-400">
                        {job.skipped_count}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-center align-middle tabular-nums">
                      {job.failed_count > 0 ? (
                        <span className="inline-flex min-w-[1.75rem] justify-center rounded-full bg-rose-500/10 px-1.5 py-0.5 text-[11px] font-medium text-rose-400">
                          {job.failed_count}
                        </span>
                      ) : (
                        <span className="text-[11px] text-zinc-500">0</span>
                      )}
                    </td>
                    <td className="min-w-[144px] px-2.5 py-3 pr-4 align-middle">
                      <span
                        title={statusCfg.label}
                        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusCfg.badgeCls}`}
                      >
                        <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusCfg.dotCls}`} />
                        <span>{statusCfg.label}</span>
                      </span>
                    </td>
                    <td className="w-[176px] min-w-[176px] px-2.5 py-3 text-right align-middle whitespace-nowrap">
                      <div className="flex shrink-0 items-center justify-end gap-1.5 whitespace-nowrap">
                        <PendingButton
                          type="button"
                          pending={loadingJobId === job.id}
                          disabled={loadingJobId !== null}
                          onClick={() => viewDetails(job.id)}
                          className="shrink-0 rounded-md border border-zinc-800 bg-[#1A1A20] px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-white"
                        >
                          Details
                        </PendingButton>
                        <a
                          href={`/api/imports/jobs/${job.id}?download=all`}
                          className="shrink-0 rounded-md border border-zinc-800 bg-[#1A1A20] px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-white"
                        >
                          Report
                        </a>
                        <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            aria-label="More actions"
                            disabled={!canRollback(job) || busyJobId === job.id}
                            onClick={() => setOpenMenuJobId((cur) => (cur === job.id ? null : job.id))}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                              canRollback(job)
                                ? "border-zinc-800 bg-[#1A1A20] text-zinc-300 hover:border-zinc-700 hover:text-white"
                                : "cursor-not-allowed border-zinc-800/50 bg-[#1A1A20]/40 text-zinc-600"
                            }`}
                            title={canRollback(job) ? "More actions" : "Rollback unavailable"}
                          >
                            ⋯
                          </button>
                          {openMenuJobId === job.id && canRollback(job) && (
                            <div className="absolute right-0 top-full z-30 mt-1 w-40 rounded-lg border border-zinc-800 bg-[#121216] p-1 shadow-xl">
                              <PendingButton
                                type="button"
                                pending={busyJobId === job.id}
                                onClick={() => {
                                  setOpenMenuJobId(null);
                                  void handleRollback(job.id);
                                }}
                                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/15"
                              >
                                Rollback Import
                              </PendingButton>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filteredJobs.length > HISTORY_PAGE_SIZE && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 text-xs text-zinc-400">
          <span className="tabular-nums">
            Showing {(safePage - 1) * HISTORY_PAGE_SIZE + 1}–{Math.min(safePage * HISTORY_PAGE_SIZE, filteredJobs.length)} of {filteredJobs.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-zinc-800 bg-[#1A1A20] px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="px-2 tabular-nums text-zinc-300">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-zinc-800 bg-[#1A1A20] px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {selectedJob && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md transition-opacity duration-200 sm:p-6"
          onClick={() => setSelectedJob(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-details-title"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111216] shadow-2xl"
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
              <div>
                <h3 id="import-details-title" className="text-base font-semibold text-zinc-100">
                  Import Details · <span className="font-mono text-sm text-zinc-400">{selectedJob.job.id.slice(0, 8)}</span>
                </h3>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {selectedJob.job.file_name || "Import"} · {dateTimeIN(selectedJob.job.created_at)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`/api/imports/jobs/${selectedJob.job.id}?download=all`}
                  className="select-none rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-800"
                >
                  Download CSV Report
                </a>
                {canRollback(selectedJob.job) && (
                  <PendingButton
                    type="button"
                    pending={busyJobId === selectedJob.job.id}
                    onClick={async () => {
                      await handleRollback(selectedJob.job.id);
                      setSelectedJob(null);
                    }}
                    className={`${btnDanger} select-none`}
                  >
                    Rollback Import
                  </PendingButton>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedJob(null)}
                  className="select-none rounded-lg border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-x-auto overflow-y-auto overscroll-contain px-5 pb-5 [color-scheme:dark] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-zinc-950 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-zinc-700/80 hover:[&::-webkit-scrollbar-thumb]:bg-zinc-600">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 border-b border-zinc-800 bg-[#14161c] text-left text-xs font-medium uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="px-3 py-3">Row</th>
                    <th className="px-3 py-3">Influencer</th>
                    <th className="px-3 py-3">Action</th>
                    <th className="px-3 py-3">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedJob.rows.slice(0, 250).map((r) => {
                    const action = (r.action || "").toLowerCase();
                    const actionBadgeCls =
                      action === "created" || action === "imported" || action === "updated" || action === "merged"
                        ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                        : action === "linked"
                          ? "border-sky-500/30 bg-sky-500/15 text-sky-300"
                          : action === "failed" || action === "error"
                            ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
                            : "border-zinc-700 bg-zinc-800 text-zinc-300";

                    return (
                      <tr key={r.id} className="border-b border-zinc-800/80 transition-colors hover:bg-zinc-900/40 last:border-0">
                        <td className="px-3 py-3 align-top tabular-nums text-xs text-zinc-500">#{r.row_number}</td>
                        <td className="px-3 py-3 align-top">
                          {r.influencer_id ? (
                            <Link href={`/influencers/${r.influencer_id}`} className="font-medium text-zinc-100 hover:underline">
                              {r.influencer_name || "Unnamed"}
                            </Link>
                          ) : (
                            <span className="font-medium text-zinc-100">{r.influencer_name || "–"}</span>
                          )}
                          {r.handle && <div className="mt-0.5 text-xs text-zinc-400">@{r.handle}</div>}
                        </td>
                        <td className="px-3 py-3 align-top">
                          <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${actionBadgeCls}`}>
                            {r.action}
                          </span>
                        </td>
                        <td className="px-3 py-3 align-top text-xs text-zinc-300">
                          {r.reason || r.status}
                          {r.warnings?.length > 0 && (
                            <div className="mt-1 text-amber-400/90">Warnings: {r.warnings.join("; ")}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {selectedJob.rows.length > 250 && (
                <p className="mt-3 text-xs text-zinc-400">
                  Showing first 250 of {selectedJob.rows.length} rows. Download the CSV report for the complete log.
                </p>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </Card>
  );
}
