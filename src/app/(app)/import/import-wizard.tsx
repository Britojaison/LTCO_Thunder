"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { ThunderLoader } from "@/components/ui/thunder-loader";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { CountryCode } from "libphonenumber-js";
import { Badge, btnPrimary, btnSecondary, Card, Field } from "@/components/ui";
import { friendlyValidationMessage } from "@/lib/import/friendly-messages";
import { extractInstagramMediaUrl } from "@/lib/import/cleaner";
import { buildCsvDocument } from "@/lib/import/parser";
import { parseBulkSocialUrls } from "@/lib/import/url-importer";
import { cap, compact } from "@/lib/format";
import { ImportHistory } from "./import-history";
import { SmartMappingStep } from "./smart-mapping-step";
import type {
  AnalyzedImportRow,
  ColumnMappingRecord,
  ColumnMappingSuggestion,
  DuplicateStrategy,
  ExecuteApiResponse,
  ImportAnalysisSummary,
  ImportJobItem,
  ImportSourceType,
  MappingTemplateItem,
  ParseApiResponse,
  ThunderFieldKey,
} from "./types";

const STEPS = [
  { num: 1, label: "Upload" },
  { num: 2, label: "Review & Map" },
  { num: 3, label: "Confirm & Link" },
] as const;

type PreviewStatus = AnalyzedImportRow["classification"] | "warning";

function ImportCreatorAvatar({ influencerId, name }: { influencerId?: string | null; name: string }) {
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
        className="h-9 w-9 shrink-0 rounded-full border border-white/10 object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-amber-500/25 bg-amber-500/15 text-xs font-semibold text-amber-300"
    >
      {initials}
    </span>
  );
}

const CLASSIFICATION_BADGE: Record<PreviewStatus, { label: string; tone: "green" | "amber" | "red" | "zinc" | "blue" }> = {
  new: { label: "New · Will Add", tone: "green" },
  existing: { label: "Ready · Existing", tone: "blue" },
  duplicate_in_file: { label: "Duplicate in file", tone: "zinc" },
  potential_duplicate: { label: "Potential duplicate", tone: "amber" },
  invalid: { label: "Invalid", tone: "red" },
  requires_review: { label: "Needs review", tone: "amber" },
  warning: { label: "Warning", tone: "amber" },
};

const PAGE_SIZE = 25;

