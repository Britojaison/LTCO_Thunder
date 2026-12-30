"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CountryCode } from "libphonenumber-js";
import { PendingButton } from "@/components/ui/pending-button";
import { THUNDER_FIELDS, type ThunderFieldKey } from "@/lib/import/fields";
import {
  CAMPAIGN_FINANCIAL_TARGETS,
  isCampaignFinancialTarget,
  isCustomFieldTarget,
  type ColumnMappingTarget,
} from "@/lib/import/mapper";
import type {
  ColumnMappingRecord,
  ColumnMappingSuggestion,
  MappingTemplateItem,
  ParseApiResponse,
} from "../types";
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconSearch,
  IconSliders,
  IconSparkles,
  IconTable,
} from "./import-icons";

const DEAL_COLUMN_PATTERN =
  /^(client[_\s]?price|cost[_\s]?to[_\s]?client|client[_\s]?fee|client[_\s]?budget|budget|payout|creator[_\s]?fee|creator[_\s]?payout|reel[_\s]?rate|cost|fee|payment[_\s]?status|product)$/i;

type LogicalGroup = {
  label: string;
  keys: ThunderFieldKey[];
  note?: string;
};

const LOGICAL_FIELD_GROUPS: LogicalGroup[] = [
  {
    label: "Influencer information",
    keys: ["name", "bio", "gender", "age_group", "languages", "content_styles", "formats", "tags"],
  },
  {
    label: "Social media information",
    keys: [
      "handle",
      "instagram_profile_url",
      "sample_posts",
      "youtube_channel_name",
      "youtube_channel_url",
      "facebook_profile_url",
      "other_profiles",
      "platform_account_id",
      "followers",
      "youtube_subscribers",
      "engagement_rate",
      "avg_reel_views",
      "avg_likes",
      "avg_comments",
      "avg_shares",
      "avg_saves",
      "avg_reposts",
    ],
  },
  {
    label: "Contact information",
    keys: ["email", "phone", "whatsapp", "manager_name", "manager_contact"],
  },
  {
    label: "Location and category",
    keys: ["city", "state", "country", "niche_tags", "subcategory"],
  },
  {
    label: "Creator pricing",
    note: "Permanent creator rate card",
    keys: [
      "rate_reel",
      "rate_story",
      "rate_carousel",
      "rate_youtube_video",
      "rate_collab",
      "open_to_barter",
      "gst_registered",
      "negotiation_notes",
      "source",
    ],
  },
];

const FIELD_BY_KEY = new Map(THUNDER_FIELDS.map((f) => [f.key, f]));

const CAMPAIGN_DEAL_BY_KEY = new Map<string, (typeof CAMPAIGN_FINANCIAL_TARGETS)[number]>(
  CAMPAIGN_FINANCIAL_TARGETS.map((t) => [t.key, t]),
);

function targetLabel(value: ColumnMappingTarget): string {
  if (value === null) return "Ignore column";
  if (isCustomFieldTarget(value)) return "Save as Custom Field";
  if (isCampaignFinancialTarget(value)) return CAMPAIGN_DEAL_BY_KEY.get(value)?.label ?? value;
  return FIELD_BY_KEY.get(value)?.label ?? value;
}

