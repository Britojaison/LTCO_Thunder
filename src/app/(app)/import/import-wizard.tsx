"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { ThunderLoader } from "@/components/ui/thunder-loader";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { CountryCode } from "libphonenumber-js";
import { Badge, btnPrimary, btnSecondary, Card, Field, inputCls } from "@/components/ui";
import { THUNDER_FIELDS, type ThunderFieldGroup } from "@/lib/import/fields";
import { friendlyValidationMessage } from "@/lib/import/friendly-messages";
import { extractInstagramMediaUrl } from "@/lib/import/cleaner";
import { buildCsvDocument } from "@/lib/import/parser";
import { parseBulkSocialUrls } from "@/lib/import/url-importer";
import { cap, compact } from "@/lib/format";
import { ImportHistory } from "./import-history";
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

const DEAL_COLUMN_PATTERN = /^(client[_\s]?price|cost[_\s]?to[_\s]?client|client[_\s]?fee|client[_\s]?budget|budget|payout|creator[_\s]?fee|creator[_\s]?payout|reel[_\s]?rate|cost|fee|payment[_\s]?status|product)$/i;

const FIELD_GROUPS: ThunderFieldGroup[] = [
  "Identity & Social",
  "Contact",
  "Metrics",
  "Profile & Location",
  "Pricing",
  "Management & Meta",
];

