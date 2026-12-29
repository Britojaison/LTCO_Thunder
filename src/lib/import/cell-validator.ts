import type { CountryCode } from "libphonenumber-js";
import {
  cleanText,
  extractInstagramMediaUrl,
  normalizeBoolean,
  normalizeEmail,
  normalizeFacebookUrl,
  normalizeFormats,
  normalizeGender,
  normalizeInstagramInput,
  normalizeManagerContact,
  normalizePercentage,
  normalizePhone,
  normalizePrice,
  normalizeYouTubeUrl,
  parseAbbreviatedCount,
  parseAnySocialInput,
  validateLocationText,
} from "./cleaner";
import { UNIFIED_DESTINATION_MAP } from "./destination-registry";
import { normalizeEmailStatus } from "./email-status";
import { computeRowFinancials, parseFinancialCell } from "./financial-calc";
import { isCustomFieldTarget, type ColumnMappingRecord, type ColumnMappingTarget } from "./mapper";
import { validatePaymentAndInvoice } from "./payment-status";

export interface MappedCellIssue {
  rowNumber: number;
  column: string;
  destinationField: string;
  destinationLabel: string;
  value: string;
  reason: string;
  severity: "error" | "warning";
}

export interface ColumnValidationSummary {
  errorCount: number;
  warningCount: number;
  issues: MappedCellIssue[];
}

export interface DatasetCellValidationResult {
  issuesByColumn: Record<string, ColumnValidationSummary>;
  allIssues: MappedCellIssue[];
  totalErrors: number;
  totalWarnings: number;
  invalidRowNumbers: number[];
}

function destinationLabelFor(target: ColumnMappingTarget): string {
  if (!target) return "Ignored";
  if (isCustomFieldTarget(target)) {
    return target.startsWith("__custom__:") ? target.slice("__custom__:".length) : "Custom Field";
  }
  return UNIFIED_DESTINATION_MAP.get(target)?.label ?? String(target);
}

/**
 * Validates a single raw cell value against its currently selected destination mapping.
 * Preserves the raw value and never silently converts invalid values to null/0/false.
 */
