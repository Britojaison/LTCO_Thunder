"use client";

import type { CountryCode } from "libphonenumber-js";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PendingButton } from "@/components/ui/pending-button";
import { THUNDER_FIELDS, type ThunderFieldDef } from "@/lib/import/fields";
import type {
  ColumnMappingRecord,
  ColumnMappingSuggestion,
  MappingTemplateItem,
  ParseApiResponse,
  ThunderFieldKey,
} from "./types";

const DEAL_COLUMN_PATTERN =
  /^(client[_\s]?price|cost[_\s]?to[_\s]?client|client[_\s]?fee|client[_\s]?budget|budget|payout|creator[_\s]?fee|creator[_\s]?payout|reel[_\s]?rate|cost|fee|payment[_\s]?status|profit|invoice[_\s]?link|poc|product)$/i;

type SmartGroupName =
  | "Influencer Details"
  | "Instagram & Social Media"
  | "Location & Category"
  | "Contact Information"
  | "Creator Pricing"
  | "Campaign & Deal Information"
  | "Other Fields";

const SMART_GROUPS: SmartGroupName[] = [
  "Influencer Details",
  "Instagram & Social Media",
  "Location & Category",
  "Contact Information",
  "Creator Pricing",
  "Campaign & Deal Information",
  "Other Fields",
];

function getSmartGroup(field: ThunderFieldDef): SmartGroupName {
  if (field.key === "name" || field.key === "bio" || field.key === "gender" || field.key === "age_group") {
    return "Influencer Details";
  }
  if (
    field.key === "handle" ||
    field.key === "instagram_profile_url" ||
    field.key === "sample_posts" ||
    field.key === "youtube_channel_name" ||
    field.key === "youtube_channel_url" ||
    field.key === "facebook_profile_url" ||
    field.key === "other_profiles" ||
    field.key === "platform_account_id" ||
    field.group === "Metrics"
  ) {
    return "Instagram & Social Media";
  }
  if (
    field.key === "city" ||
    field.key === "state" ||
    field.key === "country" ||
    field.key === "languages" ||
    field.key === "niche_tags" ||
    field.key === "subcategory" ||
    field.key === "content_styles" ||
    field.key === "formats"
  ) {
    return "Location & Category";
  }
  if (field.group === "Contact" || field.key === "manager_name" || field.key === "manager_contact") {
    return "Contact Information";
  }
  if (field.group === "Pricing") {
    return "Creator Pricing";
  }
  if (field.key === "negotiation_notes") {
    return "Campaign & Deal Information";
  }
  return "Other Fields";
}