type PreviewStatus = AnalyzedImportRow["classification"] | "warning";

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [importMode, setImportMode] = useState<"campaign" | "influencers">("campaign");
  const [method, setMethod] = useState<ImportSourceType>("csv");

  // Step 1 state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [googleUrl, setGoogleUrl] = useState("");
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [savingMapping, startSavingMapping] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Parsed & mapping state (Step 2)
  const [parseData, setParseData] = useState<ParseApiResponse | null>(null);
  const [mapping, setMapping] = useState<ColumnMappingRecord>({});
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

  useEffect(() => {
    return () => {
      if (duplicateNoticeTimerRef.current) {
        clearTimeout(duplicateNoticeTimerRef.current);
      }
    };
  }, []);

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
      if (nextStep === 3) setReviewLimit(50);
      setStep(nextStep);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not validate records.");
    } finally {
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

  const activeMappingCount = Object.values(mapping).filter(Boolean).length;

  return (
    <div className="space-y-6 overflow-x-clip">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#18191c]">Import Campaign</h1>
          <p className="mt-1 text-sm text-[#6b7280]">Upload a campaign sheet to create a campaign, link influencers, and map deal financials.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/api/imports/template?format=csv" className={btnSecondary}>
            Download Sample CSV
          </a>
          <a href="/api/imports/template?format=xlsx" className={btnSecondary}>
            Download Sample Excel
          </a>
        </div>
      </div>

      {isViewer && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your workspace role is <strong>Viewer</strong>. You can review import history, but importing or modifying influencer records is restricted.
        </div>
      )}

      {/* Multi-step Progress Stepper */}
      <nav aria-label="Import progress" className="glass-card px-4 py-3.5">
        <ol className="flex items-center overflow-x-auto">
          {STEPS.map((s, idx) => {
            const active = step === s.num;
            const completed = step > s.num;
            const canJump =
              completed &&
              step < 6 &&
              !busy &&
              !(method === "urls" && s.num === 2);
            const connectorFilled = completed;

            const badge = (
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition ${
                  completed || active
                    ? "bg-[#F97316] text-white shadow-xs"
                    : "border border-[#3F3F46] bg-[#18181B] text-[#A1A1AA]"
                }`}
              >
                {completed ? (
                  <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
                  className={`whitespace-nowrap text-xs ${
                    active
                      ? "font-bold text-white"
                      : completed
                        ? "font-semibold text-[#F4F4F5]"
                        : "font-medium text-[#A1A1AA]"
                  }`}
                >
                  {s.label}
                </span>
              </>
            );

            const pillCls = `flex shrink-0 items-center gap-2 rounded-full px-2.5 py-1.5 transition ${
              active
                ? "border border-[#F97316] bg-[#1E1B18] shadow-xs"
                : completed
                  ? "hover:bg-white/[0.06]"
                  : ""
            }`;

            return (
              <li key={s.num} className="flex flex-1 items-center last:flex-none">
                {canJump ? (
                  <button
                    type="button"
                    onClick={() => setStep(s.num)}
                    className={`${pillCls} cursor-pointer text-left`}
                  >
                    {content}
                  </button>
                ) : (
                  <div
                    aria-current={active ? "step" : undefined}
                    className={pillCls}
                  >
                    {content}
                  </div>
                )}
                {idx < STEPS.length - 1 && (
                  <div
                    aria-hidden="true"
                    className={`h-[2px] min-w-4 flex-1 mx-2 rounded-full transition-colors ${
                      connectorFilled ? "bg-[#F97316]" : "bg-[#27272A]"
                    }`}
                  />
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
          className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-2.5 rounded-2xl border border-amber-200 bg-white/95 px-4 py-3 text-sm text-amber-950 shadow-lg backdrop-blur-md"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#ff5a1f]" aria-hidden="true" />
          <span className="flex-1">{duplicateSkipNotice}</span>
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
            className="text-xs font-medium text-amber-800 hover:text-amber-950"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          {method === "google_sheets" && (
            <button
              type="button"
              onClick={() => {
                setMethod("csv");
                setError(null);
              }}
              className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-100"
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
        <Card title="Step 1 · Choose Import Source">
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
                    ? "bg-[#f97316] text-white shadow-sm"
                    : "border border-[#e5e7eb] bg-white text-zinc-700 hover:bg-zinc-50"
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
                    ? "border-[#F97316] bg-[rgba(249,115,22,0.06)]"
                    : "border-[#3F424E] bg-[#141518] hover:border-[#F97316] hover:bg-[rgba(249,115,22,0.06)]"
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
              <div className="rounded-xl border border-zinc-200 bg-[#fafbfc] p-3 text-xs text-zinc-600">
                {googleApiConfigured ? (
                  <span>Google Sheets credentials detected. You can import public/published sheets or authorized spreadsheets.</span>
                ) : (
                  <span>
                    <strong>Google OAuth is not configured</strong> (optional <code>GOOGLE_SHEETS_API_KEY</code>). You can still import any{" "}
                    <strong>published-to-web CSV</strong> or <strong>Anyone with the link</strong> Google Sheet URL below, or download your sheet as CSV and upload it.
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
                  className={inputCls}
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
                  className={inputCls}
                />
              </Field>

              {bulkUrlPreview.length > 0 && (
                <div className="rounded-xl border border-[#eceef2] bg-[#fafbfc] p-3">
                  <div className="mb-2 flex flex-wrap gap-3 text-xs text-zinc-600">
                    <span>Lines: <strong>{bulkUrlPreview.length}</strong></span>
                    <span>Valid: <strong className="text-emerald-700">{bulkUrlPreview.filter((x) => x.valid && !x.duplicateInPaste).length}</strong></span>
                    <span>Duplicates in paste: <strong className="text-amber-700">{bulkUrlPreview.filter((x) => x.duplicateInPaste).length}</strong></span>
                    <span>Invalid: <strong className="text-red-600">{bulkUrlPreview.filter((x) => !x.valid).length}</strong></span>
                  </div>
                  <div className="max-h-48 overflow-y-auto text-xs">
                    <table className="w-full">
                      <thead className="text-left text-zinc-500">
                        <tr><th className="py-1">Line</th><th>Platform</th><th>Normalized Handle / URL</th><th>Status</th></tr>
                      </thead>
                      <tbody>
                        {bulkUrlPreview.slice(0, 50).map((item) => {
                          const media = !item.valid && item.platform === "instagram" ? extractInstagramMediaUrl(item.rawInput) : null;
                          return (
                            <tr key={item.lineNumber} className="border-t border-zinc-100">
                              <td className="py-1 text-zinc-400">#{item.lineNumber}</td>
                              <td className="py-1 font-medium">{cap(item.platform)}</td>
                              <td className="py-1 truncate max-w-xs">{item.canonicalUrl ?? media?.canonicalUrl ?? item.rawInput}</td>
                              <td className="py-1">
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
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 2: MAP COLUMNS
         ───────────────────────────────────────────────────────── */}
      {step === 2 && parseData && (
        <div className="space-y-4">
          <details className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <summary className="cursor-pointer select-none text-sm font-medium text-zinc-200">
              Advanced Settings (Worksheet, Header Row, Country, Currency &amp; Templates)
            </summary>
            <div className="mt-4">
              <Card title="Worksheet, Header Row & Import Defaults">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {parseData.parsed.sheetNames.length > 1 && (
                <Field label="Excel Worksheet">
                  <select
                    value={parseData.parsed.selectedSheet}
                    onChange={(e) => selectedFile && handleFileParse(selectedFile, { sheetName: e.target.value })}
                    className={inputCls}
                  >
                    {parseData.parsed.sheetNames.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </Field>
              )}

              <Field
                label="Header Row"
                hint={`Auto-detected row ${parseData.parsed.detectedHeaderRow + 1}`}
              >
                <select
                  value={parseData.parsed.headerRow}
                  onChange={(e) => {
                    const nextRow = Number(e.target.value);
                    if (parseData.sourceType === "google_sheets") void handleGoogleSheetParse(nextRow);
                    else if (selectedFile) void handleFileParse(selectedFile, { sheetName: parseData.parsed.selectedSheet, headerRow: nextRow });
                  }}
                  className={inputCls}
                >
                  {Array.from({ length: Math.min(10, Math.max(1, parseData.parsed.rawPreviewRows.length)) }, (_, i) => (
                    <option key={i} value={i}>Row {i + 1}</option>
                  ))}
                </select>
              </Field>

              <Field label="Default Phone Country">
                <select
                  value={defaultCountry}
                  onChange={(e) => setDefaultCountry(e.target.value as CountryCode)}
                  className={inputCls}
                >
                  <option value="IN">India (+91)</option>
                  <option value="US">United States (+1)</option>
                  <option value="GB">United Kingdom (+44)</option>
                  <option value="AE">UAE (+971)</option>
                  <option value="SG">Singapore (+65)</option>
                </select>
              </Field>

              <Field label="Default Pricing Currency">
                <select
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value)}
                  className={inputCls}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="">None (only when explicit in cell)</option>
                </select>
              </Field>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-3">
              <label className="flex items-center gap-2 text-sm text-zinc-700">
                <input
                  type="checkbox"
                  checked={autoCategorize}
                  onChange={(e) => setAutoCategorize(e.target.checked)}
                />
                Auto-categorise unclassified influencers from bio/tags using rule-based keyword dictionary
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {templates.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => e.target.value && applyTemplate(e.target.value)}
                    className={`${inputCls} w-auto`}
                  >
                    <option value="">Load saved mapping template…</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                )}
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="New template name…"
                  className={`${inputCls} w-44`}
                />
                <PendingButton type="button" pending={savingMapping} onClick={() => startSavingMapping(handleSaveTemplate)} className={btnSecondary}>
                  Save Mapping
                </PendingButton>
              </div>
            </div>
          </Card>
            </div>
          </details>

          <Card
            title={`Column Mapping (${activeMappingCount} of ${parseData.parsed.headers.length} columns mapped · ${parseData.parsed.rows.length} rows)`}
          >
            {parseData.parsed.truncated && (
              <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                File contains {parseData.parsed.totalRowsBeforeLimit.toLocaleString("en-IN")} rows; bounded to the first {maxRows.toLocaleString("en-IN")} rows.
              </p>
            )}

            {duplicateMappingConflicts.length > 0 && (
              <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Each destination field can only be mapped once. Resolve duplicate assignments before continuing:{" "}
                {duplicateMappingConflicts
                  .map(
                    (c) =>
                      `${THUNDER_FIELDS.find((f) => f.key === c.field)?.label ?? c.field} (${c.columns.join(", ")})`,
                  )
                  .join("; ")}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-[#e5e7eb] text-left text-xs font-medium text-slate-500">
                  <tr>
                    <th className="p-2">Spreadsheet Column</th>
                    <th className="p-2">Sample Values</th>
                    <th className="p-2">Suggested Thunder Field</th>
                    <th className="p-2">Confidence</th>
                    <th className="p-2">Destination Field</th>
                  </tr>
                </thead>
                <tbody>
                  {parseData.parsed.headers.map((header) => {
                    const sug = suggestions.find((s) => s.sourceColumn === header);
                    const currentTarget = mapping[header] ?? null;
                    const confidencePct = sug ? Math.round(sug.confidence * 100) : 0;
                    return (
                      <tr key={header} className="border-b border-zinc-100 last:border-0">
                        <td className="p-2 font-medium text-zinc-900">{header}</td>
                        <td className="p-2 text-xs text-zinc-500 max-w-xs truncate">
                          {sug?.sampleValues.length ? sug.sampleValues.join(" · ") : "–"}
                        </td>
                        <td className="p-2 text-xs">
                          {sug?.targetField ? (
                            <span className="text-zinc-700">{THUNDER_FIELDS.find((f) => f.key === sug.targetField)?.label}</span>
                          ) : DEAL_COLUMN_PATTERN.test(header.trim()) ? (
                            <Badge tone="blue">Used for Campaign Deal</Badge>
                          ) : (
                            <span className="text-zinc-400">Unmapped</span>
                          )}
                          {sug?.needsReview && (
                            <span className="ml-2"><Badge tone="amber">Review</Badge></span>
                          )}
                        </td>
                        <td className="p-2">
                          {sug && sug.confidence > 0 ? (
                            <Badge tone={sug.confidence >= 0.85 ? "green" : sug.confidence >= 0.7 ? "amber" : "zinc"}>
                              {confidencePct}%
                            </Badge>
                          ) : (
                            <span className="text-xs text-zinc-400">–</span>
                          )}
                        </td>
                        <td className="p-2">
                          <select
                            value={currentTarget ?? ""}
                            onChange={(e) => updateColumnMapping(header, (e.target.value || null) as ColumnMappingRecord[string])}
                            className={inputCls}
                          >
                            <option value="">Ignore column</option>
                            <option value="__custom__">Save as Custom Field</option>
                            <optgroup label="Campaign Deal">
                              <option value="__deal_client_price__">Client Price (Deal)</option>
                              <option value="__deal_payout__">Payout (Deal)</option>
                              <option value="__deal_product__">Product (Deal)</option>
                              <option value="__deal_payment_status__">Payment Status (Deal)</option>
                            </optgroup>
                            {FIELD_GROUPS.map((group) => (
                              <optgroup key={group} label={group}>
                                {THUNDER_FIELDS.filter((f) => f.group === group).map((f) => {
                                  const claimedByOther = (mappedTargetsColumns.get(f.key) ?? []).filter((c) => c !== header);
                                  const isTakenElsewhere = claimedByOther.length > 0;
                                  return (
                                    <option key={f.key} value={f.key} disabled={isTakenElsewhere}>
                                      {f.label}{isTakenElsewhere ? ` (mapped to ${claimedByOther.join(", ")})` : ""}
                                    </option>
                                  );
                                })}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-wrap justify-between gap-2">
              <div className="flex gap-2">
                <button type="button" onClick={() => setStep(1)} className={btnSecondary}>Back</button>
                <button type="button" onClick={resetWizard} className={btnSecondary}>Cancel</button>
              </div>
              <PendingButton pending={busy}
                type="button"
                disabled={activeMappingCount === 0 || duplicateMappingConflicts.length > 0}
                onClick={() => runServerValidation()}
                className={btnPrimary}
              >
                Continue to Validate
              </PendingButton>
            </div>
          </Card>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────
          STEP 3: VALIDATE DATA (PREVIEW DASHBOARD)
         ───────────────────────────────────────────────────────── */}
      {step === 3 && summary && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ["Total", summary.total, "text-zinc-900"],
              ["New", summary.newCount, "text-emerald-700"],
              ["Existing", summary.existingCount, "text-amber-700"],
              ["In-File Dupes", summary.duplicateInFileCount, "text-zinc-600"],
              ["Potential Dupes", summary.potentialDuplicateCount, "text-amber-700"],
              ["Invalid", summary.invalidCount, "text-red-600"],
              ["Ready", readyToImportCount, "text-[#ff5a1f]"],
            ].map(([label, val, cls]) => (
              <div key={String(label)} className="glass-card p-3">
                <div className="text-xs text-zinc-500">{label}</div>
                <div className={`mt-1 text-xl font-semibold tabular-nums ${cls}`}>{val}</div>
              </div>
            ))}
          </div>

          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-950"
          >
            <svg
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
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
            <div>
              <span className="font-semibold">Existing profiles are protected:</span>{" "}
              Rows that match an existing creator or repeat within this file will be skipped rather than creating duplicate profiles.
              {duplicateCount > 0 && " Duplicate rows will be skipped automatically when you continue."}
            </div>
          </div>

          <Card
            title="Step 3 · Validation & Preview"
            actions={
              <div className="flex items-center gap-2">
                {busy && <ThunderLoader variant="inline" logoSize={16} showProgress={false} showText={false} message="Validating records" />}
                {summary.invalidCount > 0 && (
                  <button type="button" onClick={downloadInvalidCsv} className={btnSecondary}>
                    Download Invalid Records ({summary.invalidCount})
                  </button>
                )}
              </div>
            }
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPreviewPage(1);
                  }}
                  placeholder="Search name, @handle, email, city…"
                  className={`${inputCls} w-60`}
                />
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPreviewPage(1);
                  }}
                  className={`${inputCls} w-auto`}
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
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPreviewPage(1);
                  }}
                  className={`${inputCls} w-auto`}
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
                  <span className="text-xs text-zinc-600">{selectedRows.size} selected</span>
                  <button
                    type="button"
                    onClick={() => toggleRowExclusion([...selectedRows], true)}
                    className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    Exclude selected
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleRowExclusion([...selectedRows], false)}
                    className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    Include selected
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-[#e5e7eb] text-left text-xs font-medium text-slate-500">
                  <tr>
                    <th className="w-8 p-2">
                      <input
                        type="checkbox"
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
                    <th className="p-2">Row</th>
                    <th className="p-2">Influencer</th>
                    <th className="p-2">Socials</th>
                    <th className="p-2 text-right">Followers</th>
                    <th className="p-2">Category & Tier</th>
                    <th className="min-w-[220px] p-2 whitespace-nowrap">Status & Messages</th>
                    <th className="p-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedPreviewRows.map((row) => {
                    const isWarning = Boolean(warningRows[row.rowNumber]);
                    const b = CLASSIFICATION_BADGE[isWarning ? "warning" : row.classification];
                    const hasMessages =
                      isWarning || row.errors.length > 0 || Boolean(row.matchReason) || row.warnings.length > 0;
                    return (
                      <tr
                        key={row.rowNumber}
                        className={`border-b border-zinc-100 last:border-0 ${row.excluded ? "opacity-60 bg-zinc-50" : ""}`}
                      >
                        <td className="p-2 align-top">
                          <input
                            type="checkbox"
                            checked={selectedRows.has(row.rowNumber)}
                            onChange={(e) => {
                              const next = new Set(selectedRows);
                              if (e.target.checked) next.add(row.rowNumber);
                              else next.delete(row.rowNumber);
                              setSelectedRows(next);
                            }}
                          />
                        </td>
                        <td className="p-2 align-top text-xs tabular-nums text-zinc-500">#{row.rowNumber}</td>
                        <td className="p-2 align-top">
                          <div className="font-medium text-zinc-900">{row.normalized.name || "–"}</div>
                          <div className="text-xs text-zinc-500">
                            {[row.normalized.email, row.normalized.phone, row.normalized.city].filter(Boolean).join(" · ") || "No contact/city"}
                          </div>
                        </td>
                        <td className="p-2 align-top text-xs text-zinc-600">
                          {row.normalized.handle && <div>IG: @{row.normalized.handle}</div>}
                          {row.normalized.youtube_channel_url && <div className="truncate max-w-44">YT: {row.normalized.youtube_channel_url}</div>}
                          {row.normalized.facebook_profile_url && <div className="truncate max-w-44">FB: {row.normalized.facebook_profile_url}</div>}
                          {row.normalized.other_profiles
                            .filter((op) => Boolean(op.url))
                            .map((op, i) => (
                              <div key={`${op.url}-${i}`} className="truncate max-w-48" title={op.url}>
                                {op.platform === "instagram_post" ? "IG Post" : cap(op.platform)}: {op.url.replace(/^https?:\/\/(www\.)?/, "")}
                              </div>
                            ))}
                          {!row.normalized.handle &&
                            !row.normalized.youtube_channel_url &&
                            !row.normalized.facebook_profile_url &&
                            row.normalized.other_profiles.every((op) => !op.url) && <span className="text-zinc-400">–</span>}
                        </td>
                        <td className="p-2 align-top text-right tabular-nums text-xs">
                          <div>{row.normalized.followers !== null ? compact(row.normalized.followers) : "–"}</div>
                          {row.normalized.youtube_subscribers !== null && (
                            <div className="text-zinc-500">YT: {compact(row.normalized.youtube_subscribers)}</div>
                          )}
                        </td>
                        <td className="p-2 align-top text-xs">
                          <div className="flex flex-wrap gap-1">
                            {row.normalized.niche_tags.length > 0 ? (
                              row.normalized.niche_tags.map((c) => <Badge key={c}>{cap(c)}</Badge>)
                            ) : (
                              <span className="text-zinc-400">Unclassified</span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] text-zinc-500">
                            Tier: {cap(row.normalized.platform_tiers.overall)}
                            {row.normalized.auto_categorized ? " · auto-categorised" : ""}
                          </div>
                        </td>
                        <td className="min-w-[220px] p-2 align-top text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={b.tone}>{b.label}</Badge>
                            {row.excluded && <Badge tone="zinc">Excluded</Badge>}
                          </div>
                          {hasMessages ? (
                            <ul className="mt-1.5 space-y-1 leading-snug">
                              {row.errors.map((err, i) => (
                                <li key={`err-${i}`} className="text-red-600">
                                  {friendlyValidationMessage(err)}
                                </li>
                              ))}
                              {isWarning && row.duplicatePostMatch && (
                                <li className="text-amber-800">{friendlyValidationMessage(row.duplicatePostMatch.reason)}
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
                          ) : row.classification === "new" ? (
                            <p className="mt-1.5 text-[#34D399]">New creator — will be added to the database and linked to this campaign.</p>
                          ) : row.classification === "existing" ? (
                            <p className="mt-1.5 text-sky-300">Already in Thunder — will be linked to this campaign.</p>
                          ) : row.classification === "duplicate_in_file" ||
                            row.classification === "potential_duplicate" ? (
                            <p className="mt-1.5 text-amber-300">Matches an existing creator — will be skipped automatically.</p>
                          ) : null}
                        </td>
                        <td className="p-2 align-top text-right whitespace-nowrap">
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => openEditRow(row)}
                              className="rounded-lg border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                            >
                              Edit
                            </button>
                            {row.duplicatePostMatch && (
                              <button
                                type="button"
                                aria-pressed={isWarning}
                                onClick={() => toggleRowWarning(row)}
                                className="rounded-lg border border-[#ff5a1f]/30 px-2 py-1 text-xs font-medium text-[#9a3412] hover:bg-[#ff5a1f]/10 aria-pressed:bg-[#ff5a1f]/15"
                              >
                                Warning
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleRowExclusion([row.rowNumber], !row.excluded)}
                              className="rounded-lg border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                            >
                              {row.excluded ? "Include" : "Exclude"}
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
              <div className="mt-3 flex items-center justify-between text-xs text-zinc-600">
                <span>
                  Page {previewPage} of {totalPages} ({filteredPreviewRows.length} matching rows)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={previewPage <= 1}
                    onClick={() => setPreviewPage((p) => p - 1)}
                    className={btnSecondary}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={previewPage >= totalPages}
                    onClick={() => setPreviewPage((p) => p + 1)}
                    className={btnSecondary}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-zinc-100 pt-4">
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
                <span className="text-xs text-[#A1A1AA] tabular-nums">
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
          </Card>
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
                    className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-medium text-[#ff5a1f] hover:bg-orange-100"
                  >
                    Link All ({linkablePotentialRows.length}) to Existing
                  </button>
                </div>
              ) : null
            }
          >
            {duplicateConflictRows.length === 0 ? (
              <p className="text-sm text-zinc-500">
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
                    <div key={row.rowNumber} className="rounded-xl border border-[#eceef2] p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-medium text-zinc-900">
                          Row #{row.rowNumber}: {row.normalized.name || "Unnamed"}{" "}
                          {row.normalized.handle ? <span className="text-zinc-500">@{row.normalized.handle}</span> : null}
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
                            <>
                              <button
                                type="button"
                                disabled={isLinkedToExisting}
                                onClick={() => row.matchedInfluencerId && setPotentialRowMatch(row.rowNumber, row.matchedInfluencerId)}
                                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                                  isLinkedToExisting
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                    : "border-orange-200 bg-orange-50 text-[#ff5a1f] hover:bg-orange-100"
                                }`}
                              >
                                {isLinkedToExisting ? "Linked to existing" : `Link & ${cap(duplicateStrategy)} Existing`}
                              </button>
                            </>
                          )}
                          {row.classification === "potential_duplicate" && (
                            <button type="button" disabled={isConfirmedNew} onClick={() => setPotentialRowMatch(row.rowNumber, "")}
                              className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50">
                              {isConfirmedNew ? "Confirmed new" : "Import as different influencer"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleRowExclusion([row.rowNumber], true)}
                            className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50"
                          >
                            Exclude Row
                          </button>
                        </div>
                      </div>
                      {row.matchReason && <p className="mb-2 text-xs text-amber-800">{friendlyValidationMessage(row.matchReason)}</p>}
                      {row.comparisons.length > 0 && (
                        <table className="w-full text-xs">
                          <thead className="border-b border-zinc-200 text-left text-zinc-500">
                            <tr>
                              <th className="py-1 pr-2">Field</th>
                              <th className="py-1 pr-2">Existing in Thunder</th>
                              <th className="py-1">Incoming</th>
                            </tr>
                          </thead>
                          <tbody>
                            {row.comparisons.map((c) => (
                              <tr key={c.field} className={`border-b border-zinc-100 last:border-0 ${c.conflicting ? "bg-amber-50/60" : ""}`}>
                                <td className="py-1 pr-2 font-medium text-zinc-700">{c.label}</td>
                                <td className="py-1 pr-2 text-zinc-600">{c.existingValue}</td>
                                <td className="py-1 text-zinc-900 font-medium">{c.incomingValue}</td>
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

            <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-zinc-100 pt-4">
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
              ["Processed", execResult.totalProcessed, "text-zinc-900"],
              ["Created", execResult.created, "text-emerald-700"],
              ["Updated", execResult.updated, "text-blue-700"],
              ["Merged", execResult.merged, "text-blue-700"],
              ["Skipped", execResult.skipped, "text-zinc-600"],
              ["Failed", execResult.failed, "text-red-600"],
              ["Duration", `${(execResult.durationMs / 1000).toFixed(2)}s`, "text-zinc-700"],
            ].map(([label, val, cls]) => (
              <div key={String(label)} className="rounded-2xl border border-[#eceef2] bg-[#fafbfc] p-3">
                <div className="text-xs text-zinc-500">{label}</div>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-[#eceef2] bg-white shadow-xl flex flex-col">
            <div className="flex items-center justify-between border-b border-[#eceef2] px-5 py-4">
              <h3 className="text-base font-semibold text-zinc-900">Edit Row #{editingRow.rowNumber}</h3>
              <button type="button" onClick={() => setEditingRow(null)} className={btnSecondary}>Close</button>
            </div>
            <div className="grid gap-3 overflow-y-auto p-5 sm:grid-cols-2">
              {parseData.parsed.headers.map((h) => (
                <Field key={h} label={h}>
                  <input
                    value={editDraft[h] ?? ""}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, [h]: e.target.value }))}
                    className={inputCls}
                  />
                </Field>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#eceef2] px-5 py-3">
              <button type="button" onClick={() => setEditingRow(null)} className={btnSecondary}>Cancel</button>
              <button type="button" onClick={saveEditedRow} className={btnPrimary}>Save & Re-validate</button>
            </div>
          </div>
        </div>
      )}

      {/* Import History */}
      <ImportHistory
        jobs={jobs}
        currentUserId={currentUserId}
        userRole={userRole}
        onRefresh={refreshJobs}
      />
    </div>
  );
}