export function validateCellAgainstDestination(
  rawValue: string,
  target: ColumnMappingTarget,
  options?: { defaultCountry?: CountryCode; defaultCurrency?: string | null },
): { severity: "error" | "warning"; reason: string } | null {
  if (!target) return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null; // Optional cells may be empty; required checks happen at row level

  const defaultCountry = options?.defaultCountry ?? "IN";
  const defaultCurrency = options?.defaultCurrency ?? null;

  switch (target) {
    case "name": {
      if (/^https?:\/\//i.test(trimmed)) {
        return { severity: "error", reason: `Influencer name "${trimmed}" cannot be a URL.` };
      }
      if (/^\d+(?:[.,]\d+)?$/.test(trimmed)) {
        return { severity: "warning", reason: `Influencer name "${trimmed}" is numeric-only — verify creator name.` };
      }
      return null;
    }
    case "creator_name": {
      if (/^https?:\/\//i.test(trimmed)) {
        return { severity: "error", reason: `Creator name "${trimmed}" cannot be a URL.` };
      }
      if (/^\d+(?:[.,]\d+)?$/.test(trimmed)) {
        return { severity: "warning", reason: `Creator name "${trimmed}" is numeric-only — verify creator name.` };
      }
      return null;
    }
    case "handle": {
      const res = normalizeInstagramInput(trimmed, { requireUrl: false });
      if (res.error) {
        const media = extractInstagramMediaUrl(trimmed);
        if (!media) return { severity: "error", reason: res.error };
      }
      return null;
    }
    case "instagram_profile_url": {
      const res = normalizeInstagramInput(trimmed, { requireUrl: true });
      if (res.error) {
        const media = extractInstagramMediaUrl(trimmed);
        if (!media) return { severity: "error", reason: res.error };
        return { severity: "warning", reason: "Reel/Post link mapped to Instagram Profile URL — consider mapping to Reel / Sample Post URL." };
      }
      return null;
    }
    case "sample_posts": {
      const parts = trimmed.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        if (extractInstagramMediaUrl(part)) continue;
        if (/^https?:\/\//i.test(part)) continue;
        return { severity: "warning", reason: `Unrecognized sample post / reel link "${part}".` };
      }
      return null;
    }
    case "youtube_channel_name": {
      if (/^https?:\/\//i.test(trimmed)) {
        return { severity: "error", reason: `YouTube Channel Name "${trimmed}" cannot be a raw URL.` };
      }
      return null;
    }
    case "youtube_channel_url": {
      const res = normalizeYouTubeUrl(trimmed);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "facebook_profile_url": {
      const res = normalizeFacebookUrl(trimmed);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "other_profiles": {
      const parts = trimmed.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        const parsed = parseAnySocialInput(part);
        if (parsed.error || !parsed.canonicalUrl) {
          return { severity: "warning", reason: `Unrecognized social profile "${part}".` };
        }
      }
      return null;
    }
    case "email": {
      const res = normalizeEmail(trimmed);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "phone":
    case "whatsapp": {
      const res = normalizePhone(trimmed, defaultCountry);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "manager_name": {
      if (/^https?:\/\//i.test(trimmed) || /[^\s@]+@[^\s@]+\.[^\s@]+/.test(trimmed)) {
        return { severity: "warning", reason: `Manager name "${trimmed}" looks like a URL or email.` };
      }
      return null;
    }
    case "manager_contact": {
      const res = normalizeManagerContact(trimmed, defaultCountry);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "followers":
    case "youtube_subscribers":
    case "avg_reel_views":
    case "avg_likes":
    case "avg_comments":
    case "avg_shares":
    case "avg_saves":
    case "avg_reposts": {
      const res = parseAbbreviatedCount(trimmed);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "engagement_rate": {
      const res = normalizePercentage(trimmed);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "rate_reel":
    case "rate_story":
    case "rate_carousel":
    case "rate_youtube_video":
    case "rate_collab": {
      const res = normalizePrice(trimmed, defaultCurrency);
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "city": {
      const res = validateLocationText(trimmed, "City");
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "state": {
      const res = validateLocationText(trimmed, "State");
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "country": {
      const res = validateLocationText(trimmed, "Country");
      return res.error ? { severity: "error", reason: res.error } : null;
    }
    case "gender": {
      const res = normalizeGender(trimmed);
      return res.error ? { severity: "warning", reason: res.error } : null;
    }
    case "formats": {
      const res = normalizeFormats(trimmed);
      return res.warning ? { severity: "warning", reason: res.warning } : null;
    }
    case "open_to_barter":
    case "gst_registered": {
      const res = normalizeBoolean(trimmed);
      return res.error ? { severity: "warning", reason: res.error } : null;
    }
    case "__deal_payout__":
    case "__deal_client_price__": {
      const parsed = parseFinancialCell(trimmed, defaultCurrency);
      if (parsed.error) return { severity: "error", reason: parsed.error };
      if (parsed.amount !== null && parsed.amount < 0) {
        return { severity: "error", reason: `Amount "${trimmed}" cannot be negative.` };
      }
      return null;
    }
    case "__deal_profit__": {
      const parsed = parseFinancialCell(trimmed, defaultCurrency);
      return parsed.error ? { severity: "error", reason: parsed.error } : null;
    }
    case "__deal_payment_status__": {
      // Handled by validatePaymentAndInvoice below to avoid duplicate messages
      return null;
    }
    case "__deal_invoice_url__": {
      // Handled by validatePaymentAndInvoice below
      return null;
    }
    case "__deal_email_status__": {
      const res = normalizeEmailStatus(trimmed);
      return res.warning ? { severity: "warning", reason: res.warning } : null;
    }
    default: {
      cleanText(trimmed);
      return null;
    }
  }
}

/**
 * Validates EVERY mapped cell across EVERY row of the spreadsheet (never just the first 3 sample values).
 * Used in Review & Map (Step 2) so invalid values like "many", "abc", or "-500" are immediately flagged.
 */
export function validateMappedDatasetCells(
  rows: Record<string, string>[],
  mapping: ColumnMappingRecord,
  options?: { defaultCountry?: CountryCode; defaultCurrency?: string | null },
): DatasetCellValidationResult {
  const issuesByColumn: Record<string, ColumnValidationSummary> = {};
  const allIssues: MappedCellIssue[] = [];
  const invalidRowSet = new Set<number>();

  const pushIssue = (issue: MappedCellIssue) => {
    allIssues.push(issue);
    if (!issuesByColumn[issue.column]) {
      issuesByColumn[issue.column] = { errorCount: 0, warningCount: 0, issues: [] };
    }
    issuesByColumn[issue.column].issues.push(issue);
    if (issue.severity === "error") {
      issuesByColumn[issue.column].errorCount += 1;
      invalidRowSet.add(issue.rowNumber);
    } else {
      issuesByColumn[issue.column].warningCount += 1;
    }
  };

  const findColumn = (targetKey: string): string | null => {
    for (const [col, t] of Object.entries(mapping)) {
      if (t === targetKey) return col;
    }
    return null;
  };

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1;
    const raw = rows[i];
    if (!raw) continue;

    for (const [col, target] of Object.entries(mapping)) {
      if (!target) continue;
      const val = raw[col] ?? "";
      const issue = validateCellAgainstDestination(val, target, options);
      if (issue) {
        pushIssue({
          rowNumber,
          column: col,
          destinationField: String(target),
          destinationLabel: destinationLabelFor(target),
          value: val,
          reason: issue.reason,
          severity: issue.severity,
        });
      }
    }

    for (const reqMissing of validateRowRequiredFields(raw, mapping)) {
      pushIssue({
        rowNumber,
        column: reqMissing.column,
        destinationField: reqMissing.destinationField,
        destinationLabel: destinationLabelFor(reqMissing.destinationField as ColumnMappingTarget),
        value: raw[reqMissing.column] ?? "",
        reason: reqMissing.reason,
        severity: "error",
      });
    }

    const fin = computeRowFinancials(raw, mapping, options?.defaultCurrency ?? null);
    if (fin.warnings.length > 0) {
      const profitCol = findColumn("__deal_profit__") ?? findColumn("__deal_client_price__") ?? findColumn("__deal_payout__");
      if (profitCol) {
        for (const w of fin.warnings) {
          pushIssue({
            rowNumber,
            column: profitCol,
            destinationField: String(mapping[profitCol] ?? "__deal_profit__"),
            destinationLabel: destinationLabelFor(mapping[profitCol] ?? "__deal_profit__"),
            value: raw[profitCol] ?? "",
            reason: w,
            severity: "warning",
          });
        }
      }
    }

    const payInv = validatePaymentAndInvoice(raw, mapping);
    const payCol = findColumn("__deal_payment_status__");
    const invCol = findColumn("__deal_invoice_url__");
    if (payInv.warnings.length > 0 && payCol) {
      for (const w of payInv.warnings) {
        pushIssue({
          rowNumber,
          column: payCol,
          destinationField: "__deal_payment_status__",
          destinationLabel: destinationLabelFor("__deal_payment_status__"),
          value: raw[payCol] ?? "",
          reason: w,
          severity: "warning",
        });
      }
    }
    if (payInv.errors.length > 0 && invCol) {
      for (const err of payInv.errors) {
        pushIssue({
          rowNumber,
          column: invCol,
          destinationField: "__deal_invoice_url__",
          destinationLabel: destinationLabelFor("__deal_invoice_url__"),
          value: raw[invCol] ?? "",
          reason: err,
          severity: "error",
        });
      }
    }
  }

  let totalErrors = 0;
  let totalWarnings = 0;
  for (const summary of Object.values(issuesByColumn)) {
    totalErrors += summary.errorCount;
    totalWarnings += summary.warningCount;
  }

  return {
    issuesByColumn,
    allIssues,
    totalErrors,
    totalWarnings,
    invalidRowNumbers: [...invalidRowSet],
  };
}

/**
 * Checks conditional requiredness rules from the unified destination registry
 * BEFORE skipping empty cells. Optional fields (including Invoice Link) never error when empty.
 */
export function validateRowRequiredFields(
  raw: Record<string, string>,
  mapping: ColumnMappingRecord,
  options?: { requireReelLink?: boolean },
): Array<{ column: string; destinationField: string; reason: string }> {
  const missing: Array<{ column: string; destinationField: string; reason: string }> = [];
  const findCol = (key: string): string | null => {
    for (const [col, t] of Object.entries(mapping)) {
      if (t === key) return col;
    }
    return null;
  };
  const valFor = (key: string): string | null => {
    const col = findCol(key);
    return col ? cleanText(raw[col]) : null;
  };

  const igHandleCol = findCol("handle");
  const igUrlCol = findCol("instagram_profile_url");
  const reelCol = findCol("sample_posts");
  const nameCol = findCol("name");

  const hasIgVal = Boolean(valFor("handle") || valFor("instagram_profile_url"));
  const hasYtOrFbVal = Boolean(
    valFor("youtube_channel_url") ||
      valFor("youtube_channel_name") ||
      valFor("facebook_profile_url") ||
      valFor("other_profiles"),
  );
  const hasReelVal = Boolean(valFor("sample_posts"));
  const hasNameVal = Boolean(valFor("name"));

  // Conditional: Reel Link required when importing reels (reel-only import or explicit requireReelLink)
  const isReelOnlyImport = Boolean(reelCol && !igHandleCol && !igUrlCol && !nameCol);
  if ((isReelOnlyImport || options?.requireReelLink) && reelCol && !hasReelVal) {
    const meta = UNIFIED_DESTINATION_MAP.get("sample_posts");
    if (meta?.requiredness === "conditional") {
      missing.push({
        column: reelCol,
        destinationField: "sample_posts",
        reason: "Reel Link is required when importing reels.",
      });
    }
  }

  // Conditional: Instagram Profile URL required for Instagram profile imports (unless YouTube/Facebook creator)
  if (igUrlCol && !hasIgVal && !hasYtOrFbVal && !hasReelVal) {
    const meta = UNIFIED_DESTINATION_MAP.get("instagram_profile_url");
    if (meta?.requiredness === "conditional") {
      missing.push({
        column: igUrlCol,
        destinationField: "instagram_profile_url",
        reason: "Instagram Profile URL or Instagram Username is required for Instagram imports.",
      });
    }
  }

  // Mandatory: Influencer Name must not be empty (never auto-generated)
  if (nameCol && !hasNameVal) {
    missing.push({
      column: nameCol,
      destinationField: "name",
      reason: "Influencer Name is required and cannot be empty.",
    });
  }

  return missing;
}

export interface AutoCorrectRowResult {
  correctedRaw: Record<string, string>;
  changedColumns: string[];
  fullyResolved: boolean;
  remainingErrors: MappedCellIssue[];
}

/**
 * Deterministically auto-corrects recoverable values in a row (trims spaces,
 * normalizes numbers/URLs/emails/phones/formats/booleans, and derives missing 3rd financial value).
 * Never invents missing names or guesses actual values.
 */
export function autoCorrectRowData(
  raw: Record<string, string>,
  mapping: ColumnMappingRecord,
  options?: { defaultCountry?: CountryCode; defaultCurrency?: string | null },
): AutoCorrectRowResult {
  const correctedRaw: Record<string, string> = { ...raw };
  const changedColumns: string[] = [];
  const defaultCountry = options?.defaultCountry ?? "IN";
  const defaultCurrency = options?.defaultCurrency ?? null;

  const setIfChanged = (col: string, nextVal: string) => {
    if (nextVal !== (raw[col] ?? "")) {
      correctedRaw[col] = nextVal;
      if (!changedColumns.includes(col)) changedColumns.push(col);
    }
  };

  for (const [col, target] of Object.entries(mapping)) {
    if (!target) continue;
    const orig = raw[col] ?? "";
    const trimmed = orig.trim();
    if (!trimmed) {
      if (orig !== "") setIfChanged(col, "");
      continue;
    }

    switch (target) {
      case "handle": {
        const res = normalizeInstagramInput(trimmed, { requireUrl: false });
        if (!res.error && res.handle) setIfChanged(col, res.handle);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "instagram_profile_url": {
        const res = normalizeInstagramInput(trimmed, { requireUrl: true });
        if (!res.error && res.profileUrl) setIfChanged(col, res.profileUrl);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "youtube_channel_url": {
        const res = normalizeYouTubeUrl(trimmed);
        if (!res.error && res.canonicalUrl) setIfChanged(col, res.canonicalUrl);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "facebook_profile_url": {
        const res = normalizeFacebookUrl(trimmed);
        if (!res.error && res.canonicalUrl) setIfChanged(col, res.canonicalUrl);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "email": {
        const res = normalizeEmail(trimmed);
        if (!res.error && res.value) setIfChanged(col, res.value);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "phone":
      case "whatsapp": {
        const res = normalizePhone(trimmed, defaultCountry);
        if (!res.error && res.value) setIfChanged(col, res.value);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "manager_contact": {
        const res = normalizeManagerContact(trimmed, defaultCountry);
        if (!res.error && res.value) setIfChanged(col, res.value);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "followers":
      case "youtube_subscribers":
      case "avg_reel_views":
      case "avg_likes":
      case "avg_comments":
      case "avg_shares":
      case "avg_saves":
      case "avg_reposts": {
        const res = parseAbbreviatedCount(trimmed);
        if (!res.error && res.value !== null) setIfChanged(col, String(res.value));
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "engagement_rate": {
        const res = normalizePercentage(trimmed);
        if (!res.error && res.value !== null) setIfChanged(col, String(res.value));
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "rate_reel":
      case "rate_story":
      case "rate_carousel":
      case "rate_youtube_video":
      case "rate_collab": {
        const res = normalizePrice(trimmed, defaultCurrency);
        if (!res.error && res.amount !== null) setIfChanged(col, String(res.amount));
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "__deal_payout__":
      case "__deal_client_price__":
      case "__deal_profit__": {
        const parsed = parseFinancialCell(trimmed, defaultCurrency);
        if (!parsed.error && parsed.amount !== null && (target === "__deal_profit__" || parsed.amount >= 0)) {
          setIfChanged(col, String(parsed.amount));
        } else if (trimmed !== orig) {
          setIfChanged(col, trimmed);
        }
        break;
      }
      case "formats": {
        const res = normalizeFormats(trimmed);
        if (!res.warning && res.values.length > 0) setIfChanged(col, res.values.join(", "));
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "gender": {
        const res = normalizeGender(trimmed);
        if (!res.error && res.value) setIfChanged(col, res.value);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "open_to_barter":
      case "gst_registered": {
        const res = normalizeBoolean(trimmed);
        if (!res.error && res.value !== null) setIfChanged(col, res.value ? "Yes" : "No");
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      case "__deal_email_status__": {
        const res = normalizeEmailStatus(trimmed);
        if (res.isSupported && !res.isEmpty) setIfChanged(col, res.label);
        else if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
      default: {
        if (trimmed !== orig) setIfChanged(col, trimmed);
        break;
      }
    }
  }

  // Derive missing 3rd financial value if two valid financial values exist
  const fin = computeRowFinancials(correctedRaw, mapping, defaultCurrency);
  if (fin.errors.length === 0 && fin.derivedField) {
    const targetKey =
      fin.derivedField === "costToInfluencer"
        ? "__deal_payout__"
        : fin.derivedField === "costToClient"
          ? "__deal_client_price__"
          : "__deal_profit__";
    const derivedVal =
      fin.derivedField === "costToInfluencer"
        ? fin.costToInfluencer
        : fin.derivedField === "costToClient"
          ? fin.costToClient
          : fin.profit;
    for (const [col, t] of Object.entries(mapping)) {
      if (t === targetKey && derivedVal !== null && !(correctedRaw[col] ?? "").trim()) {
        setIfChanged(col, String(derivedVal));
        break;
      }
    }
  }

  const revalidated = validateMappedDatasetCells([correctedRaw], mapping, options);
  const remainingErrors = revalidated.allIssues.filter((i) => i.severity === "error");

  return {
    correctedRaw,
    changedColumns,
    fullyResolved: remainingErrors.length === 0,
    remainingErrors,
  };
}