function inferDataTypeIcon(header: string, sample: string): { label: string; path: string } {
  const h = header.toLowerCase();
  const s = sample.toLowerCase();
  if (/url|link|instagram|youtube|facebook|profile/.test(h) || /https?:\/\/|instagram\.com/.test(s)) {
    return { label: "URL", path: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" };
  }
  if (/cost|price|fee|rate|payout|budget|profit|₹|\$/.test(h) || /[₹$€£]/.test(s)) {
    return { label: "Currency", path: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" };
  }
  if (/rate|er\b|engagement|%/.test(h) || /%/.test(s)) {
    return { label: "Percentage", path: "M19 5 5 19M6.5 6.5h.01M17.5 17.5h.01" };
  }
  if (/city|state|country|location|region/.test(h)) {
    return { label: "Location", path: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" };
  }
  if (/date|month|updated|created/.test(h)) {
    return { label: "Date", path: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" };
  }
  if (/follower|view|like|comment|share|save|count|sub|phone|whatsapp/.test(h) || /^\d[\d,.kmb\s]+$/i.test(s.trim())) {
    return { label: "Number", path: "M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" };
  }
  return { label: "Text", path: "M4 7V4h16v3M9 20h6M12 4v16" };
}

function SearchableDestinationSelect({
  header,
  value,
  mappedTargetsColumns,
  isDealColumn,
  onFocusColumn,
  onChange,
}: {
  header: string;
  value: ThunderFieldKey | "__custom__" | null;
  mappedTargetsColumns: Map<ThunderFieldKey, string[]>;
  isDealColumn: boolean;
  onFocusColumn: () => void;
  onChange: (next: ThunderFieldKey | "__custom__" | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const currentLabel =
    value === "__custom__"
      ? "Save as Custom Field"
      : value
        ? (THUNDER_FIELDS.find((f) => f.key === value)?.label ?? value)
        : "Skip this column";

  const q = query.trim().toLowerCase();

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        aria-label={`Import as for ${header}`}
        aria-expanded={open}
        onClick={() => {
          onFocusColumn();
          setOpen((v) => !v);
          setQuery("");
        }}
        className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-xs font-medium transition-colors duration-150 focus:border-[#FF7A1A] focus:outline-none ${
          value
            ? "border-[#27272A] bg-[#1C1C21] text-[#F4F4F5] hover:border-zinc-600"
            : isDealColumn
              ? "border-amber-500/35 bg-[#1C1C21] text-amber-200 hover:border-amber-400/50"
              : "border-[#27272A] bg-[#141418] text-[#A1A1AA] hover:border-zinc-700 hover:text-[#F4F4F5]"
        }`}
      >
        <span className="truncate">{currentLabel}</span>
        <svg className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-80 overflow-hidden rounded-xl border border-[#27272A] bg-[#1C1C21] shadow-2xl">
          <div className="border-b border-[#27272A] p-2">
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search destination fields…"
              className="h-8 w-full rounded-lg border border-[#27272A] bg-[#141418] px-2.5 text-xs text-[#F4F4F5] placeholder:text-[#A1A1AA] focus:border-[#FF7A1A] focus:outline-none"
            />
          </div>
          <div className="max-h-72 overflow-y-auto p-1.5 text-xs [color-scheme:dark]">
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                value === null ? "bg-[#FF7A1A]/15 text-[#FF7A1A]" : "text-[#A1A1AA] hover:bg-white/5 hover:text-[#F4F4F5]"
              }`}
            >
              <div>
                <div className="font-medium">Skip this column</div>
                <div className="text-[11px] text-[#A1A1AA]/80">Do not import values from this column</div>
              </div>
              {value === null && <span>✓</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                onChange("__custom__");
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                value === "__custom__" ? "bg-[#FF7A1A]/15 text-[#FF7A1A]" : "text-[#F4F4F5] hover:bg-white/5"
              }`}
            >
              <div>
                <div className="font-medium">Save as Custom Field</div>
                <div className="text-[11px] text-[#A1A1AA]">Store as custom metadata on the profile</div>
              </div>
              {value === "__custom__" && <span>✓</span>}
            </button>

            {SMART_GROUPS.map((groupName) => {
              const fields = THUNDER_FIELDS.filter(
                (f) =>
                  getSmartGroup(f) === groupName &&
                  (!q ||
                    f.label.toLowerCase().includes(q) ||
                    f.description.toLowerCase().includes(q)),
              );
              if (fields.length === 0) return null;
              return (
                <div key={groupName} className="mt-2 border-t border-[#27272A]/70 pt-2">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                    {groupName}
                  </div>
                  {groupName === "Creator Pricing" && (
                    <p className="px-2.5 pb-1 text-[11px] text-amber-300/80">
                      Permanent creator rate card — avoid mapping one-off campaign payouts here.
                    </p>
                  )}
                  {fields.map((f) => {
                    const claimedByOther = (mappedTargetsColumns.get(f.key) ?? []).filter((c) => c !== header);
                    const isTakenElsewhere = claimedByOther.length > 0;
                    const selected = value === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        disabled={isTakenElsewhere}
                        onClick={() => {
                          onChange(f.key);
                          setOpen(false);
                        }}
                        className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                          selected
                            ? "bg-[#FF7A1A]/15 text-[#FF7A1A]"
                            : isTakenElsewhere
                              ? "cursor-not-allowed text-zinc-600"
                              : "text-[#F4F4F5] hover:bg-white/5"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{f.label}</div>
                          <div className="truncate text-[11px] text-[#A1A1AA]">{f.description}</div>
                        </div>
                        {isTakenElsewhere && (
                          <span className="shrink-0 text-[10px] text-zinc-500">Used</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function SmartMappingStep({
  parseData,
  selectedFile,
  mapping,
  suggestions,
  templates,
  templateName,
  setTemplateName,
  mappingFilter,
  setMappingFilter,
  defaultCountry,
  setDefaultCountry,
  defaultCurrency,
  setDefaultCurrency,
  autoCategorize,
  setAutoCategorize,
  savingMapping,
  busy,
  maxRows,
  duplicateMappingConflicts,
  mappedTargetsColumns,
  onFileParse,
  onGoogleSheetParse,
  onApplyTemplate,
  onSaveTemplate,
  onAutoMap,
  onUpdateColumnMapping,
  onBack,
  onCancel,
  onContinue,
}: {
  parseData: ParseApiResponse;
  selectedFile: File | null;
  mapping: ColumnMappingRecord;
  suggestions: ColumnMappingSuggestion[];
  templates: MappingTemplateItem[];
  templateName: string;
  setTemplateName: (v: string) => void;
  mappingFilter: "all" | "mapped" | "review" | "ignored";
  setMappingFilter: (v: "all" | "mapped" | "review" | "ignored") => void;
  defaultCountry: CountryCode;
  setDefaultCountry: (v: CountryCode) => void;
  defaultCurrency: string;
  setDefaultCurrency: (v: string) => void;
  autoCategorize: boolean;
  setAutoCategorize: (v: boolean) => void;
  savingMapping: boolean;
  busy: boolean;
  maxRows: number;
  duplicateMappingConflicts: { field: ThunderFieldKey; columns: string[] }[];
  mappedTargetsColumns: Map<ThunderFieldKey, string[]>;
  onFileParse: (file: File, opts?: { sheetName?: string; headerRow?: number }) => Promise<void>;
  onGoogleSheetParse: (headerRow?: number) => Promise<void>;
  onApplyTemplate: (templateId: string) => void;
  onSaveTemplate: () => void;
  onAutoMap: () => void;
  onUpdateColumnMapping: (sourceColumn: string, target: ThunderFieldKey | "__custom__" | null) => void;
  onBack: () => void;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const [focusedColumn, setFocusedColumn] = useState<string | null>(null);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [showSavePopover, setShowSavePopover] = useState(false);
  const [showFullSheetModal, setShowFullSheetModal] = useState(false);
  const [templateFeedback, setTemplateFeedback] = useState<string | null>(null);

  const stats = useMemo(() => {
    let autoMatched = 0;
    let manualMatched = 0;
    let needsReview = 0;
    let ignored = 0;

    for (const header of parseData.parsed.headers) {
      const target = mapping[header] ?? null;
      const sug = suggestions.find((s) => s.sourceColumn === header);
      if (target === null) {
        if (sug?.needsReview) needsReview += 1;
        else ignored += 1;
      } else if (sug && sug.targetField === target && !sug.needsReview) {
        autoMatched += 1;
      } else {
        manualMatched += 1;
      }
    }

    const total = parseData.parsed.headers.length;
    const mapped = autoMatched + manualMatched;
    const reviewed = total - needsReview;
    const completionPct = total > 0 ? Math.round((reviewed / total) * 100) : 100;

    return { total, autoMatched, manualMatched, mapped, needsReview, ignored, completionPct };
  }, [parseData.parsed.headers, mapping, suggestions]);

  const visibleHeaders = useMemo(() => {
    return parseData.parsed.headers.filter((header) => {
      const sug = suggestions.find((s) => s.sourceColumn === header);
      const target = mapping[header] ?? null;
      const isNeedsReview = target === null && Boolean(sug?.needsReview);
      if (mappingFilter === "mapped") return target !== null;
      if (mappingFilter === "review") return isNeedsReview;
      if (mappingFilter === "ignored") return target === null && !isNeedsReview;
      return true;
    });
  }, [parseData.parsed.headers, mapping, suggestions, mappingFilter]);

  const isExcel = parseData.sourceType === "excel" || /\.xlsx?$/i.test(parseData.fileName);
  const fileSizeLabel =
    parseData.fileSize && parseData.fileSize > 0
      ? parseData.fileSize >= 1024 * 1024
        ? `${(parseData.fileSize / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(parseData.fileSize / 1024))} KB`
      : null;

  return (
    <div className="space-y-5 pb-24">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* LEFT SECTION (~70% -> 8/12 cols): Smart Mapping */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <div className="overflow-hidden rounded-xl border border-[#27272A] bg-[#141418]">
            {/* Smart Mapping Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5 pb-4">
              <div>
                <h2 className="text-[19px] font-semibold tracking-tight text-[#F4F4F5]">
                  Match your spreadsheet columns
                </h2>
                <p className="mt-1 text-[13px] text-[#A1A1AA]">
                  Thunder automatically matched{" "}
                  <span className="font-semibold tabular-nums text-[#F4F4F5]">{stats.autoMatched}</span> of your{" "}
                  <span className="font-semibold tabular-nums text-[#F4F4F5]">{stats.total}</span> columns.{" "}
                  {stats.needsReview > 0
                    ? "Review the remaining fields before continuing."
                    : "All columns are reviewed and ready for validation."}
                </p>
              </div>

              {/* Organized Toolbar */}
              <div className="relative flex flex-wrap items-center gap-2">
                {suggestions.length > 0 && (
                  <button
                    type="button"
                    onClick={onAutoMap}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-xs font-medium text-[#F4F4F5] transition-colors duration-150 hover:border-zinc-600"
                  >
                    Auto-map
                  </button>
                )}

                {templates.length > 0 && (
                  <select
                    aria-label="Use Template"
                    defaultValue=""
                    onChange={(e) => {
                      if (!e.target.value) return;
                      onApplyTemplate(e.target.value);
                      setTemplateFeedback("Template applied");
                      setTimeout(() => setTemplateFeedback(null), 2500);
                    }}
                    className="h-8 rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 text-xs font-medium text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                  >
                    <option value="">Use Template</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowSavePopover((v) => !v);
                    setShowMoreOptions(false);
                  }}
                  className="inline-flex h-8 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-xs font-medium text-[#F4F4F5] transition-colors duration-150 hover:border-zinc-600"
                >
                  Save as Template
                </button>

                <button
                  type="button"
                  aria-expanded={showMoreOptions}
                  onClick={() => {
                    setShowMoreOptions((v) => !v);
                    setShowSavePopover(false);
                  }}
                  className="inline-flex h-8 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-xs font-medium text-[#A1A1AA] transition-colors duration-150 hover:border-zinc-600 hover:text-[#F4F4F5]"
                >
                  More Options
                </button>

                {showSavePopover && (
                  <div className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-[#27272A] bg-[#1C1C21] p-3 shadow-2xl">
                    <label className="block text-xs font-medium text-[#F4F4F5]">Template name</label>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        placeholder="e.g. Agency Master Sheet"
                        className="h-8 flex-1 rounded-lg border border-[#27272A] bg-[#141418] px-2.5 text-xs text-[#F4F4F5] placeholder:text-[#A1A1AA]/60 focus:border-[#FF7A1A] focus:outline-none"
                      />
                      <PendingButton
                        type="button"
                        pending={savingMapping}
                        onClick={() => {
                          onSaveTemplate();
                          setShowSavePopover(false);
                          setTemplateFeedback("Template saved");
                          setTimeout(() => setTemplateFeedback(null), 2500);
                        }}
                        className="h-8 rounded-lg bg-[#FF7A1A] px-3 text-xs font-semibold text-[#0C0C0F] hover:bg-[#fb8c3c]"
                      >
                        Save
                      </PendingButton>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {templateFeedback && (
              <p className="px-6 pb-2 text-xs text-emerald-400" role="status">
                {templateFeedback}
              </p>
            )}

            {/* Collapsible Advanced Settings (Import Defaults) */}
            {showMoreOptions && (
              <div className="mx-6 mb-4 space-y-3 rounded-xl border border-[#27272A] bg-[#1C1C21]/60 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F4F4F5]">Import Defaults &amp; Parsing Options</span>
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions(false)}
                    className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5]"
                  >
                    Close
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {parseData.parsed.sheetNames.length > 1 && (
                    <label className="block text-xs">
                      <span className="text-[#A1A1AA]">Excel Worksheet</span>
                      <select
                        value={parseData.parsed.selectedSheet}
                        onChange={(e) => selectedFile && onFileParse(selectedFile, { sheetName: e.target.value })}
                        className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#141418] px-2.5 text-xs text-[#F4F4F5]"
                      >
                        {parseData.parsed.sheetNames.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="block text-xs">
                    <span className="text-[#A1A1AA]">Header Row (Auto: {parseData.parsed.detectedHeaderRow + 1})</span>
                    <select
                      value={parseData.parsed.headerRow}
                      onChange={(e) => {
                        const nextRow = Number(e.target.value);
                        if (parseData.sourceType === "google_sheets") void onGoogleSheetParse(nextRow);
                        else if (selectedFile) void onFileParse(selectedFile, { sheetName: parseData.parsed.selectedSheet, headerRow: nextRow });
                      }}
                      className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#141418] px-2.5 text-xs text-[#F4F4F5]"
                    >
                      {Array.from({ length: Math.min(10, Math.max(1, parseData.parsed.rawPreviewRows.length)) }, (_, i) => (
                        <option key={i} value={i}>Row {i + 1}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs">
                    <span className="text-[#A1A1AA]">Default Phone Country</span>
                    <select
                      value={defaultCountry}
                      onChange={(e) => setDefaultCountry(e.target.value as CountryCode)}
                      className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#141418] px-2.5 text-xs text-[#F4F4F5]"
                    >
                      <option value="IN">India (+91)</option>
                      <option value="US">United States (+1)</option>
                      <option value="GB">United Kingdom (+44)</option>
                      <option value="AE">UAE (+971)</option>
                      <option value="SG">Singapore (+65)</option>
                    </select>
                  </label>
                  <label className="block text-xs">
                    <span className="text-[#A1A1AA]">Default Pricing Currency</span>
                    <select
                      value={defaultCurrency}
                      onChange={(e) => setDefaultCurrency(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#141418] px-2.5 text-xs text-[#F4F4F5]"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="">None (explicit only)</option>
                    </select>
                  </label>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                  <input
                    type="checkbox"
                    checked={autoCategorize}
                    onChange={(e) => setAutoCategorize(e.target.checked)}
                    className="accent-[#FF7A1A]"
                  />
                  Auto-categorise unclassified influencers from bio/tags
                </label>
              </div>
            )}

            {/* Attention Banner when Needs Review > 0 */}
            {stats.needsReview > 0 && (
              <div className="mx-6 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                <span className="leading-snug">
                  <strong className="font-semibold text-amber-300">
                    {stats.needsReview} {stats.needsReview === 1 ? "column needs" : "columns need"} your attention.
                  </strong>{" "}
                  Choose where to import them or skip them.
                </span>
                {mappingFilter !== "review" && (
                  <button
                    type="button"
                    onClick={() => setMappingFilter("review")}
                    className="shrink-0 rounded-md border border-amber-500/40 bg-[#1C1C21] px-2.5 py-1 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/20"
                  >
                    Review unmatched columns
                  </button>
                )}
              </div>
            )}

            {parseData.parsed.truncated && (
              <p className="mx-6 mb-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
                File contains {parseData.parsed.totalRowsBeforeLimit.toLocaleString("en-IN")} rows; bounded to the first{" "}
                {maxRows.toLocaleString("en-IN")} rows.
              </p>
            )}

            {duplicateMappingConflicts.length > 0 && (
              <div role="alert" className="mx-6 mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
                Each destination field can only be mapped once. Resolve:{" "}
                {duplicateMappingConflicts
                  .map(
                    (c) =>
                      `${THUNDER_FIELDS.find((f) => f.key === c.field)?.label ?? c.field} (${c.columns.join(", ")})`,
                  )
                  .join("; ")}
              </div>
            )}

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-[#27272A] px-6 pb-3">
              {(
                [
                  ["all", "All Columns", stats.total],
                  ["mapped", "Matched", stats.mapped],
                  ["review", "Needs Review", stats.needsReview],
                  ["ignored", "Ignored", stats.ignored],
                ] as const
              ).map(([key, label, count]) => {
                const active = mappingFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMappingFilter(key)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A1A]/60 ${
                      active
                        ? "border-[#FF7A1A]/40 bg-[#FF7A1A]/12 text-[#FF7A1A]"
                        : "border-transparent text-[#A1A1AA] hover:bg-white/5 hover:text-[#F4F4F5]"
                    }`}
                  >
                    <span>{label}</span>
                    <span className="tabular-nums opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* 4-Column Continuous Mapping Table (25% / 27% / 34% / 14%) */}
            <div className="overflow-x-visible">
              <table className="w-full table-fixed text-left">
                <colgroup>
                  <col className="w-[25%]" />
                  <col className="w-[27%]" />
                  <col className="w-[34%]" />
                  <col className="w-[14%]" />
                </colgroup>
                <thead className="border-b border-[#27272A] text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                  <tr>
                    <th className="py-3 pl-6 pr-2 align-middle">Your Spreadsheet</th>
                    <th className="px-2 py-3 align-middle">Sample Data</th>
                    <th className="px-2 py-3 align-middle">Import As</th>
                    <th className="py-3 pl-2 pr-6 text-right align-middle">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A]/70">
                  {visibleHeaders.map((header) => {
                    const sug = suggestions.find((s) => s.sourceColumn === header);
                    const target = mapping[header] ?? null;
                    const isDealColumn = DEAL_COLUMN_PATTERN.test(header.trim());
                    const sampleText = sug?.sampleValues.length ? sug.sampleValues.join(" · ") : "–";
                    const icon = inferDataTypeIcon(header, sampleText);
                    const isNeedsReview = target === null && Boolean(sug?.needsReview);
                    const isAutoMatched = target !== null && sug?.targetField === target && !sug.needsReview;
                    const isSuggested = target !== null && sug?.targetField === target && Boolean(sug.needsReview);
                    const isFocused = focusedColumn === header;

                    let statusLabel = "Ignored";
                    let statusCls = "text-[#A1A1AA]";
                    let showCheckIcon = false;
                    if (isNeedsReview) {
                      statusLabel = "Needs Review";
                      statusCls = "text-amber-400";
                    } else if (isAutoMatched) {
                      statusLabel = "Matched";
                      statusCls = "text-emerald-400";
                      showCheckIcon = true;
                    } else if (isSuggested) {
                      statusLabel = "Suggested";
                      statusCls = "text-sky-400";
                    } else if (target !== null) {
                      statusLabel = "Matched";
                      statusCls = "text-emerald-400";
                      showCheckIcon = true;
                    }

                    const statusTooltip = sug?.confidence
                      ? `Auto-match confidence: ${Math.round(sug.confidence * 100)}%`
                      : undefined;

                    return (
                      <tr
                        key={header}
                        onMouseEnter={() => setFocusedColumn(header)}
                        className={`h-[62px] transition-colors duration-150 ${
                          isNeedsReview
                            ? "bg-amber-500/[0.04] hover:bg-amber-500/[0.07]"
                            : isFocused
                              ? "bg-white/[0.03]"
                              : "hover:bg-white/[0.02]"
                        } ${target === null && !isNeedsReview ? "opacity-60" : ""}`}
                      >
                        <td className="py-3 pl-6 pr-2 align-middle">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              title={icon.label}
                              aria-hidden="true"
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#27272A] bg-[#1C1C21] text-[#A1A1AA]"
                            >
                              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d={icon.path} />
                              </svg>
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-medium text-[#F4F4F5]" title={header}>
                                {header}
                              </div>
                              {isNeedsReview && (
                                <p className="mt-0.5 truncate text-[11px] text-amber-300/80" title={isDealColumn ? "Campaign deal column — keep skipped or save as custom field." : "We couldn't confidently identify this column. Choose where to import it or skip it."}>
                                  {isDealColumn
                                    ? "Campaign deal column"
                                    : "Choose a field or skip"}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-2 py-3 align-middle">
                          <p className="truncate text-[13px] text-[#A1A1AA]" title={sampleText}>
                            {sampleText}
                          </p>
                        </td>

                        <td className="px-2 py-3 align-middle">
                          <SearchableDestinationSelect
                            header={header}
                            value={target}
                            mappedTargetsColumns={mappedTargetsColumns}
                            isDealColumn={isDealColumn}
                            onFocusColumn={() => setFocusedColumn(header)}
                            onChange={(next) => onUpdateColumnMapping(header, next)}
                          />
                        </td>

                        <td className="py-3 pl-2 pr-6 text-right align-middle whitespace-nowrap">
                          <span
                            title={statusTooltip}
                            className={`inline-flex items-center justify-end gap-1.5 whitespace-nowrap text-xs font-medium ${statusCls}`}
                          >
                            {showCheckIcon && (
                              <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <circle cx="12" cy="12" r="10" />
                                <path d="m9 12 2 2 4-4" />
                              </svg>
                            )}
                            <span>{statusLabel}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleHeaders.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-xs text-[#A1A1AA]">
                        No columns match the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* RIGHT SECTION (~30% -> 4/12 cols): Preview, Summary & Guidance */}
        <div className="space-y-4 lg:col-span-4">
          {/* 9. Spreadsheet Preview Panel */}
          <details open className="group rounded-xl border border-[#27272A] bg-[#141418] p-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    isExcel
                      ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-400"
                      : "border-sky-500/25 bg-sky-500/10 text-sky-400"
                  }`}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[#F4F4F5]" title={parseData.fileName}>
                    {parseData.fileName}
                  </div>
                  <div className="text-[11px] tabular-nums text-[#A1A1AA]">
                    {parseData.parsed.rows.length.toLocaleString("en-IN")} rows · {parseData.parsed.headers.length} cols
                    {fileSizeLabel ? ` · ${fileSizeLabel}` : ""}
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                Parsed
              </span>
            </summary>

            <div className="mt-3 space-y-3 border-t border-[#27272A] pt-3">
              <div className="overflow-x-auto rounded-lg border border-[#27272A] bg-[#0C0C0F]">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-[#27272A] bg-[#1C1C21]/70 text-[#A1A1AA]">
                    <tr>
                      {parseData.parsed.headers.slice(0, 5).map((h) => (
                        <th
                          key={h}
                          className={`whitespace-nowrap px-2.5 py-1.5 font-medium ${
                            focusedColumn === h ? "bg-[#FF7A1A]/15 text-[#FF7A1A]" : ""
                          }`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272A]/60 text-[#A1A1AA]">
                    {parseData.parsed.rows.slice(0, 4).map((row, idx) => (
                      <tr key={idx}>
                        {parseData.parsed.headers.slice(0, 5).map((h) => (
                          <td
                            key={h}
                            className={`max-w-[110px] truncate whitespace-nowrap px-2.5 py-1.5 ${
                              focusedColumn === h ? "bg-[#FF7A1A]/10 text-[#F4F4F5]" : ""
                            }`}
                          >
                            {String((row as Record<string, unknown>)[h] ?? "–")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowFullSheetModal(true)}
                  className="font-medium text-[#FF7A1A] hover:underline"
                >
                  View full spreadsheet
                </button>
                <button
                  type="button"
                  onClick={onBack}
                  className="text-[#A1A1AA] hover:text-[#F4F4F5]"
                >
                  Replace file
                </button>
              </div>
            </div>
          </details>

          {/* 10. Import Summary Panel */}
          <details open className="rounded-xl border border-[#27272A] bg-[#141418] p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold text-[#F4F4F5]">
              Import Summary
            </summary>
            <div className="mt-3 space-y-3 border-t border-[#27272A] pt-3 text-xs">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[#A1A1AA]">Review completion</span>
                  <span className="font-semibold tabular-nums text-[#F4F4F5]">{stats.completionPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
                  <div
                    className="h-full bg-[#FF7A1A] transition-all duration-200"
                    style={{ width: `${stats.completionPct}%` }}
                  />
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-[#A1A1AA]">Total columns</dt>
                <dd className="text-right font-medium tabular-nums text-[#F4F4F5]">{stats.total}</dd>
                <dt className="text-[#A1A1AA]">Automatically matched</dt>
                <dd className="text-right font-medium tabular-nums text-emerald-400">{stats.autoMatched}</dd>
                <dt className="text-[#A1A1AA]">Manually matched</dt>
                <dd className="text-right font-medium tabular-nums text-[#F4F4F5]">{stats.manualMatched}</dd>
                <dt className="text-[#A1A1AA]">Needs review</dt>
                <dd className={`text-right font-medium tabular-nums ${stats.needsReview > 0 ? "text-amber-400" : "text-[#A1A1AA]"}`}>
                  {stats.needsReview}
                </dd>
                <dt className="text-[#A1A1AA]">Ignored</dt>
                <dd className="text-right font-medium tabular-nums text-[#A1A1AA]">{stats.ignored}</dd>
              </dl>
            </div>
          </details>

          {/* 11. Contextual Smart Guidance */}
          <details open className="rounded-xl border border-[#27272A] bg-[#141418] p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold text-[#F4F4F5]">
              Smart Guidance
            </summary>
            <ul className="mt-3 space-y-2 border-t border-[#27272A] pt-3 text-xs leading-relaxed text-[#A1A1AA]">
              <li>• Instagram profile URLs help Thunder identify existing influencers automatically.</li>
              <li>• Skip campaign-only payout columns instead of mapping them to permanent creator pricing.</li>
              <li>• Intentionally skipped columns do not block validation.</li>
              <li>• Save your mapping as a template to reuse on future agency sheets.</li>
            </ul>
          </details>
        </div>
      </div>

      {/* 13. Sticky Bottom Action Bar */}
      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#27272A] bg-[#141418]/95 px-5 py-3.5 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3.5 py-2 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#27272A] bg-[#141418] px-3.5 py-2 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-zinc-600 hover:text-[#F4F4F5]"
          >
            Cancel
          </button>
        </div>

        <div className="text-center text-xs text-[#A1A1AA] tabular-nums">
          {stats.mapped === 0 ? (
            <span className="text-amber-300">Map at least one column to continue</span>
          ) : stats.needsReview > 0 ? (
            <span>
              {stats.mapped} mapped · <strong className="text-amber-300">{stats.needsReview} needs review</strong> · {stats.ignored} skipped
            </span>
          ) : (
            <span>
              {stats.mapped} mapped · {stats.ignored} skipped · Ready for validation
            </span>
          )}
        </div>

        <PendingButton
          pending={busy}
          type="button"
          disabled={stats.mapped === 0 || duplicateMappingConflicts.length > 0}
          onClick={onContinue}
          className="inline-flex items-center gap-2 rounded-lg bg-[#FF7A1A] px-4 py-2 text-xs font-semibold text-[#0C0C0F] transition-colors hover:bg-[#fb8c3c] disabled:opacity-45"
        >
          <span>Continue to Validation</span>
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </svg>
        </PendingButton>
      </div>

      {/* Full Spreadsheet Preview Modal */}
      {showFullSheetModal && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowFullSheetModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Full spreadsheet preview"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#27272A] bg-[#141418] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#27272A] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-[#F4F4F5]">{parseData.fileName}</h3>
                <p className="text-xs tabular-nums text-[#A1A1AA]">
                  Showing first {Math.min(50, parseData.parsed.rows.length)} of {parseData.parsed.rows.length} rows
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFullSheetModal(false)}
                className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1.5 text-xs font-medium text-[#F4F4F5] hover:border-zinc-600"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-auto [color-scheme:dark]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#27272A] bg-[#1C1C21] text-[#A1A1AA]">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    {parseData.parsed.headers.map((h) => (
                      <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A]/70 text-[#F4F4F5]">
                  {parseData.parsed.rows.slice(0, 50).map((row, idx) => (
                    <tr key={idx} className="hover:bg-white/[0.02]">
                      <td className="px-3 py-2 tabular-nums text-[#A1A1AA]">{idx + 1}</td>
                      {parseData.parsed.headers.map((h) => (
                        <td key={h} className="max-w-[200px] truncate whitespace-nowrap px-3 py-2 text-[#A1A1AA]">
                          {String((row as Record<string, unknown>)[h] ?? "–")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
