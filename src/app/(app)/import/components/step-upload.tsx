"use client";

import { useRef, useState } from "react";
import { PendingButton } from "@/components/ui/pending-button";
import { cap, dateTimeIN } from "@/lib/format";
import { extractInstagramMediaUrl } from "@/lib/import/cleaner";
import { parseBulkSocialUrls } from "@/lib/import/url-importer";
import type { ImportJobItem, ImportSourceType } from "../types";
import {
  IconCheck,
  IconCsv,
  IconDownload,
  IconExcel,
  IconGoogleSheets,
  IconInfo,
  IconLinkBatch,
  IconUploadCloud,
} from "./import-icons";

const SOURCE_OPTIONS: {
  key: ImportSourceType;
  title: string;
  subtitle: string;
  Icon: typeof IconCsv;
}[] = [
  { key: "csv", title: "CSV File", subtitle: ".csv, .tsv", Icon: IconCsv },
  { key: "excel", title: "Excel Workbook", subtitle: ".xlsx, .xls", Icon: IconExcel },
  { key: "google_sheets", title: "Google Sheets", subtitle: "Live sheet URL", Icon: IconGoogleSheets },
  { key: "urls", title: "Bulk URLs", subtitle: "Instagram & social links", Icon: IconLinkBatch },
];

export function StepUpload({
  method,
  onMethodChange,
  selectedFile,
  onFileSelected,
  onRemoveFile,
  parsedRowCount,
  parsedColCount,
  googleUrl,
  onGoogleUrlChange,
  onGoogleSheetLoad,
  googleApiConfigured,
  bulkUrlsText,
  onBulkUrlsTextChange,
  onBulkUrlsContinue,
  uploadProgress,
  busy,
  isViewer,
  maxFileBytes,
  maxRows,
  recentJobs,
  onOpenHistory,
}: {
  method: ImportSourceType;
  onMethodChange: (method: ImportSourceType) => void;
  selectedFile: File | null;
  onFileSelected: (file: File) => void;
  onRemoveFile: () => void;
  parsedRowCount?: number | null;
  parsedColCount?: number | null;
  googleUrl: string;
  onGoogleUrlChange: (url: string) => void;
  onGoogleSheetLoad: () => void;
  googleApiConfigured: boolean;
  bulkUrlsText: string;
  onBulkUrlsTextChange: (text: string) => void;
  onBulkUrlsContinue: () => void;
  uploadProgress: number;
  busy: boolean;
  isViewer: boolean;
  maxFileBytes: number;
  maxRows: number;
  recentJobs: ImportJobItem[];
  onOpenHistory: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const maxMbLabel = (maxFileBytes / (1024 * 1024)).toFixed(0);
  const bulkUrlPreview = method === "urls" && bulkUrlsText.trim() ? parseBulkSocialUrls(bulkUrlsText, maxRows) : [];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        {/* Source Selection Cards */}
        <section aria-label="Import source">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {SOURCE_OPTIONS.map(({ key, title, subtitle, Icon }) => {
              const active = method === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onMethodChange(key)}
                  className={`group flex flex-col items-start gap-2 rounded-xl border p-3.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A1A] ${
                    active
                      ? "border-[#FF7A1A] bg-[#1C1C21]"
                      : "border-[#27272A] bg-[#141418] hover:border-zinc-600 hover:bg-[#1C1C21]/60"
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                      active
                        ? "border-[#FF7A1A]/40 bg-[#FF7A1A]/15 text-[#FF7A1A]"
                        : "border-[#27272A] bg-[#0C0C0F] text-[#A1A1AA] group-hover:text-[#F4F4F5]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#F4F4F5]">{title}</div>
                    <div className="text-xs text-[#A1A1AA]">{subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Source Input Area */}
        <section className="rounded-xl border border-[#27272A] bg-[#141418] p-5">
          {(method === "csv" || method === "excel") && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isViewer) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !isViewer) onFileSelected(f);
                }}
                className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-9 text-center transition-colors duration-150 ${
                  dragActive
                    ? "border-[#FF7A1A] bg-[#FF7A1A]/10"
                    : "border-[#27272A] bg-[#0C0C0F]/60 hover:border-zinc-600"
                }`}
              >
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[#27272A] bg-[#1C1C21] text-[#FF7A1A]">
                  <IconUploadCloud className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-[#F4F4F5]">
                  Drop your {method === "csv" ? "CSV" : "Excel"} file here, or{" "}
                  <button
                    type="button"
                    disabled={busy || isViewer}
                    onClick={() => fileInputRef.current?.click()}
                    className="font-semibold text-[#FF7A1A] underline-offset-4 hover:underline disabled:opacity-50"
                  >
                    browse files
                  </button>
                </p>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  {method === "csv" ? ".csv, .tsv" : ".xlsx, .xls"} · Max {maxMbLabel} MB · Up to{" "}
                  {maxRows.toLocaleString("en-IN")} rows
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={method === "csv" ? ".csv,.tsv,.txt" : ".xlsx,.xls"}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && !isViewer) onFileSelected(f);
                  }}
                />
              </div>

              {selectedFile && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#27272A] bg-[#1C1C21] px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#22C55E]/15 text-[#22C55E]">
                      <IconCheck className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[#F4F4F5]">{selectedFile.name}</div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA] tabular-nums">
                        <span>
                          {selectedFile.size >= 1024 * 1024
                            ? `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`
                            : `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`}
                        </span>
                        {parsedRowCount != null && parsedColCount != null && (
                          <span>
                            · {parsedRowCount.toLocaleString("en-IN")} rows · {parsedColCount} columns
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || isViewer}
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-lg border border-[#27272A] bg-[#141418] px-3 py-1.5 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600 hover:bg-[#1C1C21] disabled:opacity-50"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        onRemoveFile();
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      className="rounded-lg border border-[#27272A] bg-[#141418] px-3 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#EF4444]/40 hover:text-[#EF4444] disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}

              {uploadProgress > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
                    <span>Uploading &amp; parsing spreadsheet…</span>
                    <span className="tabular-nums font-medium text-[#F4F4F5]">{uploadProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
                    <div
                      className="h-full rounded-full bg-[#FF7A1A] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {method === "google_sheets" && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-lg border border-[#27272A] bg-[#1C1C21]/70 px-3.5 py-2.5 text-xs text-[#A1A1AA]">
                <IconInfo className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                {googleApiConfigured ? (
                  <span>
                    Google Sheets API is connected. Paste any authorized spreadsheet link or published CSV URL.
                  </span>
                ) : (
                  <span>
                    Share your sheet as <strong className="text-[#F4F4F5]">Anyone with the link</strong> or{" "}
                    <strong className="text-[#F4F4F5]">Publish to web (CSV)</strong>, then paste the URL below.
                  </span>
                )}
              </div>
              <div>
                <label htmlFor="google-sheet-url" className="block text-xs font-medium text-[#F4F4F5]">
                  Google Sheets URL
                </label>
                <input
                  id="google-sheet-url"
                  type="url"
                  value={googleUrl}
                  onChange={(e) => onGoogleUrlChange(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <PendingButton
                  pending={busy}
                  type="button"
                  disabled={isViewer || !googleUrl.trim()}
                  onClick={onGoogleSheetLoad}
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-[#FF7A1A] px-4 text-sm font-semibold text-[#0C0C0F] transition hover:brightness-110 disabled:opacity-50"
                >
                  Load Sheet
                </PendingButton>
                <button
                  type="button"
                  onClick={() => onMethodChange("csv")}
                  className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-3.5 text-xs font-medium text-[#F4F4F5] transition hover:border-zinc-600"
                >
                  Upload CSV instead
                </button>
              </div>
            </div>
          )}

          {method === "urls" && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="bulk-urls-textarea" className="block text-xs font-medium text-[#F4F4F5]">
                    Instagram &amp; Social Profile URLs
                  </label>
                  <span className="text-xs text-[#A1A1AA]">One URL or @handle per line</span>
                </div>
                <textarea
                  id="bulk-urls-textarea"
                  rows={7}
                  value={bulkUrlsText}
                  onChange={(e) => onBulkUrlsTextChange(e.target.value)}
                  placeholder={"https://www.instagram.com/creator_one/\n@creator_two\nhttps://www.youtube.com/@techchannel"}
                  className="mt-1.5 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] p-3 font-mono text-xs leading-relaxed text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
                />
                <p className="mt-1.5 text-xs text-[#A1A1AA]">
                  Thunder normalizes handles and links without fabricating missing metrics.
                </p>
              </div>

              {bulkUrlPreview.length > 0 && (
                <div className="rounded-lg border border-[#27272A] bg-[#0C0C0F]">
                  <div className="flex flex-wrap items-center gap-4 border-b border-[#27272A] px-3.5 py-2 text-xs text-[#A1A1AA]">
                    <span>
                      Lines: <strong className="text-[#F4F4F5] tabular-nums">{bulkUrlPreview.length}</strong>
                    </span>
                    <span>
                      Valid:{" "}
                      <strong className="text-[#22C55E] tabular-nums">
                        {bulkUrlPreview.filter((x) => x.valid && !x.duplicateInPaste).length}
                      </strong>
                    </span>
                    <span>
                      Duplicates:{" "}
                      <strong className="text-[#F59E0B] tabular-nums">
                        {bulkUrlPreview.filter((x) => x.duplicateInPaste).length}
                      </strong>
                    </span>
                    <span>
                      Invalid:{" "}
                      <strong className="text-[#EF4444] tabular-nums">
                        {bulkUrlPreview.filter((x) => !x.valid).length}
                      </strong>
                    </span>
                  </div>
                  <div className="max-h-44 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="border-b border-[#27272A] bg-[#141418] text-left text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                        <tr>
                          <th className="px-3 py-1.5">Line</th>
                          <th className="px-3 py-1.5">Platform</th>
                          <th className="px-3 py-1.5">Normalized URL</th>
                          <th className="px-3 py-1.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#27272A]/70">
                        {bulkUrlPreview.slice(0, 50).map((item) => {
                          const media =
                            !item.valid && item.platform === "instagram"
                              ? extractInstagramMediaUrl(item.rawInput)
                              : null;
                          return (
                            <tr key={item.lineNumber}>
                              <td className="px-3 py-1.5 tabular-nums text-[#A1A1AA]">#{item.lineNumber}</td>
                              <td className="px-3 py-1.5 font-medium text-[#F4F4F5]">{cap(item.platform)}</td>
                              <td className="max-w-xs truncate px-3 py-1.5 text-[#A1A1AA]">
                                {item.canonicalUrl ?? media?.canonicalUrl ?? item.rawInput}
                              </td>
                              <td className="px-3 py-1.5">
                                {media ? (
                                  <span className="text-[#F59E0B]">Reel / Post link</span>
                                ) : !item.valid ? (
                                  <span className="text-[#EF4444]">{item.error || "Invalid"}</span>
                                ) : item.duplicateInPaste ? (
                                  <span className="text-[#A1A1AA]">Duplicate</span>
                                ) : (
                                  <span className="text-[#22C55E]">Ready</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end">
                <PendingButton
                  pending={busy}
                  type="button"
                  disabled={isViewer || bulkUrlPreview.length === 0}
                  onClick={onBulkUrlsContinue}
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-[#FF7A1A] px-4 text-sm font-semibold text-[#0C0C0F] transition hover:brightness-110 disabled:opacity-50"
                >
                  Continue to Validate
                </PendingButton>
              </div>
            </div>
          )}
        </section>

        {/* Recent Imports */}
        {recentJobs.length > 0 && (
          <section className="rounded-xl border border-[#27272A] bg-[#141418]">
            <div className="flex items-center justify-between border-b border-[#27272A] px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F4F4F5]">Recent Imports</h2>
                <span className="rounded-md bg-[#1C1C21] px-2 py-0.5 text-xs tabular-nums text-[#A1A1AA]">
                  {recentJobs.length}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenHistory}
                className="text-xs font-medium text-[#FF7A1A] hover:underline"
              >
                View all history
              </button>
            </div>
            <div className="divide-y divide-[#27272A]/80">
              {recentJobs.slice(0, 4).map((job) => (
                <div
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[#F4F4F5]">
                      {job.file_name || "Untitled import"}
                    </div>
                    <div className="truncate text-[#A1A1AA]">
                      {job.campaign?.name || job.campaign_name || "Directory only"} ·{" "}
                      {dateTimeIN(job.created_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-[#A1A1AA]">{job.total_rows} rows</span>
                    <span className="rounded-md bg-[#22C55E]/10 px-2 py-0.5 font-medium text-[#22C55E]">
                      +{job.created_count}
                    </span>
                    <span className="rounded-md border border-[#27272A] bg-[#1C1C21] px-2 py-0.5 capitalize text-[#A1A1AA]">
                      {job.status.replace(/_/g, " ")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Contextual Help Panel */}
      <aside className="space-y-4">
        <div className="rounded-xl border border-[#27272A] bg-[#141418] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[#F4F4F5]">Formatting Guide</h2>
          <p className="text-xs leading-relaxed text-[#A1A1AA]">
            Thunder auto-detects headers, normalizes Instagram handles, and separates permanent creator rates from campaign deal payouts.
          </p>
          <div className="space-y-2 border-t border-[#27272A] pt-3">
            <div className="text-xs font-medium text-[#F4F4F5]">Recommended columns</div>
            <div className="flex flex-wrap gap-1.5">
              {["Name", "Instagram Handle", "Profile URL", "Followers", "City", "Category", "Reel Rate"].map((col) => (
                <span
                  key={col}
                  className="rounded-md border border-[#27272A] bg-[#1C1C21] px-2 py-0.5 text-[11px] text-[#A1A1AA]"
                >
                  {col}
                </span>
              ))}
            </div>
          </div>
          <div className="space-y-2 border-t border-[#27272A] pt-3">
            <div className="text-xs font-medium text-[#F4F4F5]">Download Templates</div>
            <div className="flex flex-col gap-2">
              <a
                href="/api/imports/template?format=csv"
                className="inline-flex items-center justify-between rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-2 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
              >
                <span>Sample CSV Template</span>
                <IconDownload className="h-3.5 w-3.5 text-[#A1A1AA]" />
              </a>
              <a
                href="/api/imports/template?format=xlsx"
                className="inline-flex items-center justify-between rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-2 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
              >
                <span>Sample Excel Template</span>
                <IconDownload className="h-3.5 w-3.5 text-[#A1A1AA]" />
              </a>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
