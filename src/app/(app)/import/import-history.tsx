"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { PendingButton } from "@/components/ui/pending-button";
import { dateTimeIN } from "@/lib/format";
import {
  IconAlertTriangle,
  IconCheck,
  IconCsv,
  IconExcel,
  IconSearch,
  IconXCircle,
} from "./components/import-icons";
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

function statusPillConfig(status: string) {
  const label = status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  if (status === "completed") {
    return {
      label,
      badgeCls: "border-[#22C55E]/30 bg-[#22C55E]/15 text-[#22C55E]",
      Icon: IconCheck,
    };
  }
  if (status === "processing" || status === "partially_completed") {
    return {
      label,
      badgeCls: "border-[#F59E0B]/30 bg-[#F59E0B]/15 text-[#F59E0B]",
      Icon: IconAlertTriangle,
    };
  }
  if (status === "failed") {
    return {
      label,
      badgeCls: "border-[#EF4444]/30 bg-[#EF4444]/15 text-[#EF4444]",
      Icon: IconXCircle,
    };
  }
  return {
    label,
    badgeCls: "border-[#27272A] bg-[#1C1C21] text-[#A1A1AA]",
    Icon: IconAlertTriangle,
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
  const [confirmRollbackJob, setConfirmRollbackJob] = useState<ImportJobItem | null>(null);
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
    if (!selectedJob && !confirmRollbackJob) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedJob(null);
        setConfirmRollbackJob(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedJob, confirmRollbackJob]);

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

  async function executeRollback(jobId: string) {
    setConfirmRollbackJob(null);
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
    <section className="rounded-xl border border-[#27272A] bg-[#141418]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#27272A] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold text-[#F4F4F5]">Import History</h2>
          <span className="rounded-md bg-[#1C1C21] px-2 py-0.5 text-xs font-medium text-[#A1A1AA] tabular-nums">
            {filteredJobs.length} {filteredJobs.length === 1 ? "import" : "imports"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search file, campaign, user…"
              className="h-9 w-52 rounded-lg border border-[#27272A] bg-[#0C0C0F] pl-8 pr-3 text-xs text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none sm:w-60"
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
            className="h-9 rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-xs font-medium text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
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
            className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
          >
            Refresh
          </PendingButton>
        </div>
      </div>

      {feedback.ok && (
        <div className="mx-5 mt-4 rounded-lg border border-[#22C55E]/30 bg-[#22C55E]/10 px-3.5 py-2.5 text-xs text-[#22C55E]">
          {feedback.ok}
        </div>
      )}
      {feedback.error && (
        <div className="mx-5 mt-4 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#EF4444]">
          {feedback.error}
        </div>
      )}

      {filteredJobs.length === 0 ? (
        <p className="py-12 text-center text-sm text-[#A1A1AA]">
          {jobs.length === 0
            ? "No imports have been executed in this workspace yet."
            : "No imports match your search or date filter."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-[13px]">
            <thead className="border-b border-[#27272A] bg-[#0C0C0F]/50 text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-3">File / Source</th>
                <th className="px-3 py-3">Campaign</th>
                <th className="px-3 py-3">Imported By</th>
                <th className="px-3 py-3 text-center">Total</th>
                <th className="px-3 py-3 text-center">Success</th>
                <th className="px-3 py-3 text-center">Failed</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {paginatedJobs.map((job) => {
                const fileName = job.file_name || "Untitled import";
                const isExcel = job.source_type === "excel" || /\.xlsx?$/i.test(fileName);
                const successfulCount = job.created_count + job.updated_count + job.merged_count;
                const statusCfg = statusPillConfig(job.status);
                const StatusIcon = statusCfg.Icon;

                const camp =
                  job.campaign ??
                  (job.campaign_name
                    ? {
                        id: job.campaign_id ?? null,
                        name: job.campaign_name,
                        status: (job.campaign_deleted || !job.campaign_id ? "deleted" : "active") as
                          | "active"
                          | "deleted",
                      }
                    : { id: null, name: null, status: "none" as const });

                return (
                  <tr key={job.id} className="transition-colors hover:bg-[#1C1C21]/40">
                    <td className="px-4 py-3 align-middle">
                      <div className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                            isExcel
                              ? "border-[#22C55E]/25 bg-[#22C55E]/10 text-[#22C55E]"
                              : "border-[#38BDF8]/25 bg-[#38BDF8]/10 text-[#38BDF8]"
                          }`}
                        >
                          {isExcel ? <IconExcel className="h-4 w-4" /> : <IconCsv className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="max-w-[220px] truncate font-medium text-[#F4F4F5]" title={fileName}>
                            {fileName}
                          </div>
                          <div className="text-[11px] text-[#A1A1AA]">
                            {SOURCE_LABEL[job.source_type] ?? job.source_type}
                            {job.sheet_name && job.sheet_name !== "CSV" ? ` · ${job.sheet_name}` : ""}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3 align-middle">
                      {camp.status === "active" && camp.name ? (
                        camp.id ? (
                          <Link
                            href={`/campaigns/${camp.id}`}
                            title={camp.name}
                            className="inline-block max-w-[150px] truncate rounded-md border border-[#27272A] bg-[#1C1C21] px-2 py-0.5 text-xs font-medium text-[#F4F4F5] hover:border-zinc-600"
                          >
                            {camp.name}
                          </Link>
                        ) : (
                          <span className="inline-block max-w-[150px] truncate rounded-md border border-[#27272A] bg-[#1C1C21] px-2 py-0.5 text-xs text-[#F4F4F5]">
                            {camp.name}
                          </span>
                        )
                      ) : camp.status === "deleted" && camp.name ? (
                        <span className="text-xs text-[#A1A1AA]">{camp.name}</span>
                      ) : (
                        <span className="text-xs text-zinc-500">Directory only</span>
                      )}
                    </td>

                    <td className="px-3 py-3 align-middle">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#27272A] bg-[#1C1C21] text-[10px] font-semibold text-[#F4F4F5]"
                        >
                          {emailInitials(job.created_by_email)}
                        </span>
                        <div className="min-w-0">
                          <div className="max-w-[160px] truncate text-xs text-[#F4F4F5]">
                            {job.created_by_email || "Workspace member"}
                          </div>
                          <div className="whitespace-nowrap text-[11px] text-[#A1A1AA]">
                            {dateTimeIN(job.created_at)}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3 text-center align-middle font-medium tabular-nums text-[#F4F4F5]">
                      {job.total_rows}
                    </td>

                    <td className="px-3 py-3 text-center align-middle tabular-nums">
                      <span className="rounded-md bg-[#22C55E]/15 px-2 py-0.5 text-xs font-medium text-[#22C55E]">
                        {successfulCount}
                      </span>
                    </td>

                    <td className="px-3 py-3 text-center align-middle tabular-nums">
                      {job.failed_count > 0 ? (
                        <span className="rounded-md bg-[#EF4444]/15 px-2 py-0.5 text-xs font-medium text-[#EF4444]">
                          {job.failed_count}
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-500">0</span>
                      )}
                    </td>

                    <td className="px-3 py-3 align-middle whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${statusCfg.badgeCls}`}
                      >
                        <StatusIcon className="h-3 w-3 shrink-0" />
                        <span>{statusCfg.label}</span>
                      </span>
                    </td>

                    <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <PendingButton
                          type="button"
                          pending={loadingJobId === job.id}
                          disabled={loadingJobId !== null}
                          onClick={() => viewDetails(job.id)}
                          className="rounded-md border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
                        >
                          Details
                        </PendingButton>
                        <a
                          href={`/api/imports/jobs/${job.id}?download=all`}
                          className="rounded-md border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
                        >
                          Report
                        </a>
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            aria-label="More actions"
                            disabled={!canRollback(job) || busyJobId === job.id}
                            onClick={() => setOpenMenuJobId((cur) => (cur === job.id ? null : job.id))}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                              canRollback(job)
                                ? "border-[#27272A] bg-[#1C1C21] text-[#F4F4F5] hover:border-zinc-600"
                                : "cursor-not-allowed border-[#27272A]/60 bg-[#0C0C0F] text-zinc-600"
                            }`}
                            title={canRollback(job) ? "More actions" : "Rollback unavailable"}
                          >
                            ⋯
                          </button>
                          {openMenuJobId === job.id && canRollback(job) && (
                            <div className="absolute right-0 top-full z-30 mt-1 w-40 rounded-lg border border-[#27272A] bg-[#141418] p-1 shadow-2xl">
                              <PendingButton
                                type="button"
                                pending={busyJobId === job.id}
                                onClick={() => {
                                  setOpenMenuJobId(null);
                                  setConfirmRollbackJob(job);
                                }}
                                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-[#EF4444] transition-colors hover:bg-[#EF4444]/15"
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#27272A] px-5 py-3 text-xs text-[#A1A1AA]">
          <span className="tabular-nums">
            Showing {(safePage - 1) * HISTORY_PAGE_SIZE + 1}–
            {Math.min(safePage * HISTORY_PAGE_SIZE, filteredJobs.length)} of {filteredJobs.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs font-medium text-[#F4F4F5] disabled:opacity-40"
            >
              Prev
            </button>
            <span className="px-2 tabular-nums">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs font-medium text-[#F4F4F5] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {selectedJob &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm sm:p-6"
            onClick={() => setSelectedJob(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="import-details-title"
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#27272A] bg-[#141418] shadow-2xl"
            >
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#27272A] px-5 py-4">
                <div>
                  <h3 id="import-details-title" className="text-base font-semibold text-[#F4F4F5]">
                    Import Details ·{" "}
                    <span className="font-mono text-sm text-[#A1A1AA]">
                      {selectedJob.job.id.slice(0, 8)}
                    </span>
                  </h3>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">
                    {selectedJob.job.file_name || "Import"} · {dateTimeIN(selectedJob.job.created_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/imports/jobs/${selectedJob.job.id}?download=all`}
                    className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1.5 text-xs font-medium text-[#F4F4F5] hover:border-zinc-600"
                  >
                    Download CSV Report
                  </a>
                  {canRollback(selectedJob.job) && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedJob.job;
                        setSelectedJob(null);
                        setConfirmRollbackJob(target);
                      }}
                      className="rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-1.5 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/20"
                    >
                      Rollback Import
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedJob(null)}
                    className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5]"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-x-auto overflow-y-auto px-5 pb-5 [color-scheme:dark]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 border-b border-[#27272A] bg-[#141418] text-left text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                    <tr>
                      <th className="px-3 py-3">Row</th>
                      <th className="px-3 py-3">Influencer</th>
                      <th className="px-3 py-3">Action</th>
                      <th className="px-3 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272A]">
                    {selectedJob.rows.slice(0, 250).map((r) => {
                      const action = (r.action || "").toLowerCase();
                      const actionBadgeCls =
                        action === "created" || action === "imported" || action === "updated" || action === "merged"
                          ? "border-[#22C55E]/30 bg-[#22C55E]/15 text-[#22C55E]"
                          : action === "linked"
                            ? "border-[#38BDF8]/30 bg-[#38BDF8]/15 text-[#38BDF8]"
                            : action === "failed" || action === "error"
                              ? "border-[#EF4444]/30 bg-[#EF4444]/15 text-[#EF4444]"
                              : "border-[#27272A] bg-[#1C1C21] text-[#A1A1AA]";

                      return (
                        <tr key={r.id} className="hover:bg-[#1C1C21]/40">
                          <td className="px-3 py-3 align-top tabular-nums text-xs text-[#A1A1AA]">
                            #{r.row_number}
                          </td>
                          <td className="px-3 py-3 align-top">
                            {r.influencer_id ? (
                              <Link
                                href={`/influencers/${r.influencer_id}`}
                                className="font-medium text-[#F4F4F5] hover:underline"
                              >
                                {r.influencer_name || "Unnamed"}
                              </Link>
                            ) : (
                              <span className="font-medium text-[#F4F4F5]">
                                {r.influencer_name || "–"}
                              </span>
                            )}
                            {r.handle && (
                              <div className="mt-0.5 text-xs text-[#A1A1AA]">@{r.handle}</div>
                            )}
                          </td>
                          <td className="px-3 py-3 align-top">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${actionBadgeCls}`}
                            >
                              {r.action}
                            </span>
                          </td>
                          <td className="px-3 py-3 align-top text-xs text-[#A1A1AA]">
                            {r.reason || r.status}
                            {r.warnings?.length > 0 && (
                              <div className="mt-1 text-[#F59E0B]">
                                Warnings: {r.warnings.join("; ")}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {selectedJob.rows.length > 250 && (
                  <p className="mt-3 text-xs text-[#A1A1AA]">
                    Showing first 250 of {selectedJob.rows.length} rows. Download the CSV report for the complete log.
                  </p>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Accessible Rollback Confirmation Dialog */}
      {confirmRollbackJob &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setConfirmRollbackJob(null)}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="rollback-confirm-title"
              aria-describedby="rollback-confirm-desc"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-xl border border-[#27272A] bg-[#141418] p-5 shadow-2xl"
            >
              <h3 id="rollback-confirm-title" className="text-base font-semibold text-[#F4F4F5]">
                Roll back this import?
              </h3>
              <p id="rollback-confirm-desc" className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
                Unmodified newly created influencers from{" "}
                <strong className="text-[#F4F4F5]">
                  {confirmRollbackJob.file_name || "this import"}
                </strong>{" "}
                will be removed and unmodified fields will be restored. Subsequent edits made by your
                team will be preserved.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmRollbackJob(null)}
                  className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-3.5 text-xs font-medium text-[#F4F4F5] hover:border-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void executeRollback(confirmRollbackJob.id)}
                  className="inline-flex h-9 items-center rounded-lg bg-[#EF4444] px-3.5 text-xs font-semibold text-white hover:brightness-110"
                >
                  Confirm Rollback
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
