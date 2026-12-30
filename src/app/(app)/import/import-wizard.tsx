"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { CountryCode } from "libphonenumber-js";
import { extractInstagramMediaUrl } from "@/lib/import/cleaner";
import { buildCsvDocument } from "@/lib/import/parser";
import { parseBulkSocialUrls } from "@/lib/import/url-importer";
import { isCustomFieldTarget, type ColumnMappingTarget } from "@/lib/import/mapper";
import { ImportHistory } from "./import-history";
import { IconAlertTriangle, IconDownload, IconShield } from "./components/import-icons";
import { ImportStepper, type WizardStep } from "./components/import-stepper";
import { StepUpload } from "./components/step-upload";
import { StepMapColumns } from "./components/step-map-columns";
import { StepReviewValidate } from "./components/step-review-validate";
import { StepConfirmImport } from "./components/step-confirm-import";
import type {
  AnalyzedImportRow,
  ColumnMappingRecord,
  ColumnMappingSuggestion,
  DuplicateStrategy,
  ExecuteApiResponse,
  ImportAnalysisSummary,
  ImportCampaignOption,
  ImportDestinationMode,
  ImportJobItem,
  ImportSourceType,
  MappingTemplateItem,
  ParseApiResponse,
} from "./types";

export function ImportWizard({
  initialTemplates,
  initialJobs,
  brands = [],
  campaigns = [],
  preselectedCampaignId,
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
  campaigns?: ImportCampaignOption[];
  preselectedCampaignId?: string;
  members?: { user_id: string; name: string }[];
  currentUserId: string;
  userRole: string;
  googleApiConfigured: boolean;
  maxFileBytes: number;
  maxRows: number;
}) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();

  const [workspaceTab, setWorkspaceTab] = useState<"new" | "history">("new");
  const [step, setStep] = useState<WizardStep>(1);
  const [method, setMethod] = useState<ImportSourceType>("csv");

  // Step 1 state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [googleUrl, setGoogleUrl] = useState("");
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [savingMapping, startSavingMapping] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Step 2 state
  const [parseData, setParseData] = useState<ParseApiResponse | null>(null);
  const [mapping, setMapping] = useState<ColumnMappingRecord>({});
  const [suggestions, setSuggestions] = useState<ColumnMappingSuggestion[]>([]);
  const [templates, setTemplates] = useState<MappingTemplateItem[]>(initialTemplates);
  const [templateName, setTemplateName] = useState("");
  const [defaultCountry, setDefaultCountry] = useState<CountryCode>("IN");
  const [defaultCurrency, setDefaultCurrency] = useState<string>("INR");
  const [autoCategorize, setAutoCategorize] = useState(true);
  const [enrichmentRequired, setEnrichmentRequired] = useState(false);

  // Step 3 state
  const [previewRows, setPreviewRows] = useState<AnalyzedImportRow[] | null>(null);
  const [excludedRows, setExcludedRows] = useState<Set<number>>(new Set());
  const [warningRows, setWarningRows] = useState<Record<number, string>>({});
  const [rowOverrides, setRowOverrides] = useState<Record<number, Record<string, string>>>({});
  const [editingRow, setEditingRow] = useState<AnalyzedImportRow | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>("merge");
  const [confirmedMatches, setConfirmedMatches] = useState<Record<number, string>>({});

  // Step 4 & Results state
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [execResult, setExecResult] = useState<ExecuteApiResponse | null>(null);
  const [jobs, setJobs] = useState<ImportJobItem[]>(initialJobs);
  const [destinationMode, setDestinationMode] = useState<ImportDestinationMode>(
    preselectedCampaignId ? "existing" : "new",
  );
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    preselectedCampaignId ?? campaigns[0]?.id ?? "",
  );
  const [campaignName, setCampaignName] = useState("");
  const [campaignBrandId, setCampaignBrandId] = useState(brands[0]?.id ?? "");
  const [campaignStartDate, setCampaignStartDate] = useState("");
  const [campaignEndDate, setCampaignEndDate] = useState("");
  const [campaignPocId, setCampaignPocId] = useState(currentUserId);
  const [campaignObjective, setCampaignObjective] = useState("");

  // Toasts
  const [duplicateSkipNotice, setDuplicateSkipNotice] = useState<string | null>(null);
  const duplicateNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [protectionToastOpen, setProtectionToastOpen] = useState(false);
  const [protectionToastKey, setProtectionToastKey] = useState(0);

  useEffect(() => {
    return () => {
      if (duplicateNoticeTimerRef.current) clearTimeout(duplicateNoticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!protectionToastOpen) return;
    const timer = setTimeout(() => setProtectionToastOpen(false), 5000);
    return () => clearTimeout(timer);
  }, [protectionToastOpen, protectionToastKey]);

  function openProtectionToast() {
    setProtectionToastKey((k) => k + 1);
    setProtectionToastOpen(true);
  }

  function showDuplicateNotice(text: string) {
    if (duplicateNoticeTimerRef.current) clearTimeout(duplicateNoticeTimerRef.current);
    setDuplicateSkipNotice(text);
    duplicateNoticeTimerRef.current = setTimeout(() => {
      setDuplicateSkipNotice(null);
      duplicateNoticeTimerRef.current = null;
    }, 5000);
  }

  const isViewer = userRole === "viewer";

  async function refreshJobs() {
    try {
      const res = await fetch("/api/imports/jobs", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setJobs(data.jobs ?? []);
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
    setConfirmedMatches({});
    setRowOverrides({});
    setEditingRow(null);
    setExecResult(null);
    setError(null);
    setUploadProgress(0);
    setEnrichmentRequired(false);
    setDestinationMode(preselectedCampaignId ? "existing" : "new");
    setSelectedCampaignId(preselectedCampaignId ?? campaigns[0]?.id ?? "");
    setCampaignName("");
    setCampaignBrandId(brands[0]?.id ?? "");
    setCampaignStartDate("");
    setCampaignEndDate("");
    setCampaignPocId(currentUserId);
    setCampaignObjective("");
    setDuplicateSkipNotice(null);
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

      setUploadProgress(65);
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
      if (media) base.SamplePost = media.canonicalUrl;
      else if (item.platform === "instagram") base.Instagram = item.canonicalUrl ?? item.rawInput;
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
    await runServerValidation(rows, urlMapping, {}, true, 3);
  }

  async function runServerValidation(
    rowsInput?: Record<string, string>[],
    mappingInput?: ColumnMappingRecord,
    overridesInput?: Record<number, Record<string, string>>,
    forceEnrichment?: boolean,
    nextStep: WizardStep = 3,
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
      setWarningRows((prev) =>
        Object.fromEntries(
          rows.flatMap((row) => {
            const url = row.duplicatePostMatch?.url;
            return url && prev[row.rowNumber] === url ? [[row.rowNumber, url]] : [];
          }),
        ),
      );
      setConfirmedMatches((prev) => {
        const next: Record<number, string> = {};
        for (const r of rows) {
          if (r.classification !== "potential_duplicate") continue;
          const previous = previousRows.get(r.rowNumber);
          const samePotentialMatch =
            previous?.matchReason === r.matchReason &&
            JSON.stringify(previous?.normalized) === JSON.stringify(r.normalized);
          if (
            (prev[r.rowNumber] === "" && samePotentialMatch) ||
            (r.matchedInfluencerId && prev[r.rowNumber] === r.matchedInfluencerId)
          ) {
            next[r.rowNumber] = prev[r.rowNumber];
          }
        }
        return next;
      });

      if (nextStep === 3) {
        const hasExistingMatches = rows.some(
          (r) =>
            r.classification === "existing" ||
            r.classification === "potential_duplicate" ||
            r.classification === "duplicate_in_file",
        );
        if (hasExistingMatches) openProtectionToast();
        else setProtectionToastOpen(false);
      }
      setStep(nextStep);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not validate records.");
    } finally {
      setBusy(false);
    }
  }

  const analyzedRows = useMemo(
    () => (previewRows ?? []).map((row) => ({ ...row, excluded: excludedRows.has(row.rowNumber) })),
    [previewRows, excludedRows],
  );

  const summary = useMemo<ImportAnalysisSummary | null>(() => {
    if (!previewRows) return null;
    let newCount = 0;
    let existingCount = 0;
    let duplicateInFileCount = 0;
    let potentialDuplicateCount = 0;
    let invalidCount = 0;
    let requiresReviewCount = 0;
    let readyToImportCount = 0;

    for (const r of analyzedRows) {
      if (r.classification === "new") newCount++;
      else if (r.classification === "existing") existingCount++;
      else if (r.classification === "duplicate_in_file") duplicateInFileCount++;
      else if (r.classification === "potential_duplicate") potentialDuplicateCount++;
      else if (r.classification === "invalid") invalidCount++;
      else if (r.classification === "requires_review") requiresReviewCount++;

      if (
        !r.excluded &&
        r.errors.length === 0 &&
        r.classification !== "invalid" &&
        r.classification !== "duplicate_in_file" &&
        (r.classification !== "potential_duplicate" ||
          confirmedMatches[r.rowNumber] === "" ||
          confirmedMatches[r.rowNumber] === r.matchedInfluencerId)
      ) {
        readyToImportCount++;
      }
    }

    return {
      total: analyzedRows.length,
      newCount,
      existingCount,
      duplicateInFileCount,
      potentialDuplicateCount,
      invalidCount,
      requiresReviewCount,
      readyToImportCount,
    };
  }, [previewRows, analyzedRows, confirmedMatches]);

  const linkedWarningCount = analyzedRows.filter(
    (row) => !row.excluded && row.classification === "duplicate_in_file" && warningRows[row.rowNumber],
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

  const duplicateRows = analyzedRows.filter(
    (row) =>
      row.classification === "existing" ||
      row.classification === "duplicate_in_file" ||
      row.classification === "potential_duplicate" ||
      row.isDuplicate === true ||
      row.duplicateOfRow != null ||
      Boolean(row.duplicatePostMatch || row.matchedInfluencerId || row.matchedInfluencerName || row.matchReason),
  );
  const remainingDuplicateRows = duplicateRows.filter((row) => !row.excluded);

  function updateColumnMapping(sourceColumn: string, nextField: ColumnMappingTarget) {
    setMapping((prev) => ({ ...prev, [sourceColumn]: nextField }));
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
    const used = new Set<string>();
    for (const h of parseData.parsed.headers) {
      const candidate = tpl.mapping[h] ?? null;
      if (candidate && isCustomFieldTarget(candidate)) {
        next[h] = candidate;
      } else if (candidate && !used.has(candidate)) {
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
      for (const n of rowNumbers) {
        if (exclude) next.add(n);
        else next.delete(n);
      }
      return next;
    });
    setIdempotencyKey(crypto.randomUUID());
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
  }

  async function saveEditedRow() {
    if (!editingRow) return;
    const nextOverrides = { ...rowOverrides, [editingRow.rowNumber]: editDraft };
    setRowOverrides(nextOverrides);
    setEditingRow(null);
    await runServerValidation(undefined, undefined, nextOverrides, undefined, 3);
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

  function handleContinueToConfirm() {
    const existingLinkableCount = analyzedRows.filter(
      (r) => !r.excluded && r.classification === "existing" && Boolean(r.matchedInfluencerId),
    ).length;

    if (readyToImportCount === 0 && existingLinkableCount === 0) {
      showDuplicateNotice("No valid creators were found to import or link — review the highlighted rows first.");
      return;
    }

    const duplicateRowNumbers = remainingDuplicateRows
      .filter((row) => row.classification !== "existing")
      .map((row) => row.rowNumber);
    const nextExcluded = new Set(excludedRows);
    for (const n of duplicateRowNumbers) nextExcluded.add(n);
    if (duplicateRowNumbers.length > 0) toggleRowExclusion(duplicateRowNumbers, true);

    if (duplicateRowNumbers.length > 0) {
      showDuplicateNotice(
        `${duplicateRowNumbers.length} duplicate ${duplicateRowNumbers.length === 1 ? "row was" : "rows were"} skipped to protect existing profiles.`,
      );
    }

    if (nextExcluded.size > 0) {
      void runServerValidation(undefined, undefined, undefined, undefined, 4, [...nextExcluded]);
    } else {
      setStep(4);
    }
  }

  async function handleConfirmImport() {
    if (!parseData || busy) return;
    if (destinationMode === "new") {
      if (!campaignName.trim()) {
        setError("Enter a campaign name before confirming the import.");
        return;
      }
      if (!campaignBrandId) {
        setError("Select a brand for the new campaign.");
        return;
      }
    } else if (destinationMode === "existing" && !selectedCampaignId) {
      setError("Select an existing campaign to link these creators to.");
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const campaignAssignment =
        destinationMode === "none"
          ? { mode: "none" as const }
          : destinationMode === "existing"
            ? { mode: "existing" as const, campaignId: selectedCampaignId }
            : {
                mode: "new" as const,
                name: campaignName.trim(),
                brand_id: campaignBrandId,
                start_date: campaignStartDate || null,
                end_date: campaignEndDate || null,
                poc_id: campaignPocId || currentUserId,
                objective: campaignObjective.trim() || null,
              };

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
          campaignAssignment,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import execution failed");
      setExecResult(data);
      await refreshJobs();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import execution failed.");
    } finally {
      setBusy(false);
    }
  }

  const transition = prefersReducedMotion ? { duration: 0 } : { duration: 0.18, ease: "easeOut" as const };

  return (
    <div className="space-y-6 bg-[#0C0C0F] text-[#F4F4F5] overflow-x-clip">
      {/* Protection Toast */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {protectionToastOpen && (
              <motion.div
                key={protectionToastKey}
                role="status"
                aria-live="polite"
                initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={transition}
                className="fixed top-20 right-6 z-50 max-w-md overflow-hidden rounded-xl border border-[#27272A] bg-[#141418]/95 text-xs text-[#F4F4F5] shadow-2xl backdrop-blur-md"
              >
                <div className="flex items-start gap-3 px-4 py-3">
                  <IconShield className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                  <p className="min-w-0 flex-1 leading-relaxed text-[#A1A1AA]">
                    <strong className="font-semibold text-[#F4F4F5]">Existing profiles are protected:</strong>{" "}
                    Matching creators won&apos;t be duplicated — they&apos;ll be handled according to your duplicate rules.
                  </p>
                  <button
                    type="button"
                    onClick={() => setProtectionToastOpen(false)}
                    aria-label="Close protection notice"
                    className="shrink-0 rounded px-1 text-sm text-[#A1A1AA] hover:text-[#F4F4F5]"
                  >
                    ×
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      {/* Duplicate Skip Toast */}
      {duplicateSkipNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-[#27272A] bg-[#141418] px-4 py-3 text-xs text-[#F4F4F5] shadow-2xl"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#FF7A1A]" aria-hidden="true" />
          <span className="flex-1 text-[#A1A1AA]">{duplicateSkipNotice}</span>
          <button
            type="button"
            onClick={() => setDuplicateSkipNotice(null)}
            className="text-xs font-medium text-[#F4F4F5] hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Page Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#F4F4F5] sm:text-[28px]">
            Import Influencers
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Upload spreadsheets, map columns, validate duplicates, and link creators to campaigns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/imports/template?format=csv"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#141418] px-3 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600 hover:bg-[#1C1C21]"
          >
            <IconDownload className="h-3.5 w-3.5 text-[#A1A1AA]" />
            CSV Template
          </a>
          <a
            href="/api/imports/template?format=xlsx"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#141418] px-3 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600 hover:bg-[#1C1C21]"
          >
            <IconDownload className="h-3.5 w-3.5 text-[#A1A1AA]" />
            Excel Template
          </a>
        </div>
      </header>

      {/* Workspace Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-[#27272A]">
        <button
          type="button"
          onClick={() => setWorkspaceTab("new")}
          className={`relative px-3.5 py-2.5 text-sm font-medium transition-colors ${
            workspaceTab === "new" ? "text-[#F4F4F5]" : "text-[#A1A1AA] hover:text-[#F4F4F5]"
          }`}
        >
          New Import
          {workspaceTab === "new" && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#FF7A1A]" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceTab("history")}
          className={`relative inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
            workspaceTab === "history" ? "text-[#F4F4F5]" : "text-[#A1A1AA] hover:text-[#F4F4F5]"
          }`}
        >
          <span>Import History</span>
          <span className="rounded-md bg-[#1C1C21] px-1.5 py-0.5 text-[11px] tabular-nums text-[#A1A1AA]">
            {jobs.length}
          </span>
          {workspaceTab === "history" && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#FF7A1A]" aria-hidden="true" />
          )}
        </button>
      </div>

      {isViewer && (
        <div className="flex items-center gap-2.5 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#F59E0B]">
          <IconAlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Your workspace role is <strong>Viewer</strong>. You can inspect import history, but uploading or modifying records is restricted.
          </span>
        </div>
      )}

      {workspaceTab === "new" && (
        <div className="space-y-5">
          <ImportStepper
            currentStep={step}
            isCompleted={Boolean(execResult)}
            skipMapStep={method === "urls"}
            disabled={busy}
            onSelectStep={(s) => setStep(s)}
          />

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#EF4444]"
            >
              <span>{error}</span>
              {method === "google_sheets" && (
                <button
                  type="button"
                  onClick={() => {
                    setMethod("csv");
                    setError(null);
                  }}
                  className="rounded-lg border border-[#EF4444]/30 bg-[#141418] px-3 py-1 text-xs font-medium text-[#F4F4F5] hover:bg-[#1C1C21]"
                >
                  Switch to CSV
                </button>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={`${step}-${execResult ? "done" : "active"}`}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={transition}
            >
              {step === 1 && (
                <StepUpload
                  method={method}
                  onMethodChange={(m) => {
                    setMethod(m);
                    setError(null);
                  }}
                  selectedFile={selectedFile}
                  onFileSelected={(f) => void handleFileParse(f)}
                  onRemoveFile={() => {
                    setSelectedFile(null);
                    setParseData(null);
                    setUploadProgress(0);
                  }}
                  parsedRowCount={parseData?.parsed.rows.length ?? null}
                  parsedColCount={parseData?.parsed.headers.length ?? null}
                  googleUrl={googleUrl}
                  onGoogleUrlChange={setGoogleUrl}
                  onGoogleSheetLoad={() => void handleGoogleSheetParse()}
                  googleApiConfigured={googleApiConfigured}
                  bulkUrlsText={bulkUrlsText}
                  onBulkUrlsTextChange={setBulkUrlsText}
                  onBulkUrlsContinue={() => void handleBulkUrlsContinue()}
                  uploadProgress={uploadProgress}
                  busy={busy}
                  isViewer={isViewer}
                  maxFileBytes={maxFileBytes}
                  maxRows={maxRows}
                  recentJobs={jobs}
                  onOpenHistory={() => setWorkspaceTab("history")}
                />
              )}

              {step === 2 && parseData && (
                <StepMapColumns
                  parseData={parseData}
                  mapping={mapping}
                  suggestions={suggestions}
                  templates={templates}
                  templateName={templateName}
                  onTemplateNameChange={setTemplateName}
                  onSaveTemplate={() => startSavingMapping(handleSaveTemplate)}
                  savingMapping={savingMapping}
                  onApplyTemplate={applyTemplate}
                  onUpdateMapping={updateColumnMapping}
                  onAutoMap={() => {
                    const next: ColumnMappingRecord = {};
                    for (const s of suggestions) next[s.sourceColumn] = s.targetField;
                    setMapping(next);
                  }}
                  defaultCountry={defaultCountry}
                  onDefaultCountryChange={setDefaultCountry}
                  defaultCurrency={defaultCurrency}
                  onDefaultCurrencyChange={setDefaultCurrency}
                  autoCategorize={autoCategorize}
                  onAutoCategorizeChange={setAutoCategorize}
                  onReparseSheetOrHeader={(opts) => {
                    if (parseData.sourceType === "google_sheets") void handleGoogleSheetParse(opts.headerRow);
                    else if (selectedFile) void handleFileParse(selectedFile, opts);
                  }}
                  maxRows={maxRows}
                  busy={busy}
                  onBack={() => setStep(1)}
                  onCancel={resetWizard}
                  onContinue={() => void runServerValidation(undefined, undefined, undefined, undefined, 3)}
                />
              )}

              {step === 3 && summary && (
                <StepReviewValidate
                  analyzedRows={analyzedRows}
                  summary={summary}
                  readyToImportCount={readyToImportCount}
                  readyNewCount={readyNewCount}
                  readyExistingCount={readyExistingCount}
                  warningRows={warningRows}
                  confirmedMatches={confirmedMatches}
                  duplicateStrategy={duplicateStrategy}
                  onDuplicateStrategyChange={(s) => {
                    setDuplicateStrategy(s);
                    setIdempotencyKey(crypto.randomUUID());
                  }}
                  onSetPotentialRowMatch={(rowNum, existingId) => {
                    setConfirmedMatches((prev) => ({ ...prev, [rowNum]: existingId }));
                    setIdempotencyKey(crypto.randomUUID());
                  }}
                  onLinkAllPotentialMatches={() => {
                    setConfirmedMatches((prev) => {
                      const next = { ...prev };
                      for (const r of analyzedRows) {
                        if (!r.excluded && r.classification === "potential_duplicate" && r.matchedInfluencerId) {
                          next[r.rowNumber] = r.matchedInfluencerId;
                        }
                      }
                      return next;
                    });
                    setIdempotencyKey(crypto.randomUUID());
                  }}
                  onToggleRowExclusion={toggleRowExclusion}
                  onToggleRowWarning={toggleRowWarning}
                  onEditRow={(row) => {
                    setEditingRow(row);
                    setEditDraft({ ...row.raw });
                  }}
                  onDownloadInvalidCsv={downloadInvalidCsv}
                  onOpenProtectionToast={openProtectionToast}
                  busy={busy}
                  onBack={() => setStep(method === "urls" ? 1 : 2)}
                  onCancel={resetWizard}
                  onContinue={handleContinueToConfirm}
                />
              )}

              {step === 4 && summary && parseData && (
                <StepConfirmImport
                  parseData={parseData}
                  destinationMode={destinationMode}
                  onDestinationModeChange={setDestinationMode}
                  brands={brands}
                  campaigns={campaigns}
                  members={members}
                  campaignName={campaignName}
                  onCampaignNameChange={setCampaignName}
                  campaignBrandId={campaignBrandId}
                  onCampaignBrandIdChange={setCampaignBrandId}
                  campaignStartDate={campaignStartDate}
                  onCampaignStartDateChange={setCampaignStartDate}
                  campaignEndDate={campaignEndDate}
                  onCampaignEndDateChange={setCampaignEndDate}
                  campaignPocId={campaignPocId}
                  onCampaignPocIdChange={setCampaignPocId}
                  campaignObjective={campaignObjective}
                  onCampaignObjectiveChange={setCampaignObjective}
                  selectedCampaignId={selectedCampaignId}
                  onSelectedCampaignIdChange={setSelectedCampaignId}
                  duplicateStrategy={duplicateStrategy}
                  totalSelected={readyToImportCount}
                  newProfilesCount={readyNewCount}
                  existingProfilesCount={readyExistingCount}
                  skippedCount={excludedRows.size + remainingDuplicateRows.filter((r) => r.classification === "duplicate_in_file").length}
                  unresolvedErrorsCount={analyzedRows.filter((r) => !r.excluded && r.classification === "invalid").length}
                  busy={busy}
                  isViewer={isViewer}
                  execResult={execResult}
                  onBack={() => setStep(3)}
                  onCancel={resetWizard}
                  onConfirmImport={() => void handleConfirmImport()}
                  onResetWizard={resetWizard}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}

      {workspaceTab === "history" && (
        <ImportHistory
          jobs={jobs}
          currentUserId={currentUserId}
          userRole={userRole}
          onRefresh={refreshJobs}
        />
      )}

      {/* Dark-themed Inline Row Editor Modal */}
      {editingRow && parseData && typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setEditingRow(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-row-title"
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#27272A] bg-[#141418] shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-[#27272A] px-5 py-4">
                <div>
                  <h3 id="edit-row-title" className="text-base font-semibold text-[#F4F4F5]">
                    Edit Row #{editingRow.rowNumber}
                  </h3>
                  <p className="text-xs text-[#A1A1AA]">
                    Update values and re-run validation for this creator.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5]"
                >
                  Close
                </button>
              </div>
              <div className="grid gap-3.5 overflow-y-auto p-5 sm:grid-cols-2 [color-scheme:dark]">
                {parseData.parsed.headers.map((h) => (
                  <label key={h} className="block">
                    <span className="text-xs font-medium text-[#A1A1AA]">{h}</span>
                    <input
                      value={editDraft[h] ?? ""}
                      onChange={(e) => setEditDraft((prev) => ({ ...prev, [h]: e.target.value }))}
                      className="mt-1 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                    />
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-2 border-t border-[#27272A] px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-4 text-xs font-medium text-[#F4F4F5] hover:border-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void saveEditedRow()}
                  className="inline-flex h-9 items-center rounded-lg bg-[#FF7A1A] px-4 text-xs font-semibold text-[#0C0C0F] hover:brightness-110"
                >
                  Save &amp; Re-validate
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
