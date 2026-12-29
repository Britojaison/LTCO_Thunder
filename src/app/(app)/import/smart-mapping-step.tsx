"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { CountryCode } from "libphonenumber-js";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PendingButton } from "@/components/ui/pending-button";
import { THUNDER_FIELDS, type ThunderFieldDef } from "@/lib/import/fields";
import {
  CAMPAIGN_FINANCIAL_TARGETS,
  getCustomFieldName,
  isCampaignFinancialTarget,
  isCustomFieldTarget,
  makeCustomFieldTarget,
  type ColumnMappingTarget,
  type MappingConflict,
} from "@/lib/import/mapper";
import { validateMappedDatasetCells } from "@/lib/import/cell-validator";
import { detectDuplicateColumns, type DuplicateColumnPair } from "@/lib/import/duplicate-columns";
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
  isOpen,
  onToggleOpen,
  onClose,
  onFocusColumn,
  onChange,
}: {
  header: string;
  value: ColumnMappingTarget;
  mappedTargetsColumns: Map<string, string[]>;
  isDealColumn: boolean;
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onFocusColumn: () => void;
  onChange: (next: ColumnMappingTarget) => void;
}) {
  const [query, setQuery] = useState("");
  const [menuPos, setMenuPos] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const computeMenuPosition = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < 320 && spaceAbove > spaceBelow;
    return {
      left: rect.left,
      width: rect.width,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
    };
  };

  useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      const next = computeMenuPosition();
      if (next) setMenuPos(next);
    };

    const onDocClick = (e: MouseEvent) => {
      const targetNode = e.target as Node;
      if (
        triggerRef.current?.contains(targetNode) ||
        menuRef.current?.contains(targetNode)
      ) {
        return;
      }
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    window.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, onClose]);

  const isCustom = isCustomFieldTarget(value);
  const isDealFinancial = isCampaignFinancialTarget(value);
  const currentLabel = isCustom
    ? `Custom: ${getCustomFieldName(header, value)}`
    : isDealFinancial
      ? (CAMPAIGN_FINANCIAL_TARGETS.find((t) => t.key === value)?.label ?? value)
      : value
        ? (THUNDER_FIELDS.find((f) => f.key === value)?.label ?? value)
        : "Skip this column";

  const q = query.trim().toLowerCase();

  return (
    <div className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Import as for ${header}`}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        onClick={() => {
          onFocusColumn();
          setQuery("");
          if (!isOpen) {
            setMenuPos(computeMenuPosition());
          }
          onToggleOpen();
        }}
        className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-xs font-medium transition-colors duration-150 focus:border-[#FF7A1A] focus:outline-none ${
          value
            ? "border-[#E4E4E7] bg-[#F8F9FB] text-[#18181B] hover:border-zinc-600"
            : isDealColumn
              ? "border-amber-500/35 bg-[#F8F9FB] text-[#B45309] hover:border-amber-400/50"
              : "border-[#E4E4E7] bg-[#FFFFFF] text-[#71717A] hover:border-[#E4E4E7] hover:text-[#18181B]"
        }`}
      >
        <span className="truncate">{currentLabel}</span>
        <svg
          className={`h-3.5 w-3.5 shrink-0 text-[#71717A] transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {isOpen &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={`Destination options for ${header}`}
            style={{
              position: "fixed",
              left: menuPos.left,
              width: menuPos.width,
              ...(menuPos.top !== undefined ? { top: menuPos.top } : {}),
              ...(menuPos.bottom !== undefined ? { bottom: menuPos.bottom } : {}),
              zIndex: 9999,
              opacity: 1,
              backgroundColor: "#FFFFFF",
              border: "1px solid #E4E4E7",
              borderRadius: "10px",
              maxHeight: "320px",
              boxShadow: "0 12px 32px rgba(24, 24, 27, 0.12)",
            }}
            className="flex flex-col overflow-hidden"
          >
            <div className="shrink-0 border-b border-[#E4E4E7] bg-[#F8F9FB] p-2">
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search destination fields…"
                className="h-8 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs text-[#18181B] placeholder:text-[#71717A] focus:border-[#FF7A1A] focus:outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto bg-[#F8F9FB] p-1.5 text-xs [color-scheme:light]">
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  onClose();
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                  value === null ? "bg-[#FF7A1A]/15 text-[#FF7A1A]" : "text-[#71717A] hover:bg-[#F8F9FB] hover:text-[#18181B]"
                }`}
              >
                <div>
                  <div className="font-medium">Skip this column</div>
                  <div className="text-[11px] text-[#71717A]">Do not import values from this column</div>
                </div>
                {value === null && <span>✓</span>}
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(makeCustomFieldTarget(header));
                  onClose();
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                  isCustom ? "bg-[#FF7A1A]/15 text-[#FF7A1A]" : "text-[#18181B] hover:bg-[#F8F9FB]"
                }`}
              >
                <div>
                  <div className="font-medium">Save as Custom Field</div>
                  <div className="text-[11px] text-[#71717A]">
                    Store separately as &ldquo;{header}&rdquo;
                  </div>
                </div>
                {isCustom && <span>✓</span>}
              </button>

              {(() => {
                const finItems = CAMPAIGN_FINANCIAL_TARGETS.filter(
                  (f) =>
                    !q ||
                    f.label.toLowerCase().includes(q) ||
                    f.description.toLowerCase().includes(q),
                );
                if (finItems.length === 0) return null;
                return (
                  <div className="mt-2 border-t border-[#E4E4E7] pt-2">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                      Campaign Deal Financials
                    </div>
                    {finItems.map((f) => {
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
                            onClose();
                          }}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                            selected
                              ? "bg-[#FF7A1A]/15 text-[#FF7A1A]"
                              : isTakenElsewhere
                                ? "cursor-not-allowed text-zinc-600"
                                : "text-[#18181B] hover:bg-[#F8F9FB]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{f.label}</div>
                            <div className="truncate text-[10px] text-[#71717A]">{f.description}</div>
                          </div>
                          {selected && <span className="shrink-0">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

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
                  <div key={groupName} className="mt-2 border-t border-[#E4E4E7] pt-2">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                      {groupName}
                    </div>
                    {groupName === "Creator Pricing" && (
                      <p className="px-2.5 pb-1 text-[11px] text-[#B45309]">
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
                            onClose();
                          }}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                            selected
                              ? "bg-[#FF7A1A]/15 text-[#FF7A1A]"
                              : isTakenElsewhere
                                ? "cursor-not-allowed text-zinc-600"
                                : "text-[#18181B] hover:bg-[#F8F9FB]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{f.label}</div>
                            <div className="truncate text-[11px] text-[#71717A]">{f.description}</div>
                          </div>
                          {isTakenElsewhere && (
                            <span className="shrink-0 text-[10px] text-[#71717A]">Used</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>,
          document.body,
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
  duplicateMappingConflicts: MappingConflict[];
  mappedTargetsColumns: Map<string, string[]>;
  onFileParse: (file: File, opts?: { sheetName?: string; headerRow?: number }) => Promise<void>;
  onGoogleSheetParse: (headerRow?: number) => Promise<void>;
  onApplyTemplate: (templateId: string) => void;
  onSaveTemplate: () => void;
  onAutoMap: () => void;
  onUpdateColumnMapping: (sourceColumn: string, target: ColumnMappingTarget) => void;
  onBack: () => void;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [focusedColumn, setFocusedColumn] = useState<string | null>(null);
  const [highlightedColumn, setHighlightedColumn] = useState<string | null>(null);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [showSavePopover, setShowSavePopover] = useState(false);
  const [showFullSheetModal, setShowFullSheetModal] = useState(false);
  const [templateFeedback, setTemplateFeedback] = useState<string | null>(null);
  const [dockDismissed, setDockDismissed] = useState(false);
  const [sawUnresolved, setSawUnresolved] = useState(false);
  const [openDropdownHeader, setOpenDropdownHeader] = useState<string | null>(null);
  const [flaggedForAi, setFlaggedForAi] = useState<Set<string>>(() => new Set());
  const [ignoredByUser, setIgnoredByUser] = useState<Set<string>>(() => new Set());
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiRetryable, setAiRetryable] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<Array<{
    sourceColumn: string;
    destinationField: ThunderFieldKey | "__custom__" | null;
    confidence: number;
    reason: string;
    sensitiveFinancialWarning?: boolean;
  }> | null>(null);
  const [aiSelected, setAiSelected] = useState<Set<string>>(() => new Set());
  const [rememberMappings, setRememberMappings] = useState(true);
  const [expandedValidationCol, setExpandedValidationCol] = useState<string | null>(null);
  const [activeDuplicatePair, setActiveDuplicatePair] = useState<DuplicateColumnPair | null>(null);
  const [manualDuplicateChoice, setManualDuplicateChoice] = useState(false);
  const [resolvedDuplicateIds, setResolvedDuplicateIds] = useState<Set<string>>(() => new Set());
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const duplicateColumns = useMemo(
    () => detectDuplicateColumns(parseData.parsed.headers, parseData.parsed.rows),
    [parseData.parsed.headers, parseData.parsed.rows],
  );
  const duplicateByColumn = useMemo(
    () => new Map(duplicateColumns.map((d) => [d.duplicateColumn, d])),
    [duplicateColumns],
  );

  const handleKeepDuplicateColumn = (pair: DuplicateColumnPair, keepColumn: string) => {
    const dropColumn = keepColumn === pair.primaryColumn ? pair.duplicateColumn : pair.primaryColumn;
    const primarySug = suggestions.find((s) => s.sourceColumn === pair.primaryColumn);
    const dupSug = suggestions.find((s) => s.sourceColumn === pair.duplicateColumn);
    const destination =
      mapping[keepColumn] ??
      mapping[dropColumn] ??
      primarySug?.targetField ??
      dupSug?.targetField ??
      null;

    if (destination) {
      onUpdateColumnMapping(keepColumn, destination);
    }
    onUpdateColumnMapping(dropColumn, null);

    setIgnoredByUser((prev) => {
      const next = new Set(prev);
      next.delete(keepColumn);
      next.add(dropColumn);
      return next;
    });
    setResolvedDuplicateIds((prev) => new Set(prev).add(pair.id));
    setManualDuplicateChoice(false);
    setActiveDuplicatePair(null);
  };

  const cellValidation = useMemo(
    () =>
      validateMappedDatasetCells(parseData.parsed.rows, mapping, {
        defaultCountry,
        defaultCurrency: defaultCurrency || null,
      }),
    [parseData.parsed.rows, mapping, defaultCountry, defaultCurrency],
  );

  const inferredContext = useMemo(() => {
    const joined = parseData.parsed.headers.map((h) => h.toLowerCase()).join(" ");
    if (/(campaign|cost to client|client price|payout|deal|invoice|payment status|profit)/.test(joined)) {
      return "campaign" as const;
    }
    if (/(rate card|reel rate|story rate|carousel rate|barter|gst)/.test(joined)) {
      return "rate_card" as const;
    }
    return "general" as const;
  }, [parseData.parsed.headers]);

  const handleMappingChange = (sourceColumn: string, target: ColumnMappingTarget) => {
    setIgnoredByUser((prev) => {
      const next = new Set(prev);
      if (target === null) next.add(sourceColumn);
      else next.delete(sourceColumn);
      return next;
    });
    if (target === null) {
      setFlaggedForAi((prev) => {
        if (!prev.has(sourceColumn)) return prev;
        const next = new Set(prev);
        next.delete(sourceColumn);
        return next;
      });
    } else if (rememberMappings && !isCustomFieldTarget(target)) {
      const sug = suggestions.find((x) => x.sourceColumn === sourceColumn);
      const icon = inferDataTypeIcon(sourceColumn, (sug?.sampleValues ?? []).join(" "));
      void fetch("/api/imports/mapping-knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          remember: true,
          entries: [
            {
              sourceColumn,
              destinationField: target,
              importContext: inferredContext,
              dataType: icon.label.toLowerCase(),
              mappingSource: "manual",
            },
          ],
        }),
      }).catch(() => undefined);
    }
    onUpdateColumnMapping(sourceColumn, target);
  };

  const stats = useMemo(() => {
    let autoMatched = 0;
    let manualMatched = 0;
    let needsReview = 0;
    let ignored = 0;

    for (const header of parseData.parsed.headers) {
      const target = mapping[header] ?? null;
      const sug = suggestions.find((s) => s.sourceColumn === header);
      if (target === null) {
        const isSkipped = ignoredByUser.has(header) || Boolean(sug?.isSkipped);
        if (!isSkipped && sug?.needsReview) needsReview += 1;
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
  }, [parseData.parsed.headers, mapping, suggestions, ignoredByUser]);

  const visibleHeaders = useMemo(() => {
    return parseData.parsed.headers.filter((header) => {
      const sug = suggestions.find((s) => s.sourceColumn === header);
      const target = mapping[header] ?? null;
      const isSkipped = ignoredByUser.has(header) || Boolean(sug?.isSkipped);
      const isNeedsReview = target === null && !isSkipped && Boolean(sug?.needsReview);
      if (mappingFilter === "mapped") return target !== null;
      if (mappingFilter === "review") return isNeedsReview;
      if (mappingFilter === "ignored") return target === null && !isNeedsReview;
      return true;
    });
  }, [parseData.parsed.headers, mapping, suggestions, mappingFilter, ignoredByUser]);

  const unresolvedHeaders = useMemo(() => {
    return parseData.parsed.headers.filter((header) => {
      const target = mapping[header] ?? null;
      const sug = suggestions.find((s) => s.sourceColumn === header);
      const isSkipped = ignoredByUser.has(header) || Boolean(sug?.isSkipped);
      return target === null && !isSkipped && Boolean(sug?.needsReview);
    });
  }, [parseData.parsed.headers, mapping, suggestions, ignoredByUser]);

  useEffect(() => {
    if (stats.needsReview > 0) {
      const t = setTimeout(() => {
        setSawUnresolved(true);
        setDockDismissed(false);
      }, 0);
      return () => clearTimeout(t);
    }
    if (sawUnresolved && !dockDismissed) {
      const t = setTimeout(() => {
        setDockDismissed(true);
      }, prefersReducedMotion ? 500 : 1600);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [stats.needsReview, sawUnresolved, dockDismissed, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  function jumpToNextUnresolved() {
    if (unresolvedHeaders.length === 0) return;
    const currentIdx = focusedColumn ? unresolvedHeaders.indexOf(focusedColumn) : -1;
    const nextHeader = unresolvedHeaders[(currentIdx + 1) % unresolvedHeaders.length];
    if (mappingFilter !== "all" && mappingFilter !== "review") {
      setMappingFilter("all");
    }
    setFocusedColumn(nextHeader);
    setHighlightedColumn(nextHeader);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightedColumn(null), 1800);

    requestAnimationFrame(() => {
      const el = rowRefs.current.get(nextHeader);
      el?.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "center",
      });
    });
  }

  const aiTargetHeaders = useMemo(() => {
    return parseData.parsed.headers.filter((header) => {
      if (flaggedForAi.has(header)) return true;
      const target = mapping[header] ?? null;
      if (target !== null) return false;
      const sug = suggestions.find((s) => s.sourceColumn === header);
      return !ignoredByUser.has(header) && !sug?.isSkipped;
    });
  }, [parseData.parsed.headers, mapping, flaggedForAi, suggestions, ignoredByUser]);

  async function handleAiAssist() {
    if (aiBusy || aiTargetHeaders.length === 0) return;
    setAiBusy(true);
    setAiError(null);
    setAiRetryable(false);
    try {
      const columns = aiTargetHeaders.slice(0, 30).map((header) => {
        const sug = suggestions.find((s) => s.sourceColumn === header);
        const sampleValues = (sug?.sampleValues ?? []).slice(0, 3);
        const icon = inferDataTypeIcon(header, sampleValues.join(" · "));
        return {
          sourceColumn: header,
          dataType: icon.label.toLowerCase(),
          sampleValues,
          currentMapping: mapping[header] ?? null,
          flaggedByUser: flaggedForAi.has(header),
        };
      });

      const res = await fetch("/api/imports/ai-assist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          importContext: inferredContext,
          neighborHeaders: parseData.parsed.headers.slice(0, 40),
          existingMappings: mapping,
          columns,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.available) {
        setAiRetryable(Boolean(data.retryable));
        setAiError(data.message || "AI assistance is currently unavailable. You can continue mapping manually.");
        return;
      }

      const validSuggestions = (data.suggestions ?? []) as NonNullable<typeof aiSuggestions>;
      if (validSuggestions.length === 0) {
        setAiRetryable(false);
        setAiError("No additional column suggestions found. You can map or skip remaining columns manually.");
        return;
      }

      setAiSuggestions(validSuggestions);
      setAiSelected(new Set(validSuggestions.filter((s) => s.destinationField !== null).map((s) => s.sourceColumn)));
    } catch {
      setAiRetryable(true);
      setAiError("AI assistance is currently unavailable. You can continue mapping manually.");
    } finally {
      setAiBusy(false);
    }
  }

  async function applyAiSuggestions() {
    if (!aiSuggestions) return;
    const approved = aiSuggestions.filter((s) => aiSelected.has(s.sourceColumn));
    const entriesToLearn: Array<{
      sourceColumn: string;
      destinationField: string;
      importContext: "general" | "campaign" | "rate_card";
      dataType: string;
      mappingSource: "ai_confirmed";
    }> = [];

    for (const s of approved) {
      const resolvedTarget: ColumnMappingTarget =
        s.destinationField === "__custom__"
          ? makeCustomFieldTarget(s.sourceColumn)
          : s.destinationField;
      onUpdateColumnMapping(s.sourceColumn, resolvedTarget);
      if (resolvedTarget && !isCustomFieldTarget(resolvedTarget) && s.destinationField && s.destinationField !== "__custom__") {
        const sug = suggestions.find((x) => x.sourceColumn === s.sourceColumn);
        const icon = inferDataTypeIcon(s.sourceColumn, (sug?.sampleValues ?? []).join(" "));
        entriesToLearn.push({
          sourceColumn: s.sourceColumn,
          destinationField: s.destinationField,
          importContext: inferredContext,
          dataType: icon.label.toLowerCase(),
          mappingSource: "ai_confirmed",
        });
      }
    }

    if (rememberMappings && entriesToLearn.length > 0) {
      await fetch("/api/imports/mapping-knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ remember: true, entries: entriesToLearn }),
      }).catch(() => null);
    }

    setFlaggedForAi(new Set());
    setAiSuggestions(null);
    setAiSelected(new Set());
  }

  function handleContinueWithLearning() {
    if (rememberMappings) {
      const manualEntries = parseData.parsed.headers
        .map((header) => {
          const target = mapping[header] ?? null;
          const sug = suggestions.find((s) => s.sourceColumn === header);
          if (!target || isCustomFieldTarget(target)) return null;
          // Learn when user confirmed/changed a previously unmapped, fuzzy, or review column
          if (sug?.matchKind === "exact" && sug.targetField === target) return null;
          const icon = inferDataTypeIcon(header, (sug?.sampleValues ?? []).join(" "));
          return {
            sourceColumn: header,
            destinationField: target,
            importContext: inferredContext,
            dataType: icon.label.toLowerCase(),
            mappingSource: "manual" as const,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (manualEntries.length > 0) {
        void fetch("/api/imports/mapping-knowledge", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ remember: true, entries: manualEntries }),
        }).catch(() => null);
      }
    }
    onContinue();
  }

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
          <div className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FFFFFF]">
            {/* Smart Mapping Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5 pb-4">
              <div>
                <h2 className="text-[19px] font-semibold tracking-tight text-[#18181B]">
                  Match your spreadsheet columns
                </h2>
                <p className="mt-1 text-[13px] text-[#71717A]">
                  Thunder automatically matched{" "}
                  <span className="font-semibold tabular-nums text-[#18181B]">{stats.autoMatched}</span> of your{" "}
                  <span className="font-semibold tabular-nums text-[#18181B]">{stats.total}</span> columns.{" "}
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
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:border-zinc-600"
                  >
                    Auto-map
                  </button>
                )}

                <button
                  type="button"
                  disabled={aiBusy || aiTargetHeaders.length === 0}
                  onClick={() => void handleAiAssist()}
                  title={
                    aiTargetHeaders.length === 0
                      ? "All columns are mapped."
                      : `Analyze ${aiTargetHeaders.length} unresolved or flagged column(s) with AI`
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#FF7A1A]/40 bg-[#FF7A1A]/12 px-3 text-xs font-medium text-[#FF7A1A] transition-colors duration-150 hover:bg-[#FF7A1A]/20 disabled:cursor-not-allowed disabled:border-[#E4E4E7] disabled:bg-[#F8F9FB] disabled:text-[#71717A]"
                >
                  {aiBusy ? (
                    <>
                      <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                      </svg>
                      <span>Analyzing columns...</span>
                    </>
                  ) : (
                    <>
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
                      </svg>
                      <span>
                        AI Assist{aiTargetHeaders.length > 0 ? ` (${aiTargetHeaders.length})` : ""}
                      </span>
                    </>
                  )}
                </button>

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
                    className="h-8 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 text-xs font-medium text-[#18181B] focus:border-[#FF7A1A] focus:outline-none"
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
                  className="inline-flex h-8 items-center rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:border-zinc-600"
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
                  className="inline-flex h-8 items-center rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 text-xs font-medium text-[#71717A] transition-colors duration-150 hover:border-zinc-600 hover:text-[#18181B]"
                >
                  More Options
                </button>

                {showSavePopover && (
                  <div className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] p-3 shadow-2xl">
                    <label className="block text-xs font-medium text-[#18181B]">Template name</label>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        placeholder="e.g. Agency Master Sheet"
                        className="h-8 flex-1 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs text-[#18181B] placeholder:text-[#71717A] focus:border-[#FF7A1A] focus:outline-none"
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
                        className="h-8 rounded-lg bg-[#FF7A1A] px-3 text-xs font-semibold text-white hover:bg-[#fb8c3c]"
                      >
                        Save
                      </PendingButton>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {templateFeedback && (
              <p className="px-6 pb-2 text-xs text-[#15803D]" role="status">
                {templateFeedback}
              </p>
            )}
            {aiError && (
              <div role="status" className="mx-6 mb-3 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-[#B45309]">
                <span>{aiError}</span>
                <div className="flex shrink-0 items-center gap-2">
                  {aiRetryable && (
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => void handleAiAssist()}
                      className="rounded-md border border-[#FF7A1A]/40 bg-[#FFF3E8] px-2.5 py-1 text-[11px] font-semibold text-[#F06B0C] transition-colors hover:bg-[#FF7A1A]/20 disabled:opacity-50"
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAiError(null);
                      setAiRetryable(false);
                    }}
                    className="text-[#71717A] hover:text-[#18181B]"
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

            {/* Collapsible Advanced Settings (Import Defaults) */}
            {showMoreOptions && (
              <div className="mx-6 mb-4 space-y-3 rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#18181B]">Import Defaults &amp; Parsing Options</span>
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions(false)}
                    className="text-xs text-[#71717A] hover:text-[#18181B]"
                  >
                    Close
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {parseData.parsed.sheetNames.length > 1 && (
                    <label className="block text-xs">
                      <span className="text-[#71717A]">Excel Worksheet</span>
                      <select
                        value={parseData.parsed.selectedSheet}
                        onChange={(e) => selectedFile && onFileParse(selectedFile, { sheetName: e.target.value })}
                        className="mt-1 h-9 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs text-[#18181B]"
                      >
                        {parseData.parsed.sheetNames.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="block text-xs">
                    <span className="text-[#71717A]">Header Row (Auto: {parseData.parsed.detectedHeaderRow + 1})</span>
                    <select
                      value={parseData.parsed.headerRow}
                      onChange={(e) => {
                        const nextRow = Number(e.target.value);
                        if (parseData.sourceType === "google_sheets") void onGoogleSheetParse(nextRow);
                        else if (selectedFile) void onFileParse(selectedFile, { sheetName: parseData.parsed.selectedSheet, headerRow: nextRow });
                      }}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs text-[#18181B]"
                    >
                      {Array.from({ length: Math.min(10, Math.max(1, parseData.parsed.rawPreviewRows.length)) }, (_, i) => (
                        <option key={i} value={i}>Row {i + 1}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs">
                    <span className="text-[#71717A]">Default Phone Country</span>
                    <select
                      value={defaultCountry}
                      onChange={(e) => setDefaultCountry(e.target.value as CountryCode)}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs text-[#18181B]"
                    >
                      <option value="IN">India (+91)</option>
                      <option value="US">United States (+1)</option>
                      <option value="GB">United Kingdom (+44)</option>
                      <option value="AE">UAE (+971)</option>
                      <option value="SG">Singapore (+65)</option>
                    </select>
                  </label>
                  <label className="block text-xs">
                    <span className="text-[#71717A]">Default Pricing Currency</span>
                    <select
                      value={defaultCurrency}
                      onChange={(e) => setDefaultCurrency(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs text-[#18181B]"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="">None (explicit only)</option>
                    </select>
                  </label>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#71717A]">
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

            {parseData.parsed.truncated && (
              <p className="mx-6 mb-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-[#B45309]">
                File contains {parseData.parsed.totalRowsBeforeLimit.toLocaleString("en-IN")} rows; bounded to the first{" "}
                {maxRows.toLocaleString("en-IN")} rows.
              </p>
            )}

            {duplicateMappingConflicts.length > 0 && (
              <div role="alert" className="mx-6 mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-[#DC2626]">
                Each destination field name can only be mapped once. Resolve:{" "}
                {duplicateMappingConflicts
                  .map((c) => `${c.label} (${c.columns.join(", ")})`)
                  .join("; ")}
              </div>
            )}

            {duplicateColumns.length > 0 && (
              <div role="alert" className="mx-6 mb-3 space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-[#92400E]">
                <div className="font-semibold text-[#78350F]">Duplicate Column Detected</div>
                {duplicateColumns.map((pair) => {
                  const isResolved = resolvedDuplicateIds.has(pair.id);
                  return (
                    <div key={pair.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>{pair.duplicateColumn}</strong> duplicates{" "}
                        <strong>{pair.primaryColumn}</strong> — {pair.reason}
                        {isResolved && (
                          <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-[#15803D]">
                            Resolved
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setManualDuplicateChoice(false);
                          setActiveDuplicatePair(pair);
                        }}
                        className="rounded-md border border-amber-600/30 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-[#92400E] transition-colors hover:bg-white"
                      >
                        Compare & Choose
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E4E4E7] px-6 pb-3">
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
                        : "border-transparent text-[#71717A] hover:bg-[#F8F9FB] hover:text-[#18181B]"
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
                <thead className="border-b border-[#E4E4E7] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  <tr>
                    <th className="py-3 pl-6 pr-2 align-middle">Your Spreadsheet</th>
                    <th className="px-2 py-3 align-middle">Sample Data</th>
                    <th className="px-2 py-3 align-middle">Import As</th>
                    <th className="py-3 pl-2 pr-6 text-right align-middle">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {visibleHeaders.map((header) => {
                    const sug = suggestions.find((s) => s.sourceColumn === header);
                    const target = mapping[header] ?? null;
                    const isDealColumn = DEAL_COLUMN_PATTERN.test(header.trim());
                    const sampleText = sug?.sampleValues.length ? sug.sampleValues.join(" · ") : "–";
                    const icon = inferDataTypeIcon(header, sampleText);
                    const isSkipped = ignoredByUser.has(header) || Boolean(sug?.isSkipped);
                    const isNeedsReview = target === null && !isSkipped && Boolean(sug?.needsReview);
                    const isAutoMatched = target !== null && sug?.targetField === target && !sug.needsReview;
                    const isSuggested = target !== null && sug?.targetField === target && Boolean(sug.needsReview);
                    const isFocused = focusedColumn === header;

                    let statusLabel = "Ignored";
                    let statusCls = "text-[#71717A]";
                    let showCheckIcon = false;
                    if (isNeedsReview) {
                      statusLabel = "Needs Review";
                      statusCls = "text-[#B45309]";
                    } else if (isAutoMatched) {
                      statusLabel = "Matched";
                      statusCls = "text-[#15803D]";
                      showCheckIcon = true;
                    } else if (isSuggested) {
                      statusLabel = "Suggested";
                      statusCls = "text-sky-700";
                    } else if (target !== null) {
                      statusLabel = "Matched";
                      statusCls = "text-[#15803D]";
                      showCheckIcon = true;
                    }

                    const statusTooltip = sug?.confidence
                      ? `Auto-match confidence: ${Math.round(sug.confidence * 100)}%`
                      : undefined;

                    const isRowHighlighted = highlightedColumn === header;
                    const isIgnoredRow = target === null && !isNeedsReview;

                    return (
                      <tr
                        key={header}
                        ref={(el) => {
                          if (el) rowRefs.current.set(header, el);
                          else rowRefs.current.delete(header);
                        }}
                        onMouseEnter={() => setFocusedColumn(header)}
                        className={`h-[62px] transition-colors duration-200 ${
                          isRowHighlighted
                            ? "bg-[#FF7A1A]/12 ring-1 ring-inset ring-[#FF7A1A]/50"
                            : isNeedsReview
                              ? "bg-amber-500/[0.04] hover:bg-amber-500/[0.07]"
                              : isFocused
                                ? "bg-[#F8F9FB]"
                                : "hover:bg-[#F8F9FB]"
                        }`}
                      >
                        <td className="py-3 pl-6 pr-2 align-middle">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              title={icon.label}
                              aria-hidden="true"
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] ${
                                isIgnoredRow ? "text-zinc-600" : "text-[#71717A]"
                              }`}
                            >
                              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d={icon.path} />
                              </svg>
                            </span>
                            <div className="min-w-0">
                              <div
                                className={`truncate text-[13px] font-medium ${
                                  isIgnoredRow ? "text-[#71717A]" : "text-[#18181B]"
                                }`}
                                title={header}
                              >
                                {header}
                              </div>
                              {(() => {
                                const dupPair = duplicateByColumn.get(header);
                                if (dupPair) {
                                  return (
                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#B45309]">
                                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold">
                                        Duplicate Column
                                      </span>
                                      <span className="truncate">Duplicates {dupPair.primaryColumn}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setManualDuplicateChoice(false);
                                          setActiveDuplicatePair(dupPair);
                                        }}
                                        className="font-medium underline hover:text-[#78350F]"
                                      >
                                        Compare
                                      </button>
                                    </div>
                                  );
                                }
                                if (isNeedsReview) {
                                  return (
                                    <p className="mt-0.5 truncate text-[11px] text-[#B45309]" title={isDealColumn ? "Campaign deal column — keep skipped or save as custom field." : "We couldn't confidently identify this column. Choose where to import it or skip it."}>
                                      {isDealColumn
                                        ? "Campaign deal column"
                                        : "Choose a field or skip"}
                                    </p>
                                  );
                                }
                                return null;
                              })()}
                            </div>
                          </div>
                        </td>

                        <td className="px-2 py-3 align-middle">
                          <p
                            className={`truncate text-[13px] ${
                              isIgnoredRow ? "text-zinc-600" : "text-[#71717A]"
                            }`}
                            title={sampleText}
                          >
                            {sampleText}
                          </p>
                        </td>

                        <td className="px-2 py-3 align-middle">
                          <SearchableDestinationSelect
                            header={header}
                            value={target}
                            mappedTargetsColumns={mappedTargetsColumns}
                            isDealColumn={isDealColumn}
                            isOpen={openDropdownHeader === header}
                            onToggleOpen={() =>
                              setOpenDropdownHeader((cur) => (cur === header ? null : header))
                            }
                            onClose={() => setOpenDropdownHeader(null)}
                            onFocusColumn={() => setFocusedColumn(header)}
                            onChange={(next) => handleMappingChange(header, next)}
                          />
                        </td>

                        <td className="py-3 pl-2 pr-6 text-right align-middle whitespace-nowrap">
                          <div className="inline-flex flex-col items-end gap-1">
                            <div className="inline-flex items-center justify-end gap-2">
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
                              {target !== null && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFlaggedForAi((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(header)) next.delete(header);
                                      else next.add(header);
                                      return next;
                                    })
                                  }
                                  title={flaggedForAi.has(header) ? "Remove AI review flag" : "Flag mapping for AI review"}
                                  aria-label={`Flag ${header} for AI review`}
                                  className={`inline-flex h-6 w-6 items-center justify-center rounded border transition-colors ${
                                    flaggedForAi.has(header)
                                      ? "border-[#FF7A1A]/50 bg-[#FF7A1A]/15 text-[#FF7A1A]"
                                      : "border-transparent text-zinc-600 hover:border-[#E4E4E7] hover:text-[#71717A]"
                                  }`}
                                >
                                  <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                                    <line x1="4" y1="22" x2="4" y2="15" />
                                  </svg>
                                </button>
                              )}
                            </div>
                            {(() => {
                              const colVal = cellValidation.issuesByColumn[header];
                              if (!colVal || (colVal.errorCount === 0 && colVal.warningCount === 0)) return null;
                              const hasErr = colVal.errorCount > 0;
                              const isExp = expandedValidationCol === header;
                              return (
                                <button
                                  type="button"
                                  onClick={() => setExpandedValidationCol(isExp ? null : header)}
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                    hasErr
                                      ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                      : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                  }`}
                                >
                                  <span>
                                    {hasErr
                                      ? `${colVal.errorCount} invalid value${colVal.errorCount === 1 ? "" : "s"}`
                                      : `${colVal.warningCount} warning${colVal.warningCount === 1 ? "" : "s"}`}
                                  </span>
                                </button>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {expandedValidationCol && cellValidation.issuesByColumn[expandedValidationCol] && (
                    <tr className="bg-[#F8F9FB]">
                      <td colSpan={4} className="px-6 py-3">
                        <div className="rounded-xl border border-[#E4E4E7] bg-white p-3 text-xs">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#18181B]">
                              Data validation issues in “{expandedValidationCol}”
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedValidationCol(null)}
                              className="text-[#71717A] hover:text-[#18181B]"
                            >
                              Close
                            </button>
                          </div>
                          <ul className="max-h-44 space-y-1.5 overflow-y-auto">
                            {cellValidation.issuesByColumn[expandedValidationCol].issues.slice(0, 50).map((issue, idx) => (
                              <li
                                key={`${issue.rowNumber}-${idx}`}
                                className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
                                  issue.severity === "error" ? "text-rose-700" : "text-amber-800"
                                }`}
                              >
                                <span className="font-semibold tabular-nums">Row #{issue.rowNumber}</span>
                                <span className="text-[#71717A]">→ {issue.destinationLabel}</span>
                                <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px]">
                                  {issue.value || "(empty)"}
                                </code>
                                <span>— {issue.reason}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </td>
                    </tr>
                  )}
                  {visibleHeaders.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-xs text-[#71717A]">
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
          <details open className="group rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    isExcel
                      ? "border-emerald-500/25 bg-emerald-500/10 text-[#15803D]"
                      : "border-sky-500/25 bg-sky-500/10 text-sky-700"
                  }`}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[#18181B]" title={parseData.fileName}>
                    {parseData.fileName}
                  </div>
                  <div className="text-[11px] tabular-nums text-[#71717A]">
                    {parseData.parsed.rows.length.toLocaleString("en-IN")} rows · {parseData.parsed.headers.length} cols
                    {fileSizeLabel ? ` · ${fileSizeLabel}` : ""}
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-[#15803D]">
                Parsed
              </span>
            </summary>

            <div className="mt-3 space-y-3 border-t border-[#E4E4E7] pt-3">
              <div className="overflow-x-auto rounded-lg border border-[#E4E4E7] bg-[#F8F9FB]">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-[#E4E4E7] bg-[#F8F9FB] text-[#71717A]">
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
                  <tbody className="divide-y divide-[#E4E4E7] text-[#71717A]">
                    {parseData.parsed.rows.slice(0, 4).map((row, idx) => (
                      <tr key={idx}>
                        {parseData.parsed.headers.slice(0, 5).map((h) => (
                          <td
                            key={h}
                            className={`max-w-[110px] truncate whitespace-nowrap px-2.5 py-1.5 ${
                              focusedColumn === h ? "bg-[#FF7A1A]/10 text-[#18181B] font-medium" : ""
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
                  className="text-[#71717A] hover:text-[#18181B]"
                >
                  Replace file
                </button>
              </div>
            </div>
          </details>

          {/* 10. Import Summary Panel */}
          <details open className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold text-[#18181B]">
              Import Summary
            </summary>
            <div className="mt-3 space-y-3 border-t border-[#E4E4E7] pt-3 text-xs">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[#71717A]">Review completion</span>
                  <span className="font-semibold tabular-nums text-[#18181B]">{stats.completionPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
                  <div
                    className="h-full bg-[#FF7A1A] transition-all duration-200"
                    style={{ width: `${stats.completionPct}%` }}
                  />
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-[#71717A]">Total columns</dt>
                <dd className="text-right font-medium tabular-nums text-[#18181B]">{stats.total}</dd>
                <dt className="text-[#71717A]">Automatically matched</dt>
                <dd className="text-right font-medium tabular-nums text-[#15803D]">{stats.autoMatched}</dd>
                <dt className="text-[#71717A]">Manually matched</dt>
                <dd className="text-right font-medium tabular-nums text-[#18181B]">{stats.manualMatched}</dd>
                <dt className="text-[#71717A]">Needs review</dt>
                <dd className={`text-right font-medium tabular-nums ${stats.needsReview > 0 ? "text-[#B45309]" : "text-[#71717A]"}`}>
                  {stats.needsReview}
                </dd>
                <dt className="text-[#71717A]">Ignored</dt>
                <dd className="text-right font-medium tabular-nums text-[#71717A]">{stats.ignored}</dd>
              </dl>
            </div>
          </details>

          {/* 11. Contextual Smart Guidance */}
          <details open className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold text-[#18181B]">
              Smart Guidance
            </summary>
            <ul className="mt-3 space-y-2 border-t border-[#E4E4E7] pt-3 text-xs leading-relaxed text-[#71717A]">
              <li>• Instagram profile URLs help Thunder identify existing influencers automatically.</li>
              <li>• Skip campaign-only payout columns instead of mapping them to permanent creator pricing.</li>
              <li>• Intentionally skipped columns do not block validation.</li>
              <li>• Save your mapping as a template to reuse on future agency sheets.</li>
            </ul>
          </details>
        </div>
      </div>

      {/* 13. Sticky Bottom Action Bar */}
      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-5 py-3.5 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3.5 py-2 text-xs font-medium text-[#18181B] transition-colors hover:border-zinc-600"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#71717A] transition-colors hover:border-zinc-600 hover:text-[#18181B]"
          >
            Cancel
          </button>
        </div>

        <div className="text-center text-xs text-[#71717A] tabular-nums">
          {stats.mapped === 0 ? (
            <span className="text-[#B45309]">Map at least one column to continue</span>
          ) : stats.needsReview > 0 ? (
            <span>
              {stats.mapped} mapped · <strong className="text-[#B45309]">{stats.needsReview} needs review</strong> · {stats.ignored} skipped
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
          onClick={handleContinueWithLearning}
          className="inline-flex items-center gap-2 rounded-lg bg-[#FF7A1A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#fb8c3c] disabled:opacity-45"
        >
          <span>Continue to Validation</span>
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </svg>
        </PendingButton>
      </div>

      {/* Floating Smart Review Dock (Bottom-Right) */}
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {(stats.needsReview > 0 || (sawUnresolved && !dockDismissed)) && (
            <motion.aside
              key="smart-review-dock"
              aria-label="Smart Review Dock"
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: "easeOut" }}
              className="fixed bottom-24 left-4 right-4 z-30 flex items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] px-4 py-3 shadow-2xl backdrop-blur-md sm:left-auto sm:right-6 sm:w-[320px]"
            >
              <div className="flex min-w-0 items-center gap-3">
                {/* Circular progress indicator */}
                <div className="relative flex h-9 w-9 shrink-0 items-center justify-center">
                  <svg className="h-9 w-9 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
                    <circle
                      cx="18"
                      cy="18"
                      r="15"
                      fill="none"
                      stroke="#27272A"
                      strokeWidth="2.75"
                    />
                    <motion.circle
                      cx="18"
                      cy="18"
                      r="15"
                      fill="none"
                      stroke={stats.needsReview === 0 ? "#22C55E" : "#FF7A1A"}
                      strokeWidth="2.75"
                      strokeLinecap="round"
                      strokeDasharray={94.25}
                      animate={{
                        strokeDashoffset: 94.25 * (1 - stats.completionPct / 100),
                      }}
                      transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: "easeOut" }}
                    />
                  </svg>
                  {stats.needsReview === 0 ? (
                    <motion.svg
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                      className="absolute h-4 w-4 text-[#15803D]"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m5 12 5 5L20 7" />
                    </motion.svg>
                  ) : (
                    <span className="absolute text-xs font-semibold tabular-nums text-[#18181B]">
                      {stats.needsReview}
                    </span>
                  )}
                </div>

                <div className="min-w-0">
                  {stats.needsReview > 0 ? (
                    <>
                      <div className="text-xs font-semibold text-[#18181B]">Almost there!</div>
                      <p className="truncate text-[11px] text-[#71717A]">
                        {stats.needsReview} {stats.needsReview === 1 ? "column" : "columns"} left ·{" "}
                        <span className="text-[#18181B]">{unresolvedHeaders[0]}</span>
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="text-xs font-semibold text-[#15803D]">All columns resolved!</div>
                      <p className="truncate text-[11px] text-[#71717A]">Ready to continue to validation</p>
                    </>
                  )}
                </div>
              </div>

              {stats.needsReview > 0 && (
                <button
                  type="button"
                  onClick={jumpToNextUnresolved}
                  aria-label="Jump to next unresolved column"
                  title="Go to next unresolved column"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#18181B] transition-colors hover:border-[#FF7A1A]/60 hover:text-[#FF7A1A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A1A]/60"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </button>
              )}
            </motion.aside>
          )}
        </AnimatePresence>,
        document.body,
      )}

      {/* Duplicate Column Comparison Modal */}
      {activeDuplicatePair && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[135] flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm font-sans"
          onClick={() => {
            setManualDuplicateChoice(false);
            setActiveDuplicatePair(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="You have duplicate columns"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E4E4E7] px-6 py-4">
              <div>
                <h3 className="text-base font-semibold tracking-tight text-[#18181B]">
                  You have duplicate columns
                </h3>
                <p className="mt-1 text-xs text-[#71717A]">
                  {activeDuplicatePair.conflictingRows.length === 0
                    ? "Both columns contain the same information. Choose which column to import."
                    : `Some values in "${activeDuplicatePair.duplicateColumn}" differ from "${activeDuplicatePair.primaryColumn}". Choose which column to keep.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManualDuplicateChoice(false);
                  setActiveDuplicatePair(null);
                }}
                aria-label="Close duplicate column dialog"
                className="rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 py-1 text-xs font-medium text-[#71717A] transition-colors hover:text-[#18181B]"
              >
                Close
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6 [color-scheme:light]">
              {/* Side-by-side compact cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[#18181B]">
                      {activeDuplicatePair.primaryColumn}
                    </span>
                    <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-100/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      Recommended
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#52525B]">Original column</p>
                  {(() => {
                    const sample = suggestions.find((s) => s.sourceColumn === activeDuplicatePair.primaryColumn)?.sampleValues[0];
                    return sample ? (
                      <p className="mt-2 truncate rounded-md border border-emerald-200/70 bg-white/80 px-2 py-1 text-[11px] text-[#52525B]" title={sample}>
                        {sample}
                      </p>
                    ) : null;
                  })()}
                </div>

                <div className="rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[#18181B]">
                      {activeDuplicatePair.duplicateColumn}
                    </span>
                    <span className="shrink-0 rounded-full border border-[#E4E4E7] bg-white px-2 py-0.5 text-[10px] font-medium text-[#71717A]">
                      Duplicate
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    Duplicates {activeDuplicatePair.primaryColumn}
                  </p>
                  {(() => {
                    const sample = suggestions.find((s) => s.sourceColumn === activeDuplicatePair.duplicateColumn)?.sampleValues[0];
                    return sample ? (
                      <p className="mt-2 truncate rounded-md border border-[#E4E4E7] bg-white px-2 py-1 text-[11px] text-[#71717A]" title={sample}>
                        {sample}
                      </p>
                    ) : null;
                  })()}
                </div>
              </div>

              {activeDuplicatePair.conflictingRows.length === 0 ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
                  <svg className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.707-9.293a1 1 0 0 0-1.414-1.414L9 10.586 7.707 9.293a1 1 0 0 0-1.414 1.414l2 2a1 1 0 0 0 1.414 0l4-4Z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <div>
                    <p className="font-semibold text-emerald-900">
                      All {activeDuplicatePair.identicalRowCount} records match.
                    </p>
                    <p className="mt-0.5 text-emerald-800">
                      Skipping &ldquo;{activeDuplicatePair.duplicateColumn}&rdquo; will not lose any data.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-[#E4E4E7]">
                  <div className="border-b border-[#E4E4E7] bg-[#F8F9FB] px-3.5 py-2 text-xs font-medium text-[#18181B]">
                    Differing values ({activeDuplicatePair.conflictingRows.length}{" "}
                    {activeDuplicatePair.conflictingRows.length === 1 ? "row" : "rows"})
                  </div>
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-medium text-[#71717A]">
                        <th className="px-3.5 py-2">Row</th>
                        <th className="px-3.5 py-2">{activeDuplicatePair.primaryColumn}</th>
                        <th className="px-3.5 py-2">{activeDuplicatePair.duplicateColumn}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {activeDuplicatePair.conflictingRows.slice(0, 25).map((conflict) => (
                        <tr key={conflict.rowNumber} className="bg-white">
                          <td className="px-3.5 py-2 font-mono text-[11px] text-[#71717A]">
                            #{conflict.rowNumber}
                          </td>
                          <td className="px-3.5 py-2 text-[#18181B]">{conflict.primaryValue}</td>
                          <td className="px-3.5 py-2 text-[#18181B]">{conflict.duplicateValue}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E4E4E7] bg-[#F8F9FB] px-6 py-3.5">
              {activeDuplicatePair.conflictingRows.length === 0 && !manualDuplicateChoice ? (
                <>
                  <button
                    type="button"
                    onClick={() => setManualDuplicateChoice(true)}
                    className="rounded-lg border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B]"
                  >
                    Choose manually
                  </button>
                  <button
                    type="button"
                    onClick={() => handleKeepDuplicateColumn(activeDuplicatePair, activeDuplicatePair.primaryColumn)}
                    className="rounded-lg bg-[#FA7929] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#E86818]"
                  >
                    Keep Original &amp; Continue
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleKeepDuplicateColumn(activeDuplicatePair, activeDuplicatePair.duplicateColumn)}
                    className="rounded-lg border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F4F4F5]"
                  >
                    Keep &ldquo;{activeDuplicatePair.duplicateColumn}&rdquo;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleKeepDuplicateColumn(activeDuplicatePair, activeDuplicatePair.primaryColumn)}
                    className="rounded-lg bg-[#FA7929] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#E86818]"
                  >
                    Keep &ldquo;{activeDuplicatePair.primaryColumn}&rdquo;
                  </button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {aiSuggestions && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm"
          onClick={() => setAiSuggestions(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Review AI Mapping Suggestions"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] px-5 py-4">
              <div>
                <h3 className="text-base font-semibold text-[#18181B]">AI Mapping Suggestions</h3>
                <p className="mt-0.5 text-xs text-[#71717A]">
                  Review and select the suggestions you want to apply. Rejected suggestions are never saved.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiSuggestions(null)}
                className="rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 py-1 text-xs text-[#71717A] hover:text-[#18181B]"
              >
                Close
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-5 [color-scheme:light]">
              {aiSuggestions.map((s) => {
                const checked = aiSelected.has(s.sourceColumn);
                const curTarget = mapping[s.sourceColumn] ?? null;
                const curLabel = isCustomFieldTarget(curTarget)
                  ? `Custom: ${getCustomFieldName(s.sourceColumn, curTarget)}`
                  : curTarget
                    ? (THUNDER_FIELDS.find((f) => f.key === curTarget)?.label ?? curTarget)
                    : "Unmapped";
                const sugLabel = isCustomFieldTarget(s.destinationField)
                  ? `Save as Custom Field (${s.sourceColumn})`
                  : s.destinationField
                    ? (THUNDER_FIELDS.find((f) => f.key === s.destinationField)?.label ?? s.destinationField)
                    : "Skip this column";

                return (
                  <label
                    key={s.sourceColumn}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                      checked
                        ? "border-[#FF7A1A]/50 bg-[#FF7A1A]/[0.06]"
                        : "border-[#E4E4E7] bg-[#F8F9FB] hover:border-[#E4E4E7]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setAiSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(s.sourceColumn);
                          else next.delete(s.sourceColumn);
                          return next;
                        })
                      }
                      className="mt-1 h-4 w-4 accent-[#FF7A1A]"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#18181B]">{s.sourceColumn}</span>
                        <span className="text-[#71717A]">({curLabel})</span>
                        <span className="text-[#FF7A1A]">→</span>
                        <span className="font-semibold text-[#FF7A1A]">{sugLabel}</span>
                      </div>
                      <p className="text-xs text-[#71717A]">{s.reason}</p>
                      {s.sensitiveFinancialWarning && (
                        <p className="text-[11px] text-[#B45309]">
                          Financial column: confirm whether this is a permanent creator rate or campaign-only cost.
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E4E7] px-5 py-3.5">
              <label className="flex items-center gap-2 text-xs text-[#71717A]">
                <input
                  type="checkbox"
                  checked={rememberMappings}
                  onChange={(e) => setRememberMappings(e.target.checked)}
                  className="accent-[#FF7A1A]"
                />
                Remember confirmed mappings for future imports
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAiSuggestions(null)}
                  className="rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3.5 py-2 text-xs font-medium text-[#71717A] hover:text-[#18181B]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={aiSelected.size === 0}
                  onClick={() => void applyAiSuggestions()}
                  className="rounded-lg bg-[#FF7A1A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#fb8c3c] disabled:opacity-45"
                >
                  Apply Selected Suggestions ({aiSelected.size})
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Full Spreadsheet Preview Modal */}
      {showFullSheetModal && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm"
          onClick={() => setShowFullSheetModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Full spreadsheet preview"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-[#18181B]">{parseData.fileName}</h3>
                <p className="text-xs tabular-nums text-[#71717A]">
                  Showing first {Math.min(50, parseData.parsed.rows.length)} of {parseData.parsed.rows.length} rows
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFullSheetModal(false)}
                className="rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 py-1.5 text-xs font-medium text-[#18181B] hover:border-zinc-600"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-auto [color-scheme:light]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E4E4E7] bg-[#F8F9FB] text-[#71717A]">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    {parseData.parsed.headers.map((h) => (
                      <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[#18181B]">
                  {parseData.parsed.rows.slice(0, 50).map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#F8F9FB]">
                      <td className="px-3 py-2 tabular-nums text-[#71717A]">{idx + 1}</td>
                      {parseData.parsed.headers.map((h) => (
                        <td key={h} className="max-w-[200px] truncate whitespace-nowrap px-3 py-2 text-[#71717A]">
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
