"use client";

import { Fragment, useMemo, useState } from "react";
import { cap, compact } from "@/lib/format";
import { friendlyValidationMessage } from "@/lib/import/friendly-messages";
import type { AnalyzedImportRow, DuplicateStrategy, ImportAnalysisSummary } from "../types";
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconDownload,
  IconInfo,
  IconSearch,
  IconShield,
  IconXCircle,
} from "./import-icons";

const PAGE_SIZE = 25;

function CreatorAvatar({ influencerId, name }: { influencerId?: string | null; name: string }) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? "")
      .join("")
      .toUpperCase() || "?";

  if (influencerId && failedId !== influencerId) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        key={influencerId}
        src={`/api/influencers/${influencerId}/cover`}
        alt=""
        onError={() => setFailedId(influencerId)}
        className="h-8 w-8 shrink-0 rounded-full border border-[#27272A] object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#FF7A1A]/30 bg-[#FF7A1A]/15 text-xs font-semibold text-[#FF7A1A]"
    >
      {initials}
    </span>
  );
}

function getRowStatusDisplay(row: AnalyzedImportRow, hasWarningOverride: boolean) {
  if (row.excluded) {
    return {
      label: "Excluded",
      cls: "bg-[#1C1C21] text-[#A1A1AA] border-[#27272A]",
      Icon: IconXCircle,
      priority: 6,
    };
  }
  if (row.classification === "invalid" || row.errors.length > 0) {
    return {
      label: "Invalid",
      cls: "bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/30",
      Icon: IconXCircle,
      priority: 0,
    };
  }
  if (hasWarningOverride || row.classification === "potential_duplicate" || row.classification === "requires_review") {
    return {
      label: "Needs Review",
      cls: "bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30",
      Icon: IconAlertTriangle,
      priority: 1,
    };
  }
  if (row.classification === "duplicate_in_file") {
    return {
      label: "Duplicate",
      cls: "bg-[#1C1C21] text-[#F59E0B] border-[#F59E0B]/25",
      Icon: IconAlertTriangle,
      priority: 2,
    };
  }
  if (row.classification === "existing") {
    return {
      label: "Existing",
      cls: "bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30",
      Icon: IconInfo,
      priority: 3,
    };
  }
  return {
    label: "Ready",
    cls: "bg-[#22C55E]/15 text-[#22C55E] border-[#22C55E]/30",
    Icon: IconCheck,
    priority: 4,
  };
}