function FieldCombobox({
  header,
  value,
  mappedTargetsColumns,
  isDealColumn,
  onChange,
}: {
  header: string;
  value: ColumnMappingTarget;
  mappedTargetsColumns: Map<string, string[]>;
  isDealColumn: boolean;
  onChange: (next: ColumnMappingTarget) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  const currentLabel = targetLabel(value);

  const q = query.trim().toLowerCase();

  return (
    <div ref={containerRef} className="relative w-full max-w-xs">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Destination field for ${header}`}
        onClick={() => {
          setQuery("");
          setOpen((o) => !o);
        }}
        className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A1A] ${
          value === null
            ? "border-[#27272A] bg-[#0C0C0F] text-[#A1A1AA] hover:border-zinc-600"
            : "border-[#27272A] bg-[#1C1C21] text-[#F4F4F5] hover:border-zinc-600"
        }`}
      >
        <span className="truncate">{currentLabel}</span>
        <IconChevronDown className={`h-3.5 w-3.5 shrink-0 text-[#A1A1AA] transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 top-full z-40 mt-1.5 w-72 overflow-hidden rounded-xl border border-[#27272A] bg-[#141418] shadow-2xl"
        >
          <div className="border-b border-[#27272A] p-2">
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1AA]" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search destination fields…"
                className="h-8 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] pl-8 pr-2.5 text-xs text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 text-xs [color-scheme:dark]">
            {(!q || "ignore column".includes(q)) && (
              <button
                type="button"
                role="option"
                aria-selected={value === null}
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                  value === null ? "bg-[#1C1C21] font-medium text-[#F4F4F5]" : "text-[#A1A1AA] hover:bg-[#1C1C21]/70 hover:text-[#F4F4F5]"
                }`}
              >
                <span>Ignore column</span>
                {value === null && <IconCheck className="h-3.5 w-3.5 text-[#FF7A1A]" />}
              </button>
            )}

            {(!q || "save as custom field".includes(q)) && (
              <button
                type="button"
                role="option"
                aria-selected={isCustomFieldTarget(value)}
                onClick={() => {
                  onChange("__custom__");
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                  isCustomFieldTarget(value) ? "bg-[#1C1C21] font-medium text-[#F4F4F5]" : "text-[#A1A1AA] hover:bg-[#1C1C21]/70 hover:text-[#F4F4F5]"
                }`}
              >
                <span>Save as Custom Field</span>
                {isCustomFieldTarget(value) && <IconCheck className="h-3.5 w-3.5 text-[#FF7A1A]" />}
              </button>
            )}

            {isDealColumn && (!q || "campaign deal information".includes(q)) && (
              <div className="mt-1.5 rounded-lg border border-[#38BDF8]/25 bg-[#38BDF8]/10 px-2.5 py-1.5 text-[11px] text-[#38BDF8]">
                Campaign deal columns (payout, client price, payment status) are captured per campaign deal automatically — avoid mapping them to permanent creator rates.
              </div>
            )}

            {(() => {
              const dealFields = CAMPAIGN_FINANCIAL_TARGETS.filter(
                (f) => !q || f.label.toLowerCase().includes(q) || f.key.toLowerCase().includes(q),
              );
              if (dealFields.length === 0) return null;
              return (
                <div className="mt-2">
                  <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#38BDF8]">
                    <span>Campaign deal information</span>
                    <span className="font-normal normal-case text-zinc-500">Per-campaign deal</span>
                  </div>
                  {dealFields.map((f) => {
                    const claimedBy = (mappedTargetsColumns.get(f.key) ?? []).filter((c) => c !== header);
                    const taken = claimedBy.length > 0;
                    const selected = value === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={taken}
                        onClick={() => {
                          onChange(f.key);
                          setOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                          selected
                            ? "bg-[#38BDF8]/15 font-medium text-[#38BDF8]"
                            : taken
                              ? "cursor-not-allowed text-zinc-600"
                              : "text-[#F4F4F5] hover:bg-[#1C1C21]"
                        }`}
                      >
                        <span className="truncate">{f.label}</span>
                        {taken ? (
                          <span className="shrink-0 text-[10px] text-zinc-500">({claimedBy[0]})</span>
                        ) : selected ? (
                          <IconCheck className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            {LOGICAL_FIELD_GROUPS.map((group) => {
              const fields = group.keys
                .map((k) => FIELD_BY_KEY.get(k))
                .filter((f): f is NonNullable<typeof f> => Boolean(f))
                .filter((f) => !q || f.label.toLowerCase().includes(q) || f.key.toLowerCase().includes(q));

              if (fields.length === 0) return null;

              return (
                <div key={group.label} className="mt-2">
                  <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                    <span>{group.label}</span>
                    {group.note && <span className="font-normal normal-case text-zinc-500">{group.note}</span>}
                  </div>
                  {fields.map((f) => {
                    const claimedBy = (mappedTargetsColumns.get(f.key) ?? []).filter((c) => c !== header);
                    const taken = claimedBy.length > 0;
                    const selected = value === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={taken}
                        onClick={() => {
                          onChange(f.key);
                          setOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                          selected
                            ? "bg-[#FF7A1A]/15 font-medium text-[#FF7A1A]"
                            : taken
                              ? "cursor-not-allowed text-zinc-600"
                              : "text-[#F4F4F5] hover:bg-[#1C1C21]"
                        }`}
                      >
                        <span className="truncate">{f.label}</span>
                        {taken ? (
                          <span className="shrink-0 text-[10px] text-zinc-500">({claimedBy[0]})</span>
                        ) : selected ? (
                          <IconCheck className="h-3.5 w-3.5 shrink-0 text-[#FF7A1A]" />
                        ) : null}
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

export function StepMapColumns({
  parseData,
  mapping,
  suggestions,
  templates,
  templateName,
  onTemplateNameChange,
  onSaveTemplate,
  savingMapping,
  onApplyTemplate,
  onUpdateMapping,
  onAutoMap,
  defaultCountry,
  onDefaultCountryChange,
  defaultCurrency,
  onDefaultCurrencyChange,
  autoCategorize,
  onAutoCategorizeChange,
  onReparseSheetOrHeader,
  maxRows,
  busy,
  onBack,
  onCancel,
  onContinue,
}: {
  parseData: ParseApiResponse;
  mapping: ColumnMappingRecord;
  suggestions: ColumnMappingSuggestion[];
  templates: MappingTemplateItem[];
  templateName: string;
  onTemplateNameChange: (name: string) => void;
  onSaveTemplate: () => void;
  savingMapping: boolean;
  onApplyTemplate: (templateId: string) => void;
  onUpdateMapping: (sourceColumn: string, nextField: ColumnMappingTarget) => void;
  onAutoMap: () => void;
  defaultCountry: CountryCode;
  onDefaultCountryChange: (c: CountryCode) => void;
  defaultCurrency: string;
  onDefaultCurrencyChange: (c: string) => void;
  autoCategorize: boolean;
  onAutoCategorizeChange: (v: boolean) => void;
  onReparseSheetOrHeader: (opts: { sheetName?: string; headerRow?: number }) => void;
  maxRows: number;
  busy: boolean;
  onBack: () => void;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "mapped" | "review" | "ignored">("all");
  const [showDefaults, setShowDefaults] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const mappedTargetsColumns = useMemo(() => {
    const used = new Map<string, string[]>();
    for (const [col, target] of Object.entries(mapping)) {
      if (!target || isCustomFieldTarget(target)) continue;
      const list = used.get(target);
      if (list) list.push(col);
      else used.set(target, [col]);
    }
    return used;
  }, [mapping]);

  const duplicateConflicts = useMemo(() => {
    const conflicts: { field: string; columns: string[] }[] = [];
    for (const [field, cols] of mappedTargetsColumns.entries()) {
      if (cols.length > 1) conflicts.push({ field, columns: cols });
    }
    return conflicts;
  }, [mappedTargetsColumns]);

  const counts = useMemo(() => {
    let mapped = 0;
    let review = 0;
    let ignored = 0;
    for (const h of parseData.parsed.headers) {
      const target = mapping[h] ?? null;
      const sug = suggestions.find((s) => s.sourceColumn === h);
      if (target !== null) mapped++;
      else ignored++;
      if (sug?.needsReview) review++;
    }
    return {
      all: parseData.parsed.headers.length,
      mapped,
      review,
      ignored,
    };
  }, [parseData.parsed.headers, mapping, suggestions]);

  const visibleHeaders = useMemo(() => {
    return parseData.parsed.headers.filter((header) => {
      const sug = suggestions.find((s) => s.sourceColumn === header);
      const currentTarget = mapping[header] ?? null;
      if (filter === "mapped") return currentTarget !== null;
      if (filter === "ignored") return currentTarget === null;
      if (filter === "review") return Boolean(sug?.needsReview);
      return true;
    });
  }, [parseData.parsed.headers, suggestions, mapping, filter]);

  const mappingProgressPct =
    counts.all > 0 ? Math.round((counts.mapped / counts.all) * 100) : 0;

  return (
    <div className="space-y-4 pb-24">
      {/* Top File & Mapping Summary Bar */}
      <section className="rounded-xl border border-[#27272A] bg-[#141418] p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-[#F4F4F5]">
                {parseData.fileName}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-md bg-[#22C55E]/15 px-2 py-0.5 text-[11px] font-medium text-[#22C55E]">
                <IconCheck className="h-3 w-3" />
                Parsed
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#A1A1AA] tabular-nums">
              <span>{parseData.parsed.rows.length.toLocaleString("en-IN")} rows detected</span>
              <span>·</span>
              <span>{parseData.parsed.headers.length} columns</span>
              <span>·</span>
              <span className="text-[#F4F4F5]">
                {counts.mapped} of {counts.all} mapped ({mappingProgressPct}%)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDefaults((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                showDefaults
                  ? "border-[#FF7A1A]/50 bg-[#FF7A1A]/10 text-[#FF7A1A]"
                  : "border-[#27272A] bg-[#1C1C21] text-[#F4F4F5] hover:border-zinc-600"
              }`}
            >
              <IconSliders className="h-3.5 w-3.5" />
              Defaults
            </button>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                showPreview
                  ? "border-[#FF7A1A]/50 bg-[#FF7A1A]/10 text-[#FF7A1A]"
                  : "border-[#27272A] bg-[#1C1C21] text-[#F4F4F5] hover:border-zinc-600"
              }`}
            >
              <IconTable className="h-3.5 w-3.5" />
              {showPreview ? "Hide Preview" : "Preview Data"}
            </button>
            {suggestions.length > 0 && (
              <button
                type="button"
                onClick={onAutoMap}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
              >
                <IconSparkles className="h-3.5 w-3.5 text-[#FF7A1A]" />
                Auto-map
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Import Defaults */}
        {showDefaults && (
          <div className="mt-4 grid gap-3 border-t border-[#27272A] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            {parseData.parsed.sheetNames.length > 1 && (
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA]">Worksheet</label>
                <select
                  value={parseData.parsed.selectedSheet}
                  onChange={(e) => onReparseSheetOrHeader({ sheetName: e.target.value })}
                  className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                >
                  {parseData.parsed.sheetNames.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA]">
                Header Row (detected {parseData.parsed.detectedHeaderRow + 1})
              </label>
              <select
                value={parseData.parsed.headerRow}
                onChange={(e) =>
                  onReparseSheetOrHeader({
                    sheetName: parseData.parsed.selectedSheet,
                    headerRow: Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
              >
                {Array.from(
                  { length: Math.min(10, Math.max(1, parseData.parsed.rawPreviewRows.length)) },
                  (_, i) => (
                    <option key={i} value={i}>Row {i + 1}</option>
                  ),
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA]">Default Phone Country</label>
              <select
                value={defaultCountry}
                onChange={(e) => onDefaultCountryChange(e.target.value as CountryCode)}
                className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
              >
                <option value="IN">India (+91)</option>
                <option value="US">United States (+1)</option>
                <option value="GB">United Kingdom (+44)</option>
                <option value="AE">UAE (+971)</option>
                <option value="SG">Singapore (+65)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA]">Default Pricing Currency</label>
              <select
                value={defaultCurrency}
                onChange={(e) => onDefaultCurrencyChange(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
                <option value="">None (explicit only)</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#A1A1AA] sm:col-span-2 lg:col-span-4">
              <input
                type="checkbox"
                checked={autoCategorize}
                onChange={(e) => onAutoCategorizeChange(e.target.checked)}
                className="accent-[#FF7A1A]"
              />
              Auto-categorize unclassified creators from bio/tags
            </label>
          </div>
        )}

        {/* Collapsible Spreadsheet Preview */}
        {showPreview && (
          <div className="mt-4 overflow-hidden rounded-lg border border-[#27272A] bg-[#0C0C0F]">
            <div className="border-b border-[#27272A] bg-[#1C1C21]/50 px-3 py-2 text-xs font-medium text-[#A1A1AA]">
              Spreadsheet Preview (first {Math.min(5, parseData.parsed.rows.length)} rows)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#27272A] bg-[#141418] text-[11px] font-medium text-[#A1A1AA]">
                  <tr>
                    {parseData.parsed.headers.map((h) => (
                      <th key={h} className="whitespace-nowrap px-3 py-2">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A]/70">
                  {parseData.parsed.rows.slice(0, 5).map((row, i) => (
                    <tr key={i} className="hover:bg-[#1C1C21]/40">
                      {parseData.parsed.headers.map((h) => (
                        <td key={h} className="max-w-[200px] truncate whitespace-nowrap px-3 py-2 text-[#F4F4F5]">
                          {row[h] || <span className="text-zinc-600">—</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {parseData.parsed.truncated && (
        <div className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#F59E0B]">
          File contains {parseData.parsed.totalRowsBeforeLimit.toLocaleString("en-IN")} rows; bounded to the first{" "}
          {maxRows.toLocaleString("en-IN")} rows.
        </div>
      )}

      {duplicateConflicts.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#F59E0B]">
          <IconAlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Each destination field can only be mapped once:{" "}
            {duplicateConflicts
              .map((c) => `${targetLabel(c.field as ColumnMappingTarget)} (${c.columns.join(", ")})`)
              .join("; ")}
          </span>
        </div>
      )}

      {/* Mapping Table Section */}
      <section className="rounded-xl border border-[#27272A] bg-[#141418]">
        {/* Toolbar: Filter Tabs + Templates */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#27272A] px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Column filter">
            {(
              [
                ["all", "All Columns", counts.all],
                ["mapped", "Mapped", counts.mapped],
                ["review", "Needs Review", counts.review],
                ["ignored", "Ignored", counts.ignored],
              ] as const
            ).map(([key, label, count]) => {
              const active = filter === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[#1C1C21] text-[#F4F4F5] ring-1 ring-[#27272A]"
                      : "text-[#A1A1AA] hover:text-[#F4F4F5]"
                  }`}
                >
                  <span>{label}</span>
                  <span className="rounded bg-[#0C0C0F] px-1.5 py-0.5 text-[10px] tabular-nums text-[#A1A1AA]">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {templates.length > 0 && (
              <select
                aria-label="Load mapping template"
                defaultValue=""
                onChange={(e) => e.target.value && onApplyTemplate(e.target.value)}
                className="h-8 rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
              >
                <option value="">Load template…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            )}
            <div className="flex items-center gap-1.5">
              <input
                value={templateName}
                onChange={(e) => onTemplateNameChange(e.target.value)}
                placeholder="Template name…"
                className="h-8 w-36 rounded-lg border border-[#27272A] bg-[#0C0C0F] px-2.5 text-xs text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
              />
              <PendingButton
                type="button"
                pending={savingMapping}
                onClick={onSaveTemplate}
                className="inline-flex h-8 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
              >
                Save Template
              </PendingButton>
            </div>
          </div>
        </div>

        {/* Spreadsheet-style Mapping Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#27272A] bg-[#0C0C0F]/50 text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-2.5">Spreadsheet Column</th>
                <th className="px-4 py-2.5">Sample Data</th>
                <th className="px-4 py-2.5">Suggested Field</th>
                <th className="px-4 py-2.5">Destination Field</th>
                <th className="px-4 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {visibleHeaders.map((header) => {
                const sug = suggestions.find((s) => s.sourceColumn === header);
                const currentTarget = mapping[header] ?? null;
                const isIgnored = currentTarget === null;
                const isDealCol = DEAL_COLUMN_PATTERN.test(header.trim());
                const sampleText = sug?.sampleValues.length ? sug.sampleValues.slice(0, 3).join(" · ") : "—";
                const confidencePct = sug ? Math.round(sug.confidence * 100) : 0;

                return (
                  <tr
                    key={header}
                    className={`transition-colors hover:bg-[#1C1C21]/40 ${
                      sug?.needsReview ? "bg-[#F59E0B]/[0.04]" : ""
                    } ${isIgnored ? "opacity-60" : ""}`}
                  >
                    <td className="px-4 py-3 align-middle">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#F4F4F5]">{header}</span>
                        {isDealCol && (
                          <span className="rounded bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#38BDF8]">
                            Campaign Deal
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="max-w-[240px] px-4 py-3 align-middle">
                      <span className="block truncate text-xs text-[#A1A1AA]" title={sampleText}>
                        {sampleText}
                      </span>
                    </td>

                    <td className="px-4 py-3 align-middle">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[#F4F4F5]">
                          {sug?.targetField ? targetLabel(sug.targetField) : "—"}
                        </span>
                        {sug && sug.confidence > 0 && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                              sug.confidence >= 0.85
                                ? "bg-[#22C55E]/15 text-[#22C55E]"
                                : sug.confidence >= 0.7
                                  ? "bg-[#F59E0B]/15 text-[#F59E0B]"
                                  : "bg-[#1C1C21] text-[#A1A1AA]"
                            }`}
                          >
                            {confidencePct}%
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3 align-middle">
                      <FieldCombobox
                        header={header}
                        value={currentTarget}
                        mappedTargetsColumns={mappedTargetsColumns}
                        isDealColumn={isDealCol}
                        onChange={(next) => onUpdateMapping(header, next)}
                      />
                    </td>

                    <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                      {currentTarget === null ? (
                        <span className="inline-flex items-center rounded-md bg-[#1C1C21] px-2 py-0.5 text-xs text-[#A1A1AA]">
                          Ignored
                        </span>
                      ) : sug?.needsReview ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#F59E0B]/15 px-2 py-0.5 text-xs font-medium text-[#F59E0B]">
                          <IconAlertTriangle className="h-3 w-3" />
                          Needs Review
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#22C55E]/15 px-2 py-0.5 text-xs font-medium text-[#22C55E]">
                          <IconCheck className="h-3 w-3" />
                          Mapped
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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

        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-[#A1A1AA] sm:inline tabular-nums">
            {counts.mapped} mapped · {counts.ignored} ignored
          </span>
          <PendingButton
            pending={busy}
            type="button"
            disabled={counts.mapped === 0 || duplicateConflicts.length > 0}
            onClick={onContinue}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-[#FF7A1A] px-4 text-sm font-semibold text-[#0C0C0F] transition hover:brightness-110 disabled:opacity-50"
          >
            Continue to Review
          </PendingButton>
        </div>
      </div>
    </div>
  );
}