export function ImportWizard({
  initialTemplates,
  initialJobs,
  brands = [],
  members = [],
  currentUserId,
  userRole,
  googleApiConfigured,
  maxFileBytes,
  maxRows,
}: {
  initialTemplates: MappingTemplateItem[];
  initialJobs: ImportJobItem[];
  brands?: { id: string; name: string }[];
  members?: { user_id: string; name: string }[];
  currentUserId: string;
  userRole: string;
  googleApiConfigured: boolean;
  maxFileBytes: number;
  maxRows: number;
}) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<"new" | "history">("new");
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [method, setMethod] = useState<ImportSourceType>("csv");

  // Step 1 state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [googleUrl, setGoogleUrl] = useState("");
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [validationCompleting, setValidationCompleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingMapping, startSavingMapping] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Parsed & mapping state (Step 2)
  const [parseData, setParseData] = useState<ParseApiResponse | null>(null);
  const [mapping, setMapping] = useState<ColumnMappingRecord>({});
  const [mappingFilter, setMappingFilter] = useState<"all" | "mapped" | "review" | "ignored">("all");
  const [suggestions, setSuggestions] = useState<ColumnMappingSuggestion[]>([]);
  const [templates, setTemplates] = useState<MappingTemplateItem[]>(initialTemplates);
  const [templateName, setTemplateName] = useState("");
  const [defaultCountry, setDefaultCountry] = useState<CountryCode>("IN");
  const [defaultCurrency, setDefaultCurrency] = useState<string>("INR");
  const [autoCategorize, setAutoCategorize] = useState(true);
  const [enrichmentRequired, setEnrichmentRequired] = useState(false);

  // Step 3 & 4 state (Preview, Filters, Editing, Exclusions, Duplicates)
  const [previewRows, setPreviewRows] = useState<AnalyzedImportRow[] | null>(null);
  const [excludedRows, setExcludedRows] = useState<Set<number>>(new Set());
  const [warningRows, setWarningRows] = useState<Record<number, string>>({});
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [rowOverrides, setRowOverrides] = useState<Record<number, Record<string, string>>>({});
  const [editingRow, setEditingRow] = useState<AnalyzedImportRow | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [previewPage, setPreviewPage] = useState(1);
  const [reviewLimit, setReviewLimit] = useState(50);
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>("merge");
  const [confirmedMatches, setConfirmedMatches] = useState<Record<number, string>>({});

  // Step 5 & 6 state (Execution, Create New Campaign & History)
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [execResult, setExecResult] = useState<ExecuteApiResponse | null>(null);
  const [jobs, setJobs] = useState<ImportJobItem[]>(initialJobs);
  const [campaignName, setCampaignName] = useState("");
  const [campaignBrandId, setCampaignBrandId] = useState(brands[0]?.id ?? "");
  const [campaignStartDate, setCampaignStartDate] = useState("");
  const [campaignEndDate, setCampaignEndDate] = useState("");
  const [campaignPocId, setCampaignPocId] = useState(currentUserId);
  const [campaignObjective, setCampaignObjective] = useState("");
  const [duplicateSkipNotice, setDuplicateSkipNotice] = useState<string | null>(null);
  const duplicateNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [protectionToastOpen, setProtectionToastOpen] = useState(false);
  const [protectionToastKey, setProtectionToastKey] = useState(0);

  useEffect(() => {
    return () => {
      if (duplicateNoticeTimerRef.current) {
        clearTimeout(duplicateNoticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!protectionToastOpen) return;
    const timer = setTimeout(() => {
      setProtectionToastOpen(false);
    }, 5000);
    return () => clearTimeout(timer);
  }, [protectionToastOpen, protectionToastKey]);

  function openProtectionToast() {
    setProtectionToastKey((k) => k + 1);
    setProtectionToastOpen(true);
  }

  const isViewer = userRole === "viewer";
  const maxMbLabel = (maxFileBytes / (1024 * 1024)).toFixed(0);

  const bulkUrlPreview = useMemo(() => {
    if (method !== "urls" || !bulkUrlsText.trim()) return [];
    return parseBulkSocialUrls(bulkUrlsText, maxRows);
  }, [method, bulkUrlsText, maxRows]);

  const mappedTargetsColumns = useMemo(() => {
    const used = new Map<ThunderFieldKey, string[]>();
    for (const [col, target] of Object.entries(mapping)) {
      if (!target) continue;
      const list = used.get(target);
      if (list) list.push(col);
      else used.set(target, [col]);
    }
    return used;
  }, [mapping]);

  const duplicateMappingConflicts = useMemo(() => {
    const conflicts: { field: ThunderFieldKey; columns: string[] }[] = [];
    for (const [field, cols] of mappedTargetsColumns.entries()) {
      if (cols.length > 1) conflicts.push({ field, columns: cols });
    }
    return conflicts;
  }, [mappedTargetsColumns]);

  async function refreshJobs() {
    try {
      const res = await fetch("/api/imports/jobs", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setJobs(data.jobs ?? []);
      } else {
        console.error("[import-wizard] Failed to refresh import history:", res.status, res.statusText);
      }
    } catch (err) {
      console.error("[import-wizard] Error refreshing import history:", err);
    }
  }

  function resetWizard() {
    setStep(1);
    setSelectedFile(null);
    setGoogleUrl("");
    setBulkUrlsText("");
    setParseData(null);
    setMapping({});
    setMappingFilter("all");
    setSuggestions([]);
    setPreviewRows(null);
    setExcludedRows(new Set());
    setWarningRows({});
    setStatusFilter("all");
    setConfirmedMatches({});
    setSelectedRows(new Set());
    setRowOverrides({});
    setEditingRow(null);
    setExecResult(null);
    setError(null);
    setUploadProgress(0);
    setEnrichmentRequired(false);
    setCampaignName("");
    setCampaignBrandId(brands[0]?.id ?? "");
    setCampaignStartDate("");
    setCampaignEndDate("");
    setCampaignPocId(currentUserId);
    setCampaignObjective("");
    setDuplicateSkipNotice(null);
    if (duplicateNoticeTimerRef.current) {
      clearTimeout(duplicateNoticeTimerRef.current);
      duplicateNoticeTimerRef.current = null;
    }
    setProtectionToastOpen(false);
    setIdempotencyKey(crypto.randomUUID());
  }

  async function handleFileParse(file: File, options?: { sheetName?: string; headerRow?: number }) {
    setError(null);
    setBusy(true);
    setUploadProgress(25);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (options?.sheetName) fd.append("sheetName", options.sheetName);
      if (options?.headerRow !== undefined) fd.append("headerRow", String(options.headerRow));

      setUploadProgress(60);
      const res = await fetch("/api/imports/parse", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to parse file");
      setUploadProgress(100);

      const parsedResp = data as ParseApiResponse;
      setSelectedFile(file);
      setParseData(parsedResp);
      setSuggestions(parsedResp.suggestions);
      setTemplates(parsedResp.templates);
      const initialMap: ColumnMappingRecord = {};
      for (const s of parsedResp.suggestions) initialMap[s.sourceColumn] = s.targetField;
      setMapping(initialMap);
      setEnrichmentRequired(false);
      setRowOverrides({});
      setExcludedRows(new Set());
      setWarningRows({});
      setConfirmedMatches({});
      setIdempotencyKey(crypto.randomUUID());
      await new Promise((r) => setTimeout(r, prefersReducedMotion ? 0 : 260));
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not parse uploaded file.");
      setUploadProgress(0);
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSheetParse(headerRow?: number) {
    setError(null);
    setBusy(true);
    setUploadProgress(40);
    try {
      const res = await fetch("/api/imports/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ googleSheetUrl: googleUrl, headerRow }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load Google Sheet");
      setUploadProgress(100);

      const parsedResp = data as ParseApiResponse;
      setParseData(parsedResp);
      setSuggestions(parsedResp.suggestions);
      setTemplates(parsedResp.templates);
      const initialMap: ColumnMappingRecord = {};
      for (const s of parsedResp.suggestions) initialMap[s.sourceColumn] = s.targetField;
      setMapping(initialMap);
      setEnrichmentRequired(false);
      setRowOverrides({});
      setExcludedRows(new Set());
      setWarningRows({});
      setConfirmedMatches({});
      setIdempotencyKey(crypto.randomUUID());
      await new Promise((r) => setTimeout(r, prefersReducedMotion ? 0 : 260));
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import Google Sheet.");
      setUploadProgress(0);
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkUrlsContinue() {
    setError(null);
    const parsedItems = parseBulkSocialUrls(bulkUrlsText, maxRows);
    const validUnique = parsedItems.filter((item) => !item.duplicateInPaste);
    if (validUnique.length === 0) {
      setError("Paste at least one social media profile URL or username.");
      return;
    }

    // Build synthetic rows + mapping and jump straight to server validation (Step 3)
    const rows: Record<string, string>[] = validUnique.map((item) => {
      const media = item.platform === "instagram" && !item.valid ? extractInstagramMediaUrl(item.rawInput) : null;
      const base: Record<string, string> = {
        Name: item.handle ?? media?.handle ?? "",
        Instagram: "",
        SamplePost: "",
        YouTube: "",
        Facebook: "",
        Other: "",
      };
      if (media) {
        base.SamplePost = media.canonicalUrl;
      } else if (item.platform === "instagram") base.Instagram = item.canonicalUrl ?? item.rawInput;
      else if (item.platform === "youtube") base.YouTube = item.canonicalUrl ?? item.rawInput;
      else if (item.platform === "facebook") base.Facebook = item.canonicalUrl ?? item.rawInput;
      else base.Other = item.canonicalUrl ?? item.rawInput;
      return base;
    });

    const urlMapping: ColumnMappingRecord = {
      Name: "name",
      Instagram: "instagram_profile_url",
      SamplePost: "sample_posts",
      YouTube: "youtube_channel_url",
      Facebook: "facebook_profile_url",
      Other: "other_profiles",
    };

    const syntheticParse: ParseApiResponse = {
      sourceType: "urls",
      fileName: `quick-url-import-${validUnique.length}.txt`,
      parsed: {
        fileType: "csv",
        sheetNames: ["URLs"],
        selectedSheet: "URLs",
        detectedHeaderRow: 0,
        headerRow: 0,
        headers: ["Name", "Instagram", "SamplePost", "YouTube", "Facebook", "Other"],
        rows,
        rawPreviewRows: [],
        totalRowsBeforeLimit: rows.length,
        truncated: false,
      },
      suggestions: [],
      templates,
      limits: { maxBytes: maxFileBytes, maxRows },
    };

    setParseData(syntheticParse);
    setMapping(urlMapping);
    setEnrichmentRequired(true);
    setRowOverrides({});
    setExcludedRows(new Set());
    setWarningRows({});
    setConfirmedMatches({});
    setIdempotencyKey(crypto.randomUUID());
    await runServerValidation(rows, urlMapping, {}, true);
  }

  async function runServerValidation(
    rowsInput?: Record<string, string>[],
    mappingInput?: ColumnMappingRecord,
    overridesInput?: Record<number, Record<string, string>>,
    forceEnrichment?: boolean,
    nextStep: 3 | 4 | 5 = 3,
    excludedRowNumbersOverride?: number[],
  ) {
    const baseRows = rowsInput ?? parseData?.parsed.rows ?? [];
    const activeMap = mappingInput ?? mapping;
    const activeOverrides = overridesInput ?? rowOverrides;

    const effectiveRows = baseRows.map((row, idx) => {
      const ov = activeOverrides[idx + 1];
      return ov ? { ...row, ...ov } : row;
    });

    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/imports/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          rows: effectiveRows,
          mapping: activeMap,
          options: {
            defaultCountry,
            defaultCurrency: defaultCurrency || null,
            autoCategorize,
            enrichmentRequired: forceEnrichment ?? enrichmentRequired,
            excludedRowNumbers: excludedRowNumbersOverride ?? (rowsInput ? [] : [...excludedRows]),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Validation failed");
      const rows = data.rows as AnalyzedImportRow[];
      const previousRows = new Map(previewRows?.map((row) => [row.rowNumber, row]));
      setPreviewRows(rows);
      setWarningRows((prev) => Object.fromEntries(rows.flatMap((row) => {
        const url = row.duplicatePostMatch?.url;
        return url && prev[row.rowNumber] === url ? [[row.rowNumber, url]] : [];
      })));
      setConfirmedMatches((prev) => {
        const next: Record<number, string> = {};
        for (const r of rows) {
          if (r.classification !== "potential_duplicate") continue;
          const previous = previousRows.get(r.rowNumber);
          const samePotentialMatch = previous?.matchReason === r.matchReason &&
            JSON.stringify(previous?.normalized) === JSON.stringify(r.normalized);
          if ((prev[r.rowNumber] === "" && samePotentialMatch) ||
            (r.matchedInfluencerId && prev[r.rowNumber] === r.matchedInfluencerId)) {
            next[r.rowNumber] = prev[r.rowNumber];
          }
        }
        return next;
      });
      setPreviewPage(1);
      if (nextStep === 3) {
        setReviewLimit(50);
        const hasExistingMatches = rows.some(
          (r) =>
            r.classification === "existing" ||
            r.classification === "potential_duplicate" ||
            r.classification === "duplicate_in_file",
        );
        if (hasExistingMatches) {
          openProtectionToast();
        } else {
          setProtectionToastOpen(false);
        }
      }
      if (step === 2 && nextStep === 3) {
        setValidationCompleting(true);
        await new Promise((r) => setTimeout(r, prefersReducedMotion ? 0 : 260));
      }
      setStep(nextStep);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not validate records.");
    } finally {
      setValidationCompleting(false);
      setBusy(false);
    }
  }

  function computeSummary(rows: AnalyzedImportRow[]): ImportAnalysisSummary {
    let newCount = 0;
    let existingCount = 0;
    let duplicateInFileCount = 0;
    let potentialDuplicateCount = 0;
    let invalidCount = 0;
    let requiresReviewCount = 0;
    let readyToImportCount = 0;
    for (const r of rows) {
      if (r.classification === "new") newCount++;
      else if (r.classification === "existing") existingCount++;
      else if (r.classification === "duplicate_in_file") duplicateInFileCount++;
      else if (r.classification === "potential_duplicate") potentialDuplicateCount++;
      else if (r.classification === "invalid") invalidCount++;
      else if (r.classification === "requires_review") requiresReviewCount++;

      if (!r.excluded &&
        r.errors.length === 0 &&
        r.classification !== "invalid" &&
        r.classification !== "duplicate_in_file" &&
        (r.classification !== "potential_duplicate" || confirmedMatches[r.rowNumber] === "" ||
          confirmedMatches[r.rowNumber] === r.matchedInfluencerId)) {
        readyToImportCount++;
      }
    }
    return {
      total: rows.length,
      newCount,
      existingCount,
      duplicateInFileCount,
      potentialDuplicateCount,
      invalidCount,
      requiresReviewCount,
      readyToImportCount,
    };
  }

  function updateColumnMapping(sourceColumn: string, nextField: ThunderFieldKey | null) {
    setMapping((prev) => ({
      ...prev,
      [sourceColumn]: nextField,
    }));
    setIdempotencyKey(crypto.randomUUID());
  }

  async function handleSaveTemplate() {
    if (!templateName.trim()) {
      setError("Enter a name for this mapping template.");
      return;
    }
    setError(null);
    try {
      const res = await fetch("/api/imports/templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: templateName.trim(),
          mapping,
          options: { defaultCountry, defaultCurrency, autoCategorize },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save template");
      setTemplates((prev) => {
        const filtered = prev.filter((t) => t.id !== data.template.id);
        return [...filtered, data.template].sort((a, b) => a.name.localeCompare(b.name));
      });
      setTemplateName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save template");
    }
  }

  function applyTemplate(templateId: string) {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl || !parseData) return;
    const next: ColumnMappingRecord = {};
    const used = new Set<ThunderFieldKey>();
    for (const h of parseData.parsed.headers) {
      const candidate = tpl.mapping[h] ?? null;
      if (candidate && !used.has(candidate)) {
        next[h] = candidate;
        used.add(candidate);
      } else {
        next[h] = null;
      }
    }
    setMapping(next);
  }

  function toggleRowExclusion(rowNumbers: number[], exclude: boolean) {
    setExcludedRows((prev) => {
      const next = new Set(prev);
      for (const rowNumber of rowNumbers) {
        if (exclude) next.add(rowNumber);
        else next.delete(rowNumber);
      }
      return next;
    });
    setSelectedRows(new Set());
    setIdempotencyKey(crypto.randomUUID());
  }

  function showDuplicateNotice(text: string) {
    if (duplicateNoticeTimerRef.current) {
      clearTimeout(duplicateNoticeTimerRef.current);
      duplicateNoticeTimerRef.current = null;
    }
    setDuplicateSkipNotice(text);
    duplicateNoticeTimerRef.current = setTimeout(() => {
      setDuplicateSkipNotice(null);
      duplicateNoticeTimerRef.current = null;
    }, 5000);
  }

  function handleContinueToConfirm() {
    const existingLinkableCount = analyzedRows.filter(
      (r) => !r.excluded && r.classification === "existing" && Boolean(r.matchedInfluencerId),
    ).length;

    if (readyToImportCount === 0 && existingLinkableCount === 0) {
      showDuplicateNotice(
        "No valid creators were found to import or link — review the highlighted rows first.",
      );
      return;
    }

    // Only auto-exclude in-file duplicates and unconfirmed potential duplicates; keep
    // exact `existing` rows un-excluded so `duplicateStrategy = "skip"` leaves their master
    // profile untouched while still linking them to any selected/created campaign.
    const duplicateRowNumbers = remainingDuplicateRows
      .filter((row) => row.classification !== "existing")
      .map((row) => row.rowNumber);
    const nextExcluded = new Set(excludedRows);
    for (const rowNumber of duplicateRowNumbers) {
      nextExcluded.add(rowNumber);
    }
    if (duplicateRowNumbers.length > 0) {
      toggleRowExclusion(duplicateRowNumbers, true);
    }
    setDuplicateStrategy("skip");

    if (duplicateCount > 0) {
      showDuplicateNotice(
        `${duplicateCount} duplicate ${duplicateCount === 1 ? "row was" : "rows were"} skipped to protect existing profiles.`,
      );
    } else {
      if (duplicateNoticeTimerRef.current) {
        clearTimeout(duplicateNoticeTimerRef.current);
        duplicateNoticeTimerRef.current = null;
      }
      setDuplicateSkipNotice(null);
    }

    if (nextExcluded.size > 0) {
      void runServerValidation(undefined, undefined, undefined, undefined, 5, [...nextExcluded]);
    } else {
      setStep(5);
    }
  }

  function toggleRowWarning(row: AnalyzedImportRow) {
    const url = row.duplicatePostMatch?.url;
    if (!url) return;
    setWarningRows((prev) => {
      const next = { ...prev };
      if (next[row.rowNumber] === url) delete next[row.rowNumber];
      else next[row.rowNumber] = url;
      return next;
    });
    if (statusFilter !== "all") setPreviewPage(1);
  }

  function openEditRow(row: AnalyzedImportRow) {
    setEditingRow(row);
    setEditDraft({ ...row.raw });
  }

  async function saveEditedRow() {
    if (!editingRow) return;
    const nextOverrides = { ...rowOverrides, [editingRow.rowNumber]: editDraft };
    setRowOverrides(nextOverrides);
    setEditingRow(null);
    await runServerValidation(undefined, undefined, nextOverrides);
  }

  function downloadInvalidCsv() {
    const invalid = analyzedRows.filter((r) => r.classification === "invalid");
    if (invalid.length === 0 || !parseData) return;
    const headers = ["Row Number", "Errors", ...parseData.parsed.headers];
    const rows = invalid.map((r) => [
      r.rowNumber,
      r.errors.join("; "),
      ...parseData.parsed.headers.map((h) => r.raw[h] ?? ""),
    ]);
    const csv = buildCsvDocument(headers, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "thunder-invalid-rows.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleConfirmImport() {
    if (!parseData) return;
    if (!campaignName.trim()) {
      setError("Enter a campaign name before confirming the import.");
      return;
    }
    if (!campaignBrandId) {
      setError("Select a brand for the new campaign.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/imports/execute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idempotencyKey,
          sourceType: parseData.sourceType,
          fileName: parseData.fileName,
          sheetName: parseData.parsed.selectedSheet,
          sourceUrl: parseData.sourceUrl ?? null,
          duplicateStrategy,
          defaultCurrency: defaultCurrency || null,
          defaultCountry,
          autoCategorize,
          enrichmentRequired,
          rows: parseData.parsed.rows,
          mapping,
          excludedRowNumbers: [...excludedRows],
          warningRowNumbers: Object.keys(warningRows).map(Number),
          rowOverrides,
          confirmedDuplicateMatches: confirmedMatches,
          campaignAssignment: {
            mode: "new",
            name: campaignName.trim(),
            brand_id: campaignBrandId,
            start_date: campaignStartDate || null,
            end_date: campaignEndDate || null,
            poc_id: campaignPocId || currentUserId,
            objective: campaignObjective.trim() || null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import execution failed");
      setExecResult(data);
      setStep(6);
      await refreshJobs();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import execution failed.");
    } finally {
      setBusy(false);
    }
  }

  const analyzedRows = useMemo(() => (previewRows ?? []).map((row) => ({
    ...row,
    excluded: excludedRows.has(row.rowNumber),
  })), [previewRows, excludedRows]);
  const summary = previewRows ? computeSummary(analyzedRows) : null;

  const allCategories = useMemo(() => {
    const set = new Set<string>();
    for (const r of analyzedRows) {
      for (const c of r.normalized.niche_tags) set.add(c);
    }
    return [...set].sort();
  }, [analyzedRows]);

  const filteredPreviewRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analyzedRows.filter((r) => {
      if (statusFilter === "excluded") {
        if (!r.excluded) return false;
      } else if (statusFilter !== "all") {
        const status = warningRows[r.rowNumber] ? "warning" : r.classification;
        if (status !== statusFilter) return false;
      }
      if (categoryFilter === "__unclassified" && r.normalized.niche_tags.length > 0) return false;
      if (categoryFilter !== "all" && categoryFilter !== "__unclassified" && !r.normalized.niche_tags.includes(categoryFilter)) {
        return false;
      }
      if (q) {
        const hay = `${r.normalized.name ?? ""} ${r.normalized.handle ?? ""} ${r.normalized.email ?? ""} ${r.normalized.city ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [analyzedRows, statusFilter, categoryFilter, searchQuery, warningRows]);

  const linkedWarningCount = analyzedRows.filter((row) =>
    !row.excluded && row.classification === "duplicate_in_file" && warningRows[row.rowNumber],
  ).length;
  const readyToImportCount = (summary?.readyToImportCount ?? 0) + linkedWarningCount;
  const readyNewCount = analyzedRows.filter(
    (r) =>
      !r.excluded &&
      r.errors.length === 0 &&
      (r.classification === "new" ||
        r.classification === "requires_review" ||
        (r.classification === "potential_duplicate" && confirmedMatches[r.rowNumber] === "")),
  ).length;
  const readyExistingCount = analyzedRows.filter(
    (r) =>
      !r.excluded &&
      r.errors.length === 0 &&
      (r.classification === "existing" ||
        (r.classification === "potential_duplicate" &&
          Boolean(r.matchedInfluencerId && confirmedMatches[r.rowNumber] === r.matchedInfluencerId))),
  ).length;
  const duplicateRows = analyzedRows.filter((row) =>
    row.classification === "existing" ||
    row.classification === "duplicate_in_file" ||
    row.classification === "potential_duplicate" ||
    row.isDuplicate === true ||
    row.duplicateOfRow != null ||
    Boolean(row.duplicatePostMatch || row.matchedInfluencerId || row.matchedInfluencerName || row.matchReason),
  );
  const duplicateCount = duplicateRows.length;
  const remainingDuplicateRows = duplicateRows.filter((row) => !row.excluded);

  const totalPages = Math.max(1, Math.ceil(filteredPreviewRows.length / PAGE_SIZE));
  const pagedPreviewRows = filteredPreviewRows.slice((previewPage - 1) * PAGE_SIZE, previewPage * PAGE_SIZE);

  const duplicateConflictRows = useMemo(
    () => analyzedRows.filter((r) => !r.excluded && (r.classification === "existing" || r.classification === "potential_duplicate")),
    [analyzedRows],
  );

  const linkablePotentialRows = useMemo(
    () => duplicateConflictRows.filter((r) => r.classification === "potential_duplicate" && Boolean(r.matchedInfluencerId)),
    [duplicateConflictRows],
  );
  const pendingDuplicateCount = duplicateConflictRows.filter((row) =>
    row.classification === "potential_duplicate" && confirmedMatches[row.rowNumber] !== "" &&
      confirmedMatches[row.rowNumber] !== row.matchedInfluencerId,
  ).length;

  function setPotentialRowMatch(rowNumber: number, existingId: string) {
    setConfirmedMatches((prev) => ({ ...prev, [rowNumber]: existingId }));
    setIdempotencyKey(crypto.randomUUID());
  }

  function linkAllPotentialMatches() {
    setConfirmedMatches((prev) => {
      const next = { ...prev };
      for (const r of linkablePotentialRows) {
        if (r.matchedInfluencerId) next[r.rowNumber] = r.matchedInfluencerId;
      }
      return next;
    });
    setIdempotencyKey(crypto.randomUUID());
  }

  return (
    <div className="space-y-6 rounded-2xl bg-[#0C0C0F] p-1 sm:p-2 overflow-x-clip">
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {protectionToastOpen && (
            <motion.div
              key={protectionToastKey}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
              className="fixed top-20 right-6 z-50 max-w-md overflow-hidden rounded-xl border border-amber-500/30 bg-[#1a160c]/95 text-sm text-zinc-200 shadow-xl backdrop-blur-md"
            >
              <div className="flex items-start gap-3 px-4 py-3">
                <svg
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                <p className="min-w-0 flex-1 leading-snug">
                  <span className="font-semibold text-amber-300">Existing profiles are protected:</span>{" "}
                  Matching creators won&apos;t be duplicated—they&apos;ll be linked to this campaign automatically.
                </p>
                <button
                  type="button"
                  onClick={() => setProtectionToastOpen(false)}
                  aria-label="Close protection notice"
                  className="shrink-0 rounded px-1 text-base leading-none text-zinc-400 transition-colors hover:text-zinc-100"
                >
                  ×
                </button>
              </div>
              <motion.div
                key={`bar-${protectionToastKey}`}
                initial={{ width: "100%" }}
                animate={{ width: "0%" }}
                transition={{ duration: prefersReducedMotion ? 0 : 5, ease: "linear" }}
                className="h-0.5 bg-amber-400/80"
                aria-hidden="true"
              />
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}

      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#F4F4F5] sm:text-[28px]">Import Influencers</h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Bring your spreadsheet into Thunder. We&apos;ll automatically match your data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/imports/template?format=csv"
            className="inline-flex h-9 items-center rounded-lg border border-zinc-800 bg-[#1A1A20] px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-white"
          >
            Download Sample CSV
          </a>
          <a
            href="/api/imports/template?format=xlsx"
            className="inline-flex h-9 items-center rounded-lg border border-zinc-800 bg-[#1A1A20] px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-white"
          >
            Download Sample Excel
          </a>
        </div>
      </div>

      {/* Top-level Workspace Tabs */}
      <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-3">
        <button
          type="button"
          onClick={() => setWorkspaceTab("new")}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            workspaceTab === "new"
              ? "bg-[#F97316] text-white shadow-sm"
              : "border border-zinc-800 bg-[#1A1A20] text-zinc-300 hover:border-zinc-700 hover:text-white"
          }`}
        >
          New Import
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceTab("history")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            workspaceTab === "history"
              ? "bg-[#F97316] text-white shadow-sm"
              : "border border-zinc-800 bg-[#1A1A20] text-zinc-300 hover:border-zinc-700 hover:text-white"
          }`}
        >
          <span>Import History</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${
              workspaceTab === "history"
                ? "bg-white/20 text-white"
                : "bg-zinc-800 text-zinc-300"
            }`}
          >
            {jobs.length}
          </span>
        </button>
      </div>

      {isViewer && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Your workspace role is <strong>Viewer</strong>. You can review import history, but importing or modifying influencer records is restricted.
        </div>
      )}

      {workspaceTab === "new" && (
        <>
          {/* Compact Centered Progress Stepper */}
          <nav aria-label="Import progress" className="mx-auto flex min-h-[46px] w-full max-w-[560px] items-center justify-center overflow-visible px-2">
            <ol className="flex w-full items-center justify-center overflow-visible">
              {STEPS.map((s, idx) => {
                const currentZeroStep = Math.min(2, step - 1);
                const active = step === s.num;
                const completed = step > s.num;
                const canJump =
                  completed &&
                  step < 6 &&
                  !busy &&
                  !(method === "urls" && s.num === 2);

                const isTransitioning = busy || validationCompleting;
                const isIndeterminate =
                  idx === currentZeroStep &&
                  isTransitioning &&
                  !validationCompleting &&
                  !(s.num === 1 && uploadProgress > 0);

                const loadingProgress =
                  s.num === 1
                    ? uploadProgress
                    : validationCompleting
                      ? 100
                      : 0;

                const connectorProgress =
                  idx < currentZeroStep
                    ? 100
                    : idx === currentZeroStep && isTransitioning
                      ? loadingProgress
                      : 0;

                const badge = (
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-200 ${
                      completed || active
                        ? "bg-[#FF7A1A] text-white"
                        : "border border-[#27272A] bg-[#141418] text-[#A1A1AA]"
                    }`}
                  >
                    {completed ? (
                      <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m3.5 8.2 3 3L12.5 4.8" />
                      </svg>
                    ) : (
                      s.num
                    )}
                  </span>
                );

                const content = (
                  <>
                    {badge}
                    <span
                      className={`whitespace-nowrap text-[13px] font-medium transition-colors duration-200 ${
                        active || completed ? "text-[#F4F4F5]" : "text-[#A1A1AA]"
                      }`}
                    >
                      {s.label}
                    </span>
                  </>
                );

                return (
                  <li key={s.num} className="flex shrink-0 items-center">
                    {canJump ? (
                      <button
                        type="button"
                        onClick={() => setStep(s.num)}
                        className="flex items-center gap-2 rounded-md px-1 py-1 text-left transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A1A]/60"
                      >
                        {content}
                      </button>
                    ) : (
                      <div
                        aria-current={active ? "step" : undefined}
                        className="flex items-center gap-2 px-1 py-1"
                      >
                        {content}
                      </div>
                    )}
                    {idx < STEPS.length - 1 && (
                      <div
                        aria-hidden="true"
                        className="relative mx-2.5 h-[2px] w-12 shrink-0 overflow-hidden rounded-full bg-[#27272A] sm:mx-3.5 sm:w-14"
                      >
                        <motion.div
                          key={`connector-fill-${s.num}`}
                          initial={false}
                          animate={
                            isIndeterminate && !prefersReducedMotion
                              ? { width: ["15%", "82%", "15%"] }
                              : { width: `${isIndeterminate ? 50 : connectorProgress}%` }
                          }
                          transition={
                            isIndeterminate && !prefersReducedMotion
                              ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" }
                              : { duration: prefersReducedMotion ? 0 : 0.25, ease: "easeOut" }
                          }
                          style={{ left: 0, top: 0 }}
                          className="absolute left-0 top-0 h-full origin-left rounded-full bg-[#FF7A1A]"
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>

      {duplicateSkipNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-amber-500/30 bg-[#1C1C21]/95 px-4 py-3 text-sm text-[#F4F4F5] shadow-2xl backdrop-blur-md"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#FF7A1A]" aria-hidden="true" />
          <span className="flex-1 text-xs">{duplicateSkipNotice}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => {
              setDuplicateSkipNotice(null);
              if (duplicateNoticeTimerRef.current) {
                clearTimeout(duplicateNoticeTimerRef.current);
                duplicateNoticeTimerRef.current = null;
              }
            }}
            className="text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5]"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <span>{error}</span>
          {method === "google_sheets" && (
            <button
              type="button"
              onClick={() => {
                setMethod("csv");
                setError(null);
              }}
              className="rounded-lg border border-rose-500/30 bg-[#1C1C21] px-3 py-1 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
            >
              Switch to CSV Upload
            </button>
          )}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 1: UPLOAD FILE / SOURCE SELECTION
         ───────────────────────────────────────────────────────── */}
      {step === 1 && (
        <div className="space-y-4">
          <Card className="border-zinc-800/80 bg-[#121216]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-100">Step 1 · Choose Import Source</h2>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                <span>Expected columns:</span>
                {["Name", "Profile Link", "Followers", "City"].map((col) => (
                  <span
                    key={col}
                    className="rounded-md border border-zinc-800 bg-[#1A1A20] px-2 py-0.5 font-medium text-zinc-300"
                  >
                    {col}
                  </span>
                ))}
              </div>
            </div>
            <div className="mb-4 flex flex-wrap gap-2">
              {(
                [
                  ["csv", "CSV Upload"],
                  ["excel", "Excel (.xlsx / .xls)"],
                  ["google_sheets", "Google Sheets"],
                  ["urls", "Quick Import (Bulk URLs)"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setMethod(key);
                    setError(null);
                  }}
                  className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
                    method === key
                      ? "bg-[#F97316] text-white shadow-sm"
                      : "border border-zinc-800 bg-[#1A1A20] text-zinc-300 hover:border-zinc-700 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

          {(method === "csv" || method === "excel") && (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !isViewer) void handleFileParse(f);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border-[1.5px] border-dashed px-6 py-12 text-center transition ${
                  dragActive
                    ? "border-[#F97316] bg-[#F97316]/10 ring-2 ring-[#F97316]/25"
                    : "border-zinc-700/80 bg-[#1A1A20]/50 hover:border-[#F97316]/70 hover:bg-[#F97316]/[0.04]"
                }`}
              >
                <div
                  aria-hidden="true"
                  className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#22242A] text-[#F97316]"
                >
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </div>
                <p className="text-[15px] font-medium text-[#F4F4F5]">
                  Drag and drop your {method === "csv" ? "CSV" : "Excel (.xlsx / .xls)"} file here
                </p>
                <p className="mt-1.5 text-[13px] text-[#A1A1AA]">
                  Supported formats: .csv, .xlsx, .xls • Max {maxMbLabel} MB • Up to {maxRows.toLocaleString("en-IN")} rows
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={method === "csv" ? ".csv,.tsv,.txt" : ".xlsx,.xls"}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && !isViewer) void handleFileParse(f);
                  }}
                />
                <button
                  type="button"
                  disabled={busy || isViewer}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-5 rounded-full bg-[#F97316] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#EA580C] disabled:opacity-50"
                >
                  {busy ? "Parsing file…" : "Browse Files"}
                </button>
                {selectedFile && (
                  <div className="mt-4 inline-flex max-w-full items-center gap-2.5 rounded-full border border-[#2A2C33] bg-[#18191D] px-3.5 py-1.5 text-xs text-[#F4F4F5]">
                    <svg className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m3.5 8.2 3 3L12.5 4.8" />
                    </svg>
                    <span className="max-w-56 truncate font-medium">{selectedFile.name}</span>
                    <span className="shrink-0 tabular-nums text-[#A1A1AA]">
                      {selectedFile.size >= 1024 * 1024
                        ? `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`
                        : `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove selected file"
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      className="ml-0.5 rounded-full px-1.5 py-0.5 text-[#A1A1AA] transition hover:bg-white/10 hover:text-white"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              {uploadProgress > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-[#A1A1AA]">
                    <span>Uploading & parsing…</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#27272A]">
                    <div className="h-full bg-[#F97316] transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}

          {method === "google_sheets" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#27272A] bg-[#1C1C21]/70 p-3 text-xs text-[#A1A1AA]">
                {googleApiConfigured ? (
                  <span>Google Sheets credentials detected. You can import public/published sheets or authorized spreadsheets.</span>
                ) : (
                  <span>
                    <strong className="text-[#F4F4F5]">Google OAuth is not configured</strong> (optional <code>GOOGLE_SHEETS_API_KEY</code>). You can still import any{" "}
                    <strong className="text-[#F4F4F5]">published-to-web CSV</strong> or <strong className="text-[#F4F4F5]">Anyone with the link</strong> Google Sheet URL below, or download your sheet as CSV and upload it.
                  </span>
                )}
              </div>
              <Field
                label="Google Sheets URL"
                hint="Paste a https://docs.google.com/spreadsheets/d/... link (shared as 'Anyone with the link' or 'Publish to web → CSV')."
              >
                <input
                  type="url"
                  value={googleUrl}
                  onChange={(e) => setGoogleUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="h-10 w-full rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-sm text-[#F4F4F5] placeholder:text-[#A1A1AA]/60 focus:border-[#FF7A1A] focus:outline-none"
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <PendingButton pending={busy}
                  type="button"
                  disabled={isViewer || !googleUrl.trim()}
                  onClick={() => handleGoogleSheetParse()}
                  className={btnPrimary}
                >
                  Load Google Sheet
                </PendingButton>
                <button type="button" onClick={() => setMethod("csv")} className={btnSecondary}>
                  Use CSV Upload Instead
                </button>
              </div>
            </div>
          )}

          {method === "urls" && (
            <div className="space-y-4">
              <Field
                label="Bulk Social Media Profile URLs or Usernames (Quick Import)"
                hint="Paste one Instagram, YouTube, Facebook, or other profile URL/username per line. Thunder will never scrape private pages or fabricate missing follower/contact metrics."
              >
                <textarea
                  rows={8}
                  value={bulkUrlsText}
                  onChange={(e) => setBulkUrlsText(e.target.value)}
                  placeholder={"https://www.instagram.com/creator_one/\n@creator_two\nhttps://www.youtube.com/@techchannel\nhttps://www.facebook.com/foodpage"}
                  className="w-full rounded-lg border border-[#27272A] bg-[#1C1C21] p-3 text-sm text-[#F4F4F5] placeholder:text-[#A1A1AA]/60 focus:border-[#FF7A1A] focus:outline-none"
                />
              </Field>

              {bulkUrlPreview.length > 0 && (
                <div className="rounded-xl border border-[#27272A] bg-[#1C1C21]/60 p-3">
                  <div className="mb-2 flex flex-wrap gap-3 text-xs text-[#A1A1AA] tabular-nums">
                    <span>Lines: <strong className="text-[#F4F4F5]">{bulkUrlPreview.length}</strong></span>
                    <span>Valid: <strong className="text-emerald-400">{bulkUrlPreview.filter((x) => x.valid && !x.duplicateInPaste).length}</strong></span>
                    <span>Duplicates in paste: <strong className="text-amber-400">{bulkUrlPreview.filter((x) => x.duplicateInPaste).length}</strong></span>
                    <span>Invalid: <strong className="text-rose-400">{bulkUrlPreview.filter((x) => !x.valid).length}</strong></span>
                  </div>
                  <div className="max-h-48 overflow-y-auto text-xs [color-scheme:dark]">
                    <table className="w-full">
                      <thead className="border-b border-[#27272A] text-left text-[#A1A1AA]">
                        <tr><th className="py-1.5">Line</th><th>Platform</th><th>Normalized Handle / URL</th><th>Status</th></tr>
                      </thead>
                      <tbody className="divide-y divide-[#27272A]/70">
                        {bulkUrlPreview.slice(0, 50).map((item) => {
                          const media = !item.valid && item.platform === "instagram" ? extractInstagramMediaUrl(item.rawInput) : null;
                          return (
                            <tr key={item.lineNumber}>
                              <td className="py-1.5 tabular-nums text-[#A1A1AA]">#{item.lineNumber}</td>
                              <td className="py-1.5 font-medium text-[#F4F4F5]">{cap(item.platform)}</td>
                              <td className="max-w-xs truncate py-1.5 text-[#A1A1AA]">{item.canonicalUrl ?? media?.canonicalUrl ?? item.rawInput}</td>
                              <td className="py-1.5">
                                {media ? (
                                  <Badge tone="amber">Reel / Post link</Badge>
                                ) : !item.valid ? (
                                  <Badge tone="red">{item.error || "Invalid"}</Badge>
                                ) : item.duplicateInPaste ? (
                                  <Badge tone="zinc">Duplicate in paste</Badge>
                                ) : (
                                  <Badge tone="green">Ready</Badge>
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

              <div className="flex gap-2">
                <PendingButton pending={busy}
                  type="button"
                  disabled={isViewer || bulkUrlPreview.length === 0}
                  onClick={handleBulkUrlsContinue}
                  className={btnPrimary}
                >
                  Continue to Validate
                </PendingButton>
              </div>
            </div>
          )}
          </Card>

          {jobs.length > 0 && (
            <Card className="border-zinc-800/80 bg-[#121216]">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-zinc-100">Recent Imports</h3>
                  <span className="rounded-full border border-zinc-800 bg-[#1A1A20] px-2 py-0.5 text-[11px] tabular-nums text-zinc-300">
                    {jobs.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab("history")}
                  className="text-xs font-medium text-[#F97316] hover:underline"
                >
                  View all history →
                </button>
              </div>
              <div className="divide-y divide-zinc-800/70">
                {jobs.slice(0, 4).map((job) => (
                  <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-zinc-200">{job.file_name || "Untitled import"}</div>
                      <div className="text-[11px] text-zinc-400">
                        {job.campaign?.name || job.campaign_name || "No campaign"} · {job.created_by_email || "Workspace member"}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums text-zinc-300">
                      <span>{job.total_rows} rows</span>
                      <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-400">
                        +{job.created_count}
                      </span>
                      <span className="rounded-full border border-zinc-800 bg-[#1A1A20] px-2 py-0.5 text-[11px] capitalize text-zinc-300">
                        {job.status.replace(/_/g, " ")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 2: SMART COLUMN MAPPING
         ───────────────────────────────────────────────────────── */}
      {step === 2 && parseData && (
        <SmartMappingStep
          parseData={parseData}
          selectedFile={selectedFile}
          mapping={mapping}
          suggestions={suggestions}
          templates={templates}
          templateName={templateName}
          setTemplateName={setTemplateName}
          mappingFilter={mappingFilter}
          setMappingFilter={setMappingFilter}
          defaultCountry={defaultCountry}
          setDefaultCountry={setDefaultCountry}
          defaultCurrency={defaultCurrency}
          setDefaultCurrency={setDefaultCurrency}
          autoCategorize={autoCategorize}
          setAutoCategorize={setAutoCategorize}
          savingMapping={savingMapping}
          busy={busy}
          maxRows={maxRows}
          duplicateMappingConflicts={duplicateMappingConflicts}
          mappedTargetsColumns={mappedTargetsColumns}
          onFileParse={handleFileParse}
          onGoogleSheetParse={handleGoogleSheetParse}
          onApplyTemplate={applyTemplate}
          onSaveTemplate={() => startSavingMapping(handleSaveTemplate)}
          onAutoMap={() => {
            const next: ColumnMappingRecord = {};
            for (const s of suggestions) next[s.sourceColumn] = s.targetField;
            setMapping(next);
          }}
          onUpdateColumnMapping={updateColumnMapping}
          onBack={() => setStep(1)}
          onCancel={resetWizard}
          onContinue={() => runServerValidation()}
        />
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 3: VALIDATE DATA (PREVIEW DASHBOARD)
         ───────────────────────────────────────────────────────── */}
      {step === 3 && summary && (
        <div className="space-y-4 pb-24">
          <div className="grid grid-cols-2 divide-y divide-[#27272A] overflow-hidden rounded-xl border border-[#27272A] bg-[#141418] sm:grid-cols-4 sm:divide-x sm:divide-y-0 lg:grid-cols-7">
            {(
              [
                ["Total", summary.total, "text-[#F4F4F5]", "all"],
                ["New", summary.newCount, "text-emerald-400", "new"],
                ["Existing", summary.existingCount, "text-sky-400", "existing"],
                ["Dupes", summary.duplicateInFileCount, "text-[#A1A1AA]", "duplicate_in_file"],
                ["Potential", summary.potentialDuplicateCount, "text-amber-400", "potential_duplicate"],
                ["Invalid", summary.invalidCount, "text-rose-400", "invalid"],
                ["Ready", readyToImportCount, "text-[#FF7A1A]", "all"],
              ] as const
            ).map(([label, val, cls, filterKey]) => {
              const isActive = statusFilter === filterKey && (label !== "Ready" || statusFilter === "all");
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setStatusFilter(filterKey);
                    setPreviewPage(1);
                  }}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors ${
                    isActive
                      ? "bg-[#1C1C21] shadow-[inset_0_-2px_0_0_#FF7A1A]"
                      : "hover:bg-white/[0.03]"
                  }`}
                >
                  <span className="text-xs font-medium text-[#A1A1AA]">{label}</span>
                  <span className={`text-sm font-semibold tabular-nums ${cls}`}>{val}</span>
                </button>
              );
            })}
          </div>

          <Card
            className="border-[#27272A] bg-[#141418]"
            title="Step 3 · Validation & Preview"
            actions={
              <div className="flex items-center gap-2">
                {busy && <ThunderLoader variant="inline" logoSize={16} showProgress={false} showText={false} message="Validating records" />}
                <button type="button" onClick={openProtectionToast} className={btnSecondary}>
                  Protection info
                </button>
                {summary.invalidCount > 0 && (
                  <button type="button" onClick={downloadInvalidCsv} className={btnSecondary}>
                    Download Invalid Records ({summary.invalidCount})
                  </button>
                )}
              </div>
            }
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-3">
                <div className="relative w-full sm:w-56 md:w-64">
                  <svg
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <input
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setPreviewPage(1);
                    }}
                    placeholder="Search influencers…"
                    className="h-10 w-full rounded-lg border border-zinc-700/60 bg-zinc-900/60 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-[#FA7929] focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPreviewPage(1);
                  }}
                  className="h-10 w-auto min-w-[160px] max-w-[200px] rounded-lg border border-zinc-700/60 bg-zinc-900/60 px-3 text-sm text-zinc-100 focus:border-[#FA7929] focus:outline-none"
                >
                  <option value="all">All statuses</option>
                  <option value="new">New</option>
                  <option value="existing">Existing</option>
                  <option value="duplicate_in_file">Duplicate in file</option>
                  <option value="potential_duplicate">Potential duplicate</option>
                  <option value="requires_review">Needs review</option>
                  <option value="warning">Warning</option>
                  <option value="invalid">Invalid</option>
                  <option value="excluded">Excluded</option>
                </select>
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPreviewPage(1);
                  }}
                  className="h-10 w-auto min-w-[160px] max-w-[200px] rounded-lg border border-zinc-700/60 bg-zinc-900/60 px-3 text-sm text-zinc-100 focus:border-[#FA7929] focus:outline-none"
                >
                  <option value="all">All categories</option>
                  <option value="__unclassified">Unclassified</option>
                  {allCategories.map((c) => (
                    <option key={c} value={c}>{cap(c)}</option>
                  ))}
                </select>
              </div>

              {selectedRows.size > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs tabular-nums text-[#A1A1AA]">{selectedRows.size} selected</span>
                  <button
                    type="button"
                    onClick={() => toggleRowExclusion([...selectedRows], true)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
                  >
                    Exclude selected
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleRowExclusion([...selectedRows], false)}
                    className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600"
                  >
                    Include selected
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-white/10 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="w-8 px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label="Select all visible rows"
                        checked={pagedPreviewRows.length > 0 && pagedPreviewRows.every((r) => selectedRows.has(r.rowNumber))}
                        onChange={(e) => {
                          const next = new Set(selectedRows);
                          for (const r of pagedPreviewRows) {
                            if (e.target.checked) next.add(r.rowNumber);
                            else next.delete(r.rowNumber);
                          }
                          setSelectedRows(next);
                        }}
                      />
                    </th>
                    <th className="px-3 py-3">Row</th>
                    <th className="px-3 py-3">Influencer</th>
                    <th className="px-3 py-3">Followers &amp; Tier</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="min-w-[220px] px-3 py-3 whitespace-nowrap">Status &amp; Messages</th>
                    <th className="px-3 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {pagedPreviewRows.map((row) => {
                    const isWarning = Boolean(warningRows[row.rowNumber]);
                    const b = CLASSIFICATION_BADGE[isWarning ? "warning" : row.classification];
                    const name = row.normalized.name || "–";
                    const subline = [
                      row.normalized.city,
                      row.normalized.handle ? `@${row.normalized.handle}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    const hasMessages =
                      isWarning || row.errors.length > 0 || Boolean(row.matchReason) || row.warnings.length > 0;

                    return (
                      <tr
                        key={row.rowNumber}
                        className={`transition-colors hover:bg-white/[0.03] ${row.excluded ? "bg-white/[0.02] opacity-55" : ""}`}
                      >
                        <td className="px-3 py-3.5 align-middle">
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
                        <td className="px-3 py-3.5 align-middle text-xs tabular-nums text-zinc-400">#{row.rowNumber}</td>
                        <td className="px-3 py-3.5 align-middle">
                          <div className="flex items-center gap-3">
                            <ImportCreatorAvatar influencerId={row.matchedInfluencerId} name={name} />
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-zinc-100">{name}</div>
                              <div className="truncate text-xs text-zinc-400">
                                {subline || "No city or handle"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums text-zinc-100">
                              {row.normalized.followers !== null ? compact(row.normalized.followers) : "–"}
                            </span>
                            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
                              {cap(row.normalized.platform_tiers.overall)}
                            </span>
                          </div>
                          {row.normalized.youtube_subscribers !== null && (
                            <div className="mt-0.5 text-[11px] tabular-nums text-zinc-400">
                              YT: {compact(row.normalized.youtube_subscribers)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 align-middle text-xs">
                          <div className="flex flex-wrap gap-1">
                            {row.normalized.niche_tags.length > 0 ? (
                              row.normalized.niche_tags.map((c) => <Badge key={c}>{cap(c)}</Badge>)
                            ) : (
                              <span className="text-zinc-500">Unclassified</span>
                            )}
                          </div>
                        </td>
                        <td className="min-w-[220px] px-3 py-3.5 align-middle text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              title={
                                row.classification === "existing"
                                  ? "Already in Thunder — will be linked to this campaign."
                                  : row.classification === "new"
                                    ? "New creator — will be added to the database and linked to this campaign."
                                    : undefined
                              }
                            >
                              <Badge tone={b.tone}>{b.label}</Badge>
                            </span>
                            {row.excluded && <Badge tone="zinc">Excluded</Badge>}
                          </div>
                          {hasMessages ? (
                            <ul className="mt-1.5 space-y-1 leading-snug">
                              {row.errors.map((err, i) => (
                                <li key={`err-${i}`} className="text-red-400">
                                  {friendlyValidationMessage(err)}
                                </li>
                              ))}
                              {isWarning && row.duplicatePostMatch && (
                                <li className="text-amber-300">
                                  {friendlyValidationMessage(row.duplicatePostMatch.reason)}
                                  {row.classification === "duplicate_in_file" && " Sample posts will be grouped if both rows are included."}
                                </li>
                              )}
                              {!isWarning && row.matchReason && (
                                <li
                                  className={
                                    row.classification === "existing"
                                      ? "text-sky-300"
                                      : row.classification === "duplicate_in_file"
                                        ? "text-zinc-400"
                                        : "text-amber-300"
                                  }
                                >
                                  {friendlyValidationMessage(row.matchReason)}
                                </li>
                              )}
                              {row.warnings.map((warn, i) => (
                                <li key={`warn-${i}`} className="text-amber-300">
                                  {friendlyValidationMessage(warn)}
                                </li>
                              ))}
                            </ul>
                          ) : row.excluded ? (
                            <p className="mt-1.5 text-zinc-400">Excluded from this import</p>
                          ) : null}
                        </td>
                        <td className="px-3 py-3.5 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditRow(row)}
                              aria-label={`Edit row ${row.rowNumber}`}
                              title="Edit"
                              className="inline-flex size-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white"
                            >
                              <svg
                                className="h-3.5 w-3.5"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                              </svg>
                            </button>
                            {row.duplicatePostMatch && (
                              <button
                                type="button"
                                aria-pressed={isWarning}
                                onClick={() => toggleRowWarning(row)}
                                className="rounded-lg border border-[#ff5a1f]/30 px-2 py-1 text-xs font-medium text-amber-300 hover:bg-[#ff5a1f]/10 aria-pressed:bg-[#ff5a1f]/20"
                              >
                                Warning
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleRowExclusion([row.rowNumber], !row.excluded)}
                              aria-label={row.excluded ? `Include row ${row.rowNumber}` : `Exclude row ${row.rowNumber}`}
                              title={row.excluded ? "Include" : "Exclude"}
                              className={`inline-flex size-8 items-center justify-center rounded-lg border transition-colors ${
                                row.excluded
                                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                                  : "border-white/10 bg-white/5 text-zinc-300 hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-300"
                              }`}
                            >
                              {row.excluded ? (
                                <svg
                                  className="h-3.5 w-3.5"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M5 12h14" />
                                  <path d="M12 5v14" />
                                </svg>
                              ) : (
                                <svg
                                  className="h-3.5 w-3.5"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M18 6 6 18" />
                                  <path d="m6 6 12 12" />
                                </svg>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="mt-3 flex items-center justify-between text-xs text-[#A1A1AA]">
                <span className="tabular-nums">
                  Page {previewPage} of {totalPages} ({filteredPreviewRows.length} matching rows)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={previewPage <= 1}
                    onClick={() => setPreviewPage((p) => p - 1)}
                    className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1.5 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={previewPage >= totalPages}
                    onClick={() => setPreviewPage((p) => p + 1)}
                    className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1.5 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}

          </Card>

          <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-[#121216]/95 px-5 py-3.5 shadow-2xl backdrop-blur-md">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(method === "urls" ? 1 : 2)}
                className={btnSecondary}
              >
                Back
              </button>
              <button type="button" onClick={resetWizard} className={btnSecondary}>Cancel</button>
            </div>
            <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-3">
              <span className="text-xs text-zinc-400 tabular-nums">
                {readyToImportCount} Ready · {readyNewCount} New to DB · {readyExistingCount} Existing Linked
              </span>
              <button
                type="button"
                disabled={busy || !analyzedRows.some((row) => !row.excluded && row.classification !== "invalid")}
                onClick={handleContinueToConfirm}
                className={btnPrimary}
              >
                Continue to Confirm ({readyToImportCount} ready)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 4: REVIEW AND RESOLVE DUPLICATES
         ───────────────────────────────────────────────────────── */}
      {step === 4 && summary && (
        <div className="space-y-4">
          <Card title="Step 4 · Duplicate Handling Strategy">
            <div className="grid gap-4 md:grid-cols-3">
              {(
                [
                  {
                    value: "merge" as const,
                    title: "Merge missing information",
                    recommended: true,
                    desc: "Fill in blank fields on existing influencers while keeping current data safe.",
                  },
                  {
                    value: "update" as const,
                    title: "Update existing",
                    recommended: false,
                    desc: "Replace existing field values with new data from your file when a match is found.",
                  },
                  {
                    value: "skip" as const,
                    title: "Skip existing",
                    recommended: false,
                    desc: "Keep existing influencer profile unchanged, and add them to this campaign.",
                  },
                ]
              ).map((option) => {
                const selected = duplicateStrategy === option.value;
                return (
                  <label
                    key={option.value}
                    className={`flex h-full cursor-pointer flex-col rounded-2xl border p-5 transition ${
                      selected
                        ? "border-[#F97316] bg-[rgba(249,115,22,0.08)] shadow-[0_0_0_1px_rgba(249,115,22,0.2)]"
                        : "border-[#2A2C33] bg-[#141518] hover:border-[#3F424E]"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="duplicateStrategy"
                        checked={selected}
                        onChange={() => setDuplicateStrategy(option.value)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                          selected
                            ? "border-[#F97316] bg-[#F97316]"
                            : "border-[#3F424E] bg-[#18191D]"
                        }`}
                      >
                        {selected && <span className="h-1.5 w-1.5 rounded-full bg-[#09090B]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#F4F4F5]">{option.title}</span>
                          {option.recommended && (
                            <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                              Recommended
                            </span>
                          )}
                        </div>
                        <p className="mt-2.5 text-xs leading-relaxed text-[#A1A1AA]">{option.desc}</p>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </Card>

          <Card
            title={`Side-by-Side Duplicate Comparison (${duplicateConflictRows.length} matched / potential conflicts)`}
            actions={
              linkablePotentialRows.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={linkAllPotentialMatches}
                    className="rounded-lg border border-[#FF7A1A]/40 bg-[#FF7A1A]/15 px-3 py-1 text-xs font-medium text-[#FF7A1A] transition-colors hover:bg-[#FF7A1A]/25"
                  >
                    Link All ({linkablePotentialRows.length}) to Existing
                  </button>
                </div>
              ) : null
            }
          >
            {duplicateConflictRows.length === 0 ? (
              <p className="text-sm text-[#A1A1AA]">
                No existing database duplicates or conflicts detected for the active records.
              </p>
            ) : (
              <div className="space-y-4">
                {duplicateConflictRows.slice(0, reviewLimit).map((row) => {
                  const isPotentialDbMatch = row.classification === "potential_duplicate" && Boolean(row.matchedInfluencerId);
                  const isLinkedToExisting =
                    isPotentialDbMatch && confirmedMatches[row.rowNumber] === row.matchedInfluencerId;
                  const isConfirmedNew = row.classification === "potential_duplicate" && confirmedMatches[row.rowNumber] === "";
                  return (
                    <div key={row.rowNumber} className="rounded-xl border border-[#27272A] bg-[#141418] p-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-medium text-[#F4F4F5]">
                          Row #{row.rowNumber}: {row.normalized.name || "Unnamed"}{" "}
                          {row.normalized.handle ? <span className="text-[#A1A1AA]">@{row.normalized.handle}</span> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={isLinkedToExisting ? "green" : "amber"}>
                            {row.classification === "existing"
                              ? "Existing match"
                              : isLinkedToExisting
                                ? `Linked (${cap(duplicateStrategy)})`
                                : isConfirmedNew ? "Confirmed new" : "Pending review"}
                          </Badge>
                          {isPotentialDbMatch && (
                            <button
                              type="button"
                              disabled={isLinkedToExisting}
                              onClick={() => row.matchedInfluencerId && setPotentialRowMatch(row.rowNumber, row.matchedInfluencerId)}
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                                isLinkedToExisting
                                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                                  : "border-[#FF7A1A]/40 bg-[#FF7A1A]/15 text-[#FF7A1A] hover:bg-[#FF7A1A]/25"
                              }`}
                            >
                              {isLinkedToExisting ? "Linked to existing" : `Link & ${cap(duplicateStrategy)} Existing`}
                            </button>
                          )}
                          {row.classification === "potential_duplicate" && (
                            <button
                              type="button"
                              disabled={isConfirmedNew}
                              onClick={() => setPotentialRowMatch(row.rowNumber, "")}
                              className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs text-[#F4F4F5] transition-colors hover:border-zinc-600 disabled:opacity-50"
                            >
                              {isConfirmedNew ? "Confirmed new" : "Import as different influencer"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleRowExclusion([row.rowNumber], true)}
                            className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 py-1 text-xs text-[#A1A1AA] transition-colors hover:border-rose-500/30 hover:text-rose-300"
                          >
                            Exclude Row
                          </button>
                        </div>
                      </div>
                      {row.matchReason && <p className="mb-2 text-xs text-amber-300">{friendlyValidationMessage(row.matchReason)}</p>}
                      {row.comparisons.length > 0 && (
                        <table className="w-full text-xs">
                          <thead className="border-b border-[#27272A] text-left text-[#A1A1AA]">
                            <tr>
                              <th className="py-1.5 pr-2">Field</th>
                              <th className="py-1.5 pr-2">Existing in Thunder</th>
                              <th className="py-1.5">Incoming</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#27272A]/70">
                            {row.comparisons.map((c) => (
                              <tr key={c.field} className={c.conflicting ? "bg-amber-500/[0.06]" : ""}>
                                <td className="py-1.5 pr-2 font-medium text-[#A1A1AA]">{c.label}</td>
                                <td className="py-1.5 pr-2 text-[#A1A1AA]">{c.existingValue}</td>
                                <td className="py-1.5 font-medium text-[#F4F4F5]">{c.incomingValue}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  );
                })}
                {duplicateConflictRows.length > reviewLimit && (
                  <button type="button" className={btnSecondary} onClick={() => setReviewLimit((limit) => limit + 50)}>
                    Show more matches
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-[#27272A] pt-4">
              <div className="flex gap-2">
                <button type="button" onClick={() => setStep(3)} className={btnSecondary}>Back</button>
                <button type="button" onClick={resetWizard} className={btnSecondary}>Cancel</button>
              </div>
              <button type="button" disabled={busy} onClick={() => {
                if (excludedRows.size) void runServerValidation(undefined, undefined, undefined, undefined, 5);
                else setStep(5);
              }} className={btnPrimary}>
                Continue to Confirm
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 5: CONFIRM IMPORT
         ───────────────────────────────────────────────────────── */}
      {step === 5 && summary && parseData && (
        <Card title="Step 5 · Confirm Import">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-[#F4F4F5]">
            <strong className="font-semibold text-amber-300">Ready to import:</strong>{" "}
            Nothing has been added to Thunder yet. Click <strong>Confirm Import</strong> to add these influencers.
          </div>

          <div className="mt-5 rounded-xl border border-[#2A2C33] bg-[#141518] p-5">
            <div>
              <h3 className="text-base font-bold text-[#F4F4F5]">Create New Campaign</h3>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                Enter campaign details to create this campaign and link the imported influencers.
              </p>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-[#D4D4D8]">Campaign Name *</span>
                <input
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g. December South Creators"
                  className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18191D] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#71717A] outline-none focus:border-[#F97316]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#D4D4D8]">Brand *</span>
                <select
                  value={campaignBrandId}
                  onChange={(e) => setCampaignBrandId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18191D] px-3 py-2 text-sm text-[#F4F4F5] outline-none focus:border-[#F97316]"
                >
                  <option value="">Choose a brand</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#D4D4D8]">Start Date</span>
                <input
                  type="date"
                  value={campaignStartDate}
                  onChange={(e) => setCampaignStartDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18191D] px-3 py-2 text-sm text-[#F4F4F5] outline-none focus:border-[#F97316]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#D4D4D8]">End Date</span>
                <input
                  type="date"
                  value={campaignEndDate}
                  onChange={(e) => setCampaignEndDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18191D] px-3 py-2 text-sm text-[#F4F4F5] outline-none focus:border-[#F97316]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#D4D4D8]">POC</span>
                <select
                  value={campaignPocId}
                  onChange={(e) => setCampaignPocId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18191D] px-3 py-2 text-sm text-[#F4F4F5] outline-none focus:border-[#F97316]"
                >
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>{m.name}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#D4D4D8]">Notes / Objective</span>
                <input
                  value={campaignObjective}
                  onChange={(e) => setCampaignObjective(e.target.value)}
                  placeholder="e.g. Regional awareness campaign"
                  className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18191D] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#71717A] outline-none focus:border-[#F97316]"
                />
              </label>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#27272A] bg-[#141418]/80 p-4">
              <div className="text-xs font-medium text-[#A1A1AA]">File</div>
              <div className="mt-1.5 truncate text-base font-semibold text-[#F4F4F5]" title={parseData.fileName}>
                {parseData.fileName}
              </div>
            </div>
            <div className="rounded-xl border border-[#27272A] bg-[#141418]/80 p-4">
              <div className="text-xs font-medium text-[#A1A1AA]">Campaign</div>
              <div className="mt-1.5 truncate text-base font-semibold text-[#F4F4F5]">
                {campaignName.trim() || "Enter campaign name"}
              </div>
              <p className="mt-1 text-xs text-[#A1A1AA]">Will be created & listed on Campaigns</p>
            </div>
            <div className="rounded-xl border border-[#27272A] bg-[#141418]/80 p-4">
              <div className="text-xs font-medium text-[#A1A1AA]">New Influencers to Add</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[#4ADE80]">
                {
                  analyzedRows.filter(
                    (r) =>
                      !r.excluded &&
                      (r.classification === "new" ||
                        r.classification === "requires_review" ||
                        (r.classification === "potential_duplicate" &&
                          confirmedMatches[r.rowNumber] === "")),
                  ).length
                }
              </div>
            </div>
            <div className="rounded-xl border border-[#27272A] bg-[#141418]/80 p-4">
              <div className="text-xs font-medium text-[#A1A1AA]">Existing Influencers Linked to Campaign</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[#F4F4F5]">
                {
                  analyzedRows.filter(
                    (r) =>
                      !r.excluded &&
                      (r.classification === "existing" ||
                        (r.classification === "potential_duplicate" && Boolean(r.matchedInfluencerId))),
                  ).length
                }
              </div>
              <p className="mt-1 text-xs text-[#A1A1AA]">Existing profiles preserved & attached to this campaign</p>
            </div>
          </div>

          {linkedWarningCount > 0 && (
            <p className="mt-3 text-xs text-amber-300">
              Included sample post notes are saved together with their matching creator rows.
            </p>
          )}
          {pendingDuplicateCount > 0 && (
            <p className="mt-3 text-xs text-amber-300">
              {pendingDuplicateCount} {pendingDuplicateCount === 1 ? "duplicate row" : "duplicate rows"} will be skipped automatically.
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#27272A] pt-5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStep(3)}
                className="rounded-full border border-[#3F3F46] bg-[#1F2026] px-4 py-2 text-sm font-medium text-[#F4F4F5] transition hover:border-[#52525B] hover:bg-[#27272F] disabled:opacity-50"
              >
                Back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={resetWizard}
                className="rounded-full border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-300 transition hover:bg-red-500/20 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
            <PendingButton
              pending={busy}
              type="button"
              disabled={isViewer}
              onClick={handleConfirmImport}
              className="rounded-full bg-[#FA7929] px-6 py-2.5 text-sm font-semibold text-[#09090B] shadow-md transition hover:bg-[#fb8c47] disabled:opacity-50"
            >
              Confirm Import
            </PendingButton>
          </div>
        </Card>
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 6: IMPORT RESULTS
         ───────────────────────────────────────────────────────── */}
      {step === 6 && execResult && (
        <Card title="Step 6 · Import Results">
          {execResult.campaign && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-[#F4F4F5]">
              <div>
                <span className="font-semibold text-[#4ADE80]">
                  {execResult.campaign.mode === "new" ? "Campaign created:" : "Campaign updated:"}
                </span>{" "}
                <strong>{execResult.campaign.name}</strong> ({execResult.campaign.linkedCount}{" "}
                {execResult.campaign.linkedCount === 1 ? "influencer" : "influencers"} linked)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/campaigns/${execResult.campaign.id}`}
                  className="rounded-full bg-[#F97316] px-4 py-1.5 text-xs font-semibold text-[#09090B] transition hover:bg-[#fb8c47]"
                >
                  View Campaign →
                </Link>
                <Link
                  href="/campaigns"
                  className="rounded-full border border-[#3F3F46] bg-[#18191D] px-4 py-1.5 text-xs font-medium text-[#F4F4F5] transition hover:border-[#52525B]"
                >
                  All Campaigns
                </Link>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ["Processed", execResult.totalProcessed, "text-[#F4F4F5]"],
              ["Created", execResult.created, "text-emerald-400"],
              ["Updated", execResult.updated, "text-sky-400"],
              ["Merged", execResult.merged, "text-sky-400"],
              ["Skipped", execResult.skipped, "text-[#A1A1AA]"],
              ["Failed", execResult.failed, "text-rose-400"],
              ["Duration", `${(execResult.durationMs / 1000).toFixed(2)}s`, "text-[#F4F4F5]"],
            ].map(([label, val, cls]) => (
              <div key={String(label)} className="rounded-xl border border-[#27272A] bg-[#141418] p-3">
                <div className="text-xs text-[#A1A1AA]">{label}</div>
                <div className={`mt-1 text-xl font-semibold tabular-nums ${cls}`}>{val}</div>
              </div>
            ))}
          </div>

          {execResult.failedRows.length > 0 && (
            <div role="alert" className="mt-4 rounded-xl border border-[#991B1B] bg-[rgba(239,68,68,0.12)] p-4">
              <div className="mb-2 text-xs font-semibold text-[#FCA5A5]">Failed Records ({execResult.failedRows.length})</div>
              <ul className="max-h-48 space-y-1 overflow-y-auto text-xs text-[#FCA5A5]">
                {execResult.failedRows.map((fr) => (
                  <li key={fr.rowNumber}>
                    Row #{fr.rowNumber} ({fr.name || fr.handle || "Unnamed"}): {friendlyValidationMessage(fr.reason)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/influencers" className={btnPrimary}>
              View Imported Influencers
            </Link>
            {execResult.failed > 0 && (
              <a href={`/api/imports/jobs/${execResult.jobId}?download=failed`} className={btnSecondary}>
                Download Failed Records
              </a>
            )}
            <a href={`/api/imports/jobs/${execResult.jobId}?download=all`} className={btnSecondary}>
              Download Import Report
            </a>
            <button type="button" onClick={resetWizard} className={btnSecondary}>
              Import Another File
            </button>
          </div>
        </Card>
      )}

      {/* Inline Row Editor Modal */}
      {editingRow && parseData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setEditingRow(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#27272A] bg-[#141418] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#27272A] px-5 py-4">
              <h3 className="text-base font-semibold text-[#F4F4F5]">Edit Row #{editingRow.rowNumber}</h3>
              <button type="button" onClick={() => setEditingRow(null)} className={btnSecondary}>Close</button>
            </div>
            <div className="grid gap-3 overflow-y-auto p-5 sm:grid-cols-2 [color-scheme:dark]">
              {parseData.parsed.headers.map((h) => (
                <Field key={h} label={h}>
                  <input
                    value={editDraft[h] ?? ""}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, [h]: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-sm text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                  />
                </Field>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#27272A] px-5 py-3">
              <button type="button" onClick={() => setEditingRow(null)} className={btnSecondary}>Cancel</button>
              <button type="button" onClick={saveEditedRow} className={btnPrimary}>Save & Re-validate</button>
            </div>
          </div>
        </div>
      )}

      {/* Import History */}
      </>
      )}

      {workspaceTab === "history" && (
        <ImportHistory
          jobs={jobs}
          currentUserId={currentUserId}
          userRole={userRole}
          onRefresh={refreshJobs}
        />
      )}
    </div>
  );
}