export function StepReviewValidate({
  analyzedRows,
  summary,
  readyToImportCount,
  readyNewCount,
  readyExistingCount,
  warningRows,
  confirmedMatches,
  duplicateStrategy,
  onDuplicateStrategyChange,
  onSetPotentialRowMatch,
  onLinkAllPotentialMatches,
  onToggleRowExclusion,
  onToggleRowWarning,
  onEditRow,
  onDownloadInvalidCsv,
  onOpenProtectionToast,
  busy,
  onBack,
  onCancel,
  onContinue,
}: {
  analyzedRows: AnalyzedImportRow[];
  summary: ImportAnalysisSummary;
  readyToImportCount: number;
  readyNewCount: number;
  readyExistingCount: number;
  warningRows: Record<number, string>;
  confirmedMatches: Record<number, string>;
  duplicateStrategy: DuplicateStrategy;
  onDuplicateStrategyChange: (s: DuplicateStrategy) => void;
  onSetPotentialRowMatch: (rowNumber: number, existingId: string) => void;
  onLinkAllPotentialMatches: () => void;
  onToggleRowExclusion: (rowNumbers: number[], exclude: boolean) => void;
  onToggleRowWarning: (row: AnalyzedImportRow) => void;
  onEditRow: (row: AnalyzedImportRow) => void;
  onDownloadInvalidCsv: () => void;
  onOpenProtectionToast: () => void;
  busy: boolean;
  onBack: () => void;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [expandedRow, setExpandedRow] = useState<number | null>(null);
  const [prioritizeAttention, setPrioritizeAttention] = useState(true);
  const [showDuplicateStrategy, setShowDuplicateStrategy] = useState(false);
  const [page, setPage] = useState(1);

  const allCategories = useMemo(() => {
    const set = new Set<string>();
    for (const r of analyzedRows) {
      for (const c of r.normalized.niche_tags) set.add(c);
    }
    return [...set].sort();
  }, [analyzedRows]);

  const linkablePotentialCount = useMemo(
    () =>
      analyzedRows.filter(
        (r) => !r.excluded && r.classification === "potential_duplicate" && Boolean(r.matchedInfluencerId),
      ).length,
    [analyzedRows],
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = analyzedRows.filter((r) => {
      if (statusFilter === "excluded") {
        if (!r.excluded) return false;
      } else if (statusFilter !== "all") {
        const status = warningRows[r.rowNumber] ? "warning" : r.classification;
        if (status !== statusFilter) return false;
      }
      if (categoryFilter === "__unclassified" && r.normalized.niche_tags.length > 0) return false;
      if (
        categoryFilter !== "all" &&
        categoryFilter !== "__unclassified" &&
        !r.normalized.niche_tags.includes(categoryFilter)
      ) {
        return false;
      }
      if (q) {
        const hay = `${r.normalized.name ?? ""} ${r.normalized.handle ?? ""} ${r.normalized.email ?? ""} ${r.normalized.city ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!prioritizeAttention) return list;
    return [...list].sort((a, b) => {
      const pa = getRowStatusDisplay(a, Boolean(warningRows[a.rowNumber])).priority;
      const pb = getRowStatusDisplay(b, Boolean(warningRows[b.rowNumber])).priority;
      if (pa !== pb) return pa - pb;
      return a.rowNumber - b.rowNumber;
    });
  }, [analyzedRows, statusFilter, categoryFilter, searchQuery, warningRows, prioritizeAttention]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const summaryItems: { label: string; value: number; filter: string; accent: string }[] = [
    { label: "Total", value: summary.total, filter: "all", accent: "text-[#F4F4F5]" },
    { label: "New", value: summary.newCount, filter: "new", accent: "text-[#22C55E]" },
    { label: "Existing", value: summary.existingCount, filter: "existing", accent: "text-[#38BDF8]" },
    { label: "Duplicates", value: summary.duplicateInFileCount, filter: "duplicate_in_file", accent: "text-[#F59E0B]" },
    { label: "Potential Dupes", value: summary.potentialDuplicateCount, filter: "potential_duplicate", accent: "text-[#F59E0B]" },
    { label: "Invalid", value: summary.invalidCount, filter: "invalid", accent: "text-[#EF4444]" },
    { label: "Ready", value: readyToImportCount, filter: "all", accent: "text-[#FF7A1A]" },
  ];

  return (
    <div className="space-y-4 pb-24">
      {/* Compact Summary Bar */}
      <section
        aria-label="Validation summary"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#27272A] bg-[#141418] p-2"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {summaryItems.map((item) => {
            const active = statusFilter === item.filter && (item.label !== "Ready" || statusFilter === "all");
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setStatusFilter(item.filter);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition-colors ${
                  active
                    ? "bg-[#1C1C21] ring-1 ring-[#FF7A1A]/50"
                    : "hover:bg-[#1C1C21]/70"
                }`}
              >
                <span className="text-[#A1A1AA]">{item.label}</span>
                <span className={`font-semibold tabular-nums ${item.accent}`}>{item.value}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 pr-1">
          {(summary.existingCount > 0 || summary.potentialDuplicateCount > 0) && (
            <button
              type="button"
              onClick={() => setShowDuplicateStrategy((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
            >
              <IconShield className="h-3.5 w-3.5 text-[#FF7A1A]" />
              Duplicate Rules: {cap(duplicateStrategy)}
            </button>
          )}
          {summary.invalidCount > 0 && (
            <button
              type="button"
              onClick={onDownloadInvalidCsv}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 px-2.5 text-xs font-medium text-[#EF4444] transition-colors hover:bg-[#EF4444]/20"
            >
              <IconDownload className="h-3.5 w-3.5" />
              Export Invalid ({summary.invalidCount})
            </button>
          )}
        </div>
      </section>

      {/* Collapsible Duplicate Handling Rules */}
      {showDuplicateStrategy && (
        <section className="rounded-xl border border-[#27272A] bg-[#141418] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F4F5]">Existing Creator Handling</h3>
              <p className="text-xs text-[#A1A1AA]">
                Choose how Thunder updates existing profiles when a match is found.
              </p>
            </div>
            {linkablePotentialCount > 0 && (
              <button
                type="button"
                onClick={onLinkAllPotentialMatches}
                className="rounded-lg border border-[#FF7A1A]/40 bg-[#FF7A1A]/10 px-3 py-1.5 text-xs font-medium text-[#FF7A1A] hover:bg-[#FF7A1A]/20"
              >
                Link All Potential Matches ({linkablePotentialCount})
              </button>
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  value: "merge" as const,
                  title: "Merge missing fields",
                  desc: "Fill blank fields on existing creators without overwriting existing data.",
                },
                {
                  value: "update" as const,
                  title: "Update existing",
                  desc: "Overwrite existing creator fields with values from this spreadsheet.",
                },
                {
                  value: "skip" as const,
                  title: "Skip profile updates",
                  desc: "Keep existing creator profiles untouched and only link to campaigns.",
                },
              ]
            ).map((opt) => {
              const selected = duplicateStrategy === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onDuplicateStrategyChange(opt.value)}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    selected
                      ? "border-[#FF7A1A] bg-[#1C1C21]"
                      : "border-[#27272A] bg-[#0C0C0F]/60 hover:border-zinc-600"
                  }`}
                >
                  <div className="text-xs font-semibold text-[#F4F4F5]">{opt.title}</div>
                  <div className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Validation Table */}
      <section className="rounded-xl border border-[#27272A] bg-[#141418]">
        {/* Search & Filters Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#27272A] px-4 py-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-60">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1AA]" />
              <input
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, @handle, city…"
                className="h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] pl-8 pr-3 text-xs text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
            >
              <option value="all">All statuses</option>
              <option value="new">Ready (New)</option>
              <option value="existing">Existing</option>
              <option value="duplicate_in_file">Duplicate in file</option>
              <option value="potential_duplicate">Potential duplicate</option>
              <option value="requires_review">Needs review</option>
              <option value="invalid">Invalid</option>
              <option value="excluded">Excluded</option>
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
            >
              <option value="all">All categories</option>
              <option value="__unclassified">Unclassified</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>{cap(c)}</option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
              <input
                type="checkbox"
                checked={prioritizeAttention}
                onChange={(e) => setPrioritizeAttention(e.target.checked)}
                className="accent-[#FF7A1A]"
              />
              Attention first
            </label>
          </div>

          <div className="flex items-center gap-2">
            {selectedRows.size > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 py-1">
                <span className="text-xs text-[#F4F4F5] tabular-nums">{selectedRows.size} selected</span>
                <button
                  type="button"
                  onClick={() => {
                    onToggleRowExclusion([...selectedRows], true);
                    setSelectedRows(new Set());
                  }}
                  className="text-xs font-medium text-[#EF4444] hover:underline"
                >
                  Exclude
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleRowExclusion([...selectedRows], false);
                    setSelectedRows(new Set());
                  }}
                  className="text-xs font-medium text-[#22C55E] hover:underline"
                >
                  Include
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onOpenProtectionToast}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]"
            >
              <IconInfo className="h-3.5 w-3.5" />
              Protection
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#27272A] bg-[#0C0C0F]/50 text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
              <tr>
                <th className="w-10 px-4 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select all visible rows"
                    checked={pagedRows.length > 0 && pagedRows.every((r) => selectedRows.has(r.rowNumber))}
                    onChange={(e) => {
                      const next = new Set(selectedRows);
                      for (const r of pagedRows) {
                        if (e.target.checked) next.add(r.rowNumber);
                        else next.delete(r.rowNumber);
                      }
                      setSelectedRows(next);
                    }}
                  />
                </th>
                <th className="px-3 py-2.5">Row</th>
                <th className="px-3 py-2.5">Influencer</th>
                <th className="px-3 py-2.5">Location</th>
                <th className="px-3 py-2.5">Followers &amp; Tier</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {pagedRows.map((row) => {
                const hasWarning = Boolean(warningRows[row.rowNumber]);
                const status = getRowStatusDisplay(row, hasWarning);
                const StatusIcon = status.Icon;
                const name = row.normalized.name || "Unnamed";
                const hasDetails =
                  row.errors.length > 0 ||
                  row.warnings.length > 0 ||
                  Boolean(row.matchReason) ||
                  row.comparisons.length > 0 ||
                  hasWarning;
                const isExpanded = expandedRow === row.rowNumber;

                return (
                  <Fragment key={row.rowNumber}>
                    <tr
                      className={`transition-colors hover:bg-[#1C1C21]/40 ${
                        row.excluded ? "opacity-50" : ""
                      }`}
                    >
                      <td className="px-4 py-3 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select row ${row.rowNumber}`}
                          checked={selectedRows.has(row.rowNumber)}
                          onChange={(e) => {
                            const next = new Set(selectedRows);
                            if (e.target.checked) next.add(row.rowNumber);
                            else next.delete(row.rowNumber);
                            setSelectedRows(next);
                          }}
                        />
                      </td>
                      <td className="px-3 py-3 align-middle text-xs tabular-nums text-[#A1A1AA]">
                        #{row.rowNumber}
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <div className="flex items-center gap-2.5">
                          <CreatorAvatar influencerId={row.matchedInfluencerId} name={name} />
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-medium text-[#F4F4F5]">{name}</div>
                            <div className="truncate text-xs text-[#A1A1AA]">
                              {row.normalized.handle ? `@${row.normalized.handle}` : "No handle"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle text-xs text-[#A1A1AA]">
                        {row.normalized.city || "—"}
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium tabular-nums text-[#F4F4F5]">
                            {row.normalized.followers !== null ? compact(row.normalized.followers) : "—"}
                          </span>
                          <span className="rounded bg-[#1C1C21] px-1.5 py-0.5 text-[11px] text-[#A1A1AA]">
                            {cap(row.normalized.platform_tiers.overall)}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <div className="flex flex-wrap gap-1">
                          {row.normalized.niche_tags.length > 0 ? (
                            row.normalized.niche_tags.slice(0, 2).map((c) => (
                              <span
                                key={c}
                                className="rounded bg-[#1C1C21] px-2 py-0.5 text-[11px] text-[#F4F4F5]"
                              >
                                {cap(c)}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-zinc-500">Unclassified</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            title={
                              row.errors[0]
                                ? friendlyValidationMessage(row.errors[0])
                                : row.matchReason
                                  ? friendlyValidationMessage(row.matchReason)
                                  : undefined
                            }
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${status.cls}`}
                          >
                            <StatusIcon className="h-3 w-3" />
                            <span>{status.label}</span>
                          </span>
                          {hasDetails && (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={`Toggle details for row ${row.rowNumber}`}
                              onClick={() => setExpandedRow(isExpanded ? null : row.rowNumber)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-[#A1A1AA] hover:bg-[#1C1C21] hover:text-[#F4F4F5]"
                            >
                              <IconChevronDown
                                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                  isExpanded ? "rotate-180" : ""
                                }`}
                              />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onEditRow(row)}
                            className="rounded-md border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
                          >
                            Edit
                          </button>
                          {row.duplicatePostMatch && (
                            <button
                              type="button"
                              aria-pressed={hasWarning}
                              onClick={() => onToggleRowWarning(row)}
                              className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                                hasWarning
                                  ? "border-[#FF7A1A]/50 bg-[#FF7A1A]/15 text-[#FF7A1A]"
                                  : "border-[#27272A] bg-[#1C1C21] text-[#A1A1AA] hover:text-[#F4F4F5]"
                              }`}
                            >
                              Note
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onToggleRowExclusion([row.rowNumber], !row.excluded)}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                              row.excluded
                                ? "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]"
                                : "border-[#27272A] bg-transparent text-[#A1A1AA] hover:border-[#EF4444]/40 hover:text-[#EF4444]"
                            }`}
                          >
                            {row.excluded ? "Include" : "Exclude"}
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isExpanded && hasDetails && (
                      <tr className="bg-[#0C0C0F]/70">
                        <td colSpan={8} className="px-6 py-3">
                          <div className="space-y-2.5 text-xs">
                            {row.errors.map((err, i) => (
                              <div key={`err-${i}`} className="flex items-center gap-2 text-[#EF4444]">
                                <IconXCircle className="h-3.5 w-3.5 shrink-0" />
                                <span>{friendlyValidationMessage(err)}</span>
                              </div>
                            ))}
                            {row.matchReason && (
                              <div className="flex items-center gap-2 text-[#38BDF8]">
                                <IconInfo className="h-3.5 w-3.5 shrink-0" />
                                <span>{friendlyValidationMessage(row.matchReason)}</span>
                              </div>
                            )}
                            {row.warnings.map((w, i) => (
                              <div key={`warn-${i}`} className="flex items-center gap-2 text-[#F59E0B]">
                                <IconAlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>{friendlyValidationMessage(w)}</span>
                              </div>
                            ))}

                            {row.classification === "potential_duplicate" && row.matchedInfluencerId && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => onSetPotentialRowMatch(row.rowNumber, row.matchedInfluencerId!)}
                                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                                    confirmedMatches[row.rowNumber] === row.matchedInfluencerId
                                      ? "border-[#22C55E]/40 bg-[#22C55E]/15 text-[#22C55E]"
                                      : "border-[#FF7A1A]/40 bg-[#FF7A1A]/10 text-[#FF7A1A]"
                                  }`}
                                >
                                  {confirmedMatches[row.rowNumber] === row.matchedInfluencerId
                                    ? "Linked to existing profile"
                                    : `Link & ${cap(duplicateStrategy)} existing`}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onSetPotentialRowMatch(row.rowNumber, "")}
                                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                                    confirmedMatches[row.rowNumber] === ""
                                      ? "border-[#38BDF8]/40 bg-[#38BDF8]/15 text-[#38BDF8]"
                                      : "border-[#27272A] bg-[#1C1C21] text-[#A1A1AA]"
                                  }`}
                                >
                                  Import as new creator
                                </button>
                              </div>
                            )}

                            {row.comparisons.length > 0 && (
                              <div className="mt-2 overflow-x-auto rounded-lg border border-[#27272A] bg-[#141418]">
                                <table className="w-full text-xs">
                                  <thead className="border-b border-[#27272A] text-left text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                                    <tr>
                                      <th className="px-3 py-1.5">Field</th>
                                      <th className="px-3 py-1.5">Existing in Thunder</th>
                                      <th className="px-3 py-1.5">Incoming</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#27272A]/70">
                                    {row.comparisons.map((c) => (
                                      <tr key={c.field}>
                                        <td className="px-3 py-1.5 font-medium text-[#A1A1AA]">{c.label}</td>
                                        <td className="px-3 py-1.5 text-[#A1A1AA]">{c.existingValue}</td>
                                        <td className="px-3 py-1.5 font-medium text-[#F4F4F5]">{c.incomingValue}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#27272A] px-4 py-3 text-xs text-[#A1A1AA]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages} ({filteredRows.length} rows)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1 text-xs font-medium text-[#F4F4F5] disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1 text-xs font-medium text-[#F4F4F5] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#27272A] bg-[#141418]/95 px-4 py-3 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-3.5 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-transparent px-3.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#F4F4F5]"
          >
            Cancel
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-[#A1A1AA] tabular-nums">
            {readyToImportCount} ready · {readyNewCount} new · {readyExistingCount} existing
          </span>
          <button
            type="button"
            disabled={busy || !analyzedRows.some((r) => !r.excluded && r.classification !== "invalid")}
            onClick={onContinue}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-[#FF7A1A] px-4 text-sm font-semibold text-[#0C0C0F] transition hover:brightness-110 disabled:opacity-50"
          >
            Continue to Confirm ({readyToImportCount})
          </button>
        </div>
      </div>
    </div>
  );
}
