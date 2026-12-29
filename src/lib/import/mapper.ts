import Fuse from "fuse.js";
import { extractInstagramMediaUrl, normalizeInstagramInput } from "./cleaner";
import { detectDuplicateColumns } from "./duplicate-columns";
import { THUNDER_FIELDS, type ThunderFieldKey } from "./fields";

/**
 * Rule-based Smart Column Mapping Engine (Zero AI).
 * Steps:
 *  1. Lowercase headers
 *  2. Remove punctuation & extra whitespace
 *  3. Exact field key/label match
 *  4. Synonym dictionary match
 *  5. Fuzzy matching (Fuse.js)
 *  6. Compute confidence score (0..1)
 *  7. Flag low-confidence or conflicting matches for manual review; never assign two columns to one field.
 */

export type MappingMatchKind = "exact" | "synonym" | "fuzzy" | "unmapped";

export interface ColumnMappingSuggestion {
  sourceColumn: string;
  normalizedHeader: string;
  sampleValues: string[];
  targetField: ColumnMappingTarget;
  confidence: number; // 0..1
  matchKind: MappingMatchKind;
  needsReview: boolean;
  isSkipped?: boolean;
  isDuplicateColumn?: boolean;
  duplicateOfColumn?: string;
  reason: string;
}

export const CUSTOM_FIELD_TARGET = "__custom__" as const;
export const CUSTOM_FIELD_PREFIX = "__custom__:" as const;
export type CustomFieldTarget = typeof CUSTOM_FIELD_TARGET | `${typeof CUSTOM_FIELD_PREFIX}${string}`;

import {
  CAMPAIGN_DESTINATION_FIELDS,
  isCampaignDestinationKey,
  type CampaignFinancialTarget,
} from "./destination-registry";

export const CAMPAIGN_FINANCIAL_TARGETS = CAMPAIGN_DESTINATION_FIELDS;
export type { CampaignFinancialTarget };

const CAMPAIGN_FINANCIAL_BY_KEY = new Map<string, (typeof CAMPAIGN_FINANCIAL_TARGETS)[number]>(
  CAMPAIGN_FINANCIAL_TARGETS.map((t) => [t.key, t]),
);

export function isCampaignFinancialTarget(target: unknown): target is CampaignFinancialTarget {
  return typeof target === "string" && isCampaignDestinationKey(target);
}

export type ColumnMappingTarget = ThunderFieldKey | CustomFieldTarget | CampaignFinancialTarget | null;
export type ColumnMappingRecord = Record<string, ColumnMappingTarget>;

export function isCustomFieldTarget(target: unknown): target is CustomFieldTarget {
  return (
    target === CUSTOM_FIELD_TARGET ||
    (typeof target === "string" && target.startsWith(CUSTOM_FIELD_PREFIX))
  );
}

export function getCustomFieldName(sourceColumn: string, target: ColumnMappingTarget): string {
  if (typeof target === "string" && target.startsWith(CUSTOM_FIELD_PREFIX)) {
    const customName = target.slice(CUSTOM_FIELD_PREFIX.length).trim();
    if (customName) return customName;
  }
  return sourceColumn.trim() || "custom_field";
}

export function makeCustomFieldTarget(fieldName: string): CustomFieldTarget {
  const clean = fieldName.trim();
  return clean ? `${CUSTOM_FIELD_PREFIX}${clean}` : CUSTOM_FIELD_TARGET;
}

export interface MappingConflict {
  field: string;
  label: string;
  columns: string[];
  isCustom: boolean;
}

/**
 * Validates mapping uniqueness:
 * - Skipped (`null`) columns are excluded.
 * - Standard Thunder fields cannot be claimed by multiple columns.
 * - Custom fields are allowed across multiple columns, as long as their confirmed
 *   custom field names are unique (case-insensitive).
 */
export function findMappingConflicts(mapping: ColumnMappingRecord): MappingConflict[] {
  const standardClaims = new Map<string, string[]>();
  const customClaims = new Map<string, { displayName: string; columns: string[] }>();

  for (const [col, target] of Object.entries(mapping)) {
    if (!target) continue;
    if (isCustomFieldTarget(target)) {
      const displayName = getCustomFieldName(col, target);
      const norm = displayName.toLowerCase();
      const entry = customClaims.get(norm);
      if (entry) {
        entry.columns.push(col);
      } else {
        customClaims.set(norm, { displayName, columns: [col] });
      }
    } else {
      const list = standardClaims.get(target);
      if (list) list.push(col);
      else standardClaims.set(target, [col]);
    }
  }

  const conflicts: MappingConflict[] = [];
  for (const [field, columns] of standardClaims.entries()) {
    if (columns.length > 1) {
      const label =
        CAMPAIGN_FINANCIAL_BY_KEY.get(field)?.label ??
        FIELD_BY_KEY.get(field as ThunderFieldKey)?.label ??
        field;
      conflicts.push({
        field,
        label,
        columns,
        isCustom: false,
      });
    }
  }
  for (const [norm, { displayName, columns }] of customClaims.entries()) {
    if (columns.length > 1) {
      conflicts.push({
        field: `${CUSTOM_FIELD_PREFIX}${norm}`,
        label: `Custom field "${displayName}"`,
        columns,
        isCustom: true,
      });
    }
  }
  return conflicts;
}

const SKIP_HEADER_PATTERN = /^(row\s*(no|num|number|id|index|#)|s\s*no|sr\s*no|sl\s*no|serial\s*(no|num|number)|index|idx|row)$/i;

const CAMPAIGN_ONLY_HEADER_PATTERN = /^(campaign(\s*(name|title|id|status))?|deal\s*(status|stage)|paid\s*on|amount\s*paid|payment\s*due\s*date|invoice(\s*(no|num|number|date|status))?|outreach\s*status|product|stage|pipeline\s*stage|posting\s*date|post\s*date|due\s*date|live\s*date|start\s*date|end\s*date)$/i;

const CAMPAIGN_FINANCIAL_HEADER_RULES: Array<{
  target: CampaignFinancialTarget;
  pattern: RegExp;
  reason: string;
}> = [
  {
    target: "__deal_payout__",
    pattern: /^(cost\s*to\s*influencer|influencer\s*(cost|fee|payout)|creator\s*(cost|fee|payout)|talent\s*fee|cost\s*to\s*agency|agency\s*(cost|payout)|campaign\s*(cost|payout)|deal\s*(cost|payout)|payout|cost)$/i,
    reason: "Campaign deal payout (Cost to Influencer)",
  },
  {
    target: "__deal_client_price__",
    pattern: /^(cost\s*to\s*client|client\s*price|client\s*cost|client\s*fee|client\s*budget|budget)$/i,
    reason: "Campaign deal client price (Cost to Client)",
  },
  {
    target: "__deal_profit__",
    pattern: /^(profit|estimated\s*profit|net\s*profit|agency\s*profit|margin)$/i,
    reason: "Campaign profit (calculation input)",
  },
  {
    target: "__deal_payment_status__",
    pattern: /^(payment\s*status|payout\s*status|invoice\s*payment\s*status|payment\s*invoice\s*status)$/i,
    reason: "Campaign deal payment status (payment_status)",
  },
  {
    target: "__deal_invoice_url__",
    pattern: /^(invoice\s*(link|url))$/i,
    reason: "Campaign invoice URL (invoice_path)",
  },
  {
    target: "__deal_poc__",
    pattern: /^((campaign|agency|account)\s*poc(\s*name)?|point\s*of\s*contact)$/i,
    reason: "Campaign Point of Contact (POC)",
  },
  {
    target: "__deal_email_status__",
    pattern: /^(email\s*status|mail\s*status|mail\s*sent|email\s*sent)$/i,
    reason: "Campaign deal email status (email_status)",
  },
];

const AMBIGUOUS_POC_PATTERN = /^((influencer|creator|brand|client|project|team)\s+)?poc(\s*(name|contact|email|phone))?$/i;

/** Returns true for spreadsheet row-index/serial headers that should default to Skip. */
export function isDeterministicSkipHeader(header: string): boolean {
  const norm = normalizeHeader(header);
  if (!norm) return true;
  if (/^#+$/.test(header.trim())) return true;
  return SKIP_HEADER_PATTERN.test(norm);
}

/** Returns true for recognized campaign/deal-only columns that should be skipped for influencer profiles. */
export function isCampaignOnlyHeader(header: string): boolean {
  const norm = normalizeHeader(header);
  if (!norm) return false;
  return CAMPAIGN_ONLY_HEADER_PATTERN.test(norm);
}

/** Validates that non-empty sample values are plausible for a destination field. */
export function validateSampleValuesForField(
  field: ColumnMappingTarget,
  sampleValues: string[],
): { valid: boolean; reason?: string } {
  const nonEmpty = sampleValues.map((v) => v.trim()).filter(Boolean);
  if (nonEmpty.length === 0 || !field) return { valid: true };

  if (field === "__deal_invoice_url__") {
    const looksLikeUrlOrRef = nonEmpty.some((v) => /^https?:\/\//i.test(v) || /\.[a-z]{2,}/i.test(v) || /^inv/i.test(v));
    if (!looksLikeUrlOrRef) {
      return { valid: false, reason: "Sample values do not look like invoice URLs or references" };
    }
    return { valid: true };
  }

  if (field === "__deal_payout__" || field === "__deal_client_price__" || field === "__deal_profit__") {
    if (nonEmpty.every((v) => !/\d/.test(v))) {
      return { valid: false, reason: "Sample values are text, not numeric currency amounts" };
    }
    return { valid: true };
  }

  if (field === "__deal_payment_status__") {
    if (
      nonEmpty.every(
        (v) =>
          /^https?:\/\//i.test(v) ||
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ||
          /^[₹$]?\s*\d[\d,.]*$/.test(v),
      )
    ) {
      return { valid: false, reason: "Sample values do not look like payment statuses" };
    }
    return { valid: true };
  }

  if (isCampaignFinancialTarget(field) || isCustomFieldTarget(field)) {
    return { valid: true };
  }

  if (field === "phone" || field === "whatsapp") {
    const hasPlausiblePhone = nonEmpty.some((val) => {
      if (/@|instagram\.com|youtube\.com|https?:\/\//i.test(val)) return false;
      const digits = val.replace(/\D/g, "");
      return digits.length >= 7 && digits.length <= 15;
    });
    if (!hasPlausiblePhone) {
      return {
        valid: false,
        reason: "Sample values are too short or invalid for a phone number",
      };
    }
  }

  if (field === "email") {
    if (nonEmpty.every((v) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) {
      return { valid: false, reason: "Sample values do not look like email addresses" };
    }
  }

  const meta = FIELD_BY_KEY.get(field);
  if (meta?.isNumeric && nonEmpty.every((v) => !/\d/.test(v))) {
    return { valid: false, reason: `Sample values are text, not numeric ${meta.label}` };
  }

  return { valid: true };
}

function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/[%₹$]/g, (m) => (m === "%" ? " percent " : " "))
    .replace(/[_\-./\\|()[\]{}:;'"!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface SearchEntry {
  fieldKey: ThunderFieldKey;
  term: string;
  isPrimaryLabel: boolean;
}

const SEARCH_ENTRIES: SearchEntry[] = THUNDER_FIELDS.flatMap((field) => [
  { fieldKey: field.key, term: normalizeHeader(field.label), isPrimaryLabel: true },
  { fieldKey: field.key, term: normalizeHeader(field.key), isPrimaryLabel: true },
  ...field.synonyms.map((syn) => ({ fieldKey: field.key, term: normalizeHeader(syn), isPrimaryLabel: false })),
]);

const EXACT_LOOKUP = new Map<string, { fieldKey: ThunderFieldKey; isPrimary: boolean }>();
for (const entry of SEARCH_ENTRIES) {
  if (!EXACT_LOOKUP.has(entry.term) || (entry.isPrimaryLabel && entry.fieldKey !== "creator_name")) {
    EXACT_LOOKUP.set(entry.term, { fieldKey: entry.fieldKey, isPrimary: entry.isPrimaryLabel });
  }
}

const FIELD_BY_KEY = new Map(THUNDER_FIELDS.map((field) => [field.key, field]));

// Exclude very short abbreviations (<= 3 chars like "er", "ig", "yt") from fuzzy search
// so they only match via EXACT_LOOKUP rather than matching substrings of unrelated words.
const FUZZY_ENTRIES = SEARCH_ENTRIES.filter((entry) => entry.term.length > 3);

const FUSE = new Fuse(FUZZY_ENTRIES, {
  keys: ["term"],
  includeScore: true,
  threshold: 0.38,
  ignoreLocation: true,
  minMatchCharLength: 3,
});

export function suggestColumnMappings(
  headers: string[],
  rows: Record<string, string>[],
  customSynonyms?: Record<string, ColumnMappingTarget>,
  conflictingHeaders?: Set<string>,
): ColumnMappingSuggestion[] {
  if (!Array.isArray(headers) || headers.length === 0) return [];
  const safeRows = Array.isArray(rows) ? rows : [];
  const customLookup = new Map<string, ColumnMappingTarget>();
  if (customSynonyms) {
    for (const [k, v] of Object.entries(customSynonyms)) {
      if (v) customLookup.set(normalizeHeader(k), v);
    }
  }

  // First pass: score every header independently (never throw on unknown/misspelled headers)
  const candidates: ColumnMappingSuggestion[] = headers.map((rawHeader) => {
    const sourceColumn = typeof rawHeader === "string" ? rawHeader : String(rawHeader ?? "");
    const norm = normalizeHeader(sourceColumn);
    const sampleValues = safeRows
      .map((r) => (r && typeof r[sourceColumn] === "string" ? r[sourceColumn].trim() : ""))
      .filter(Boolean)
      .slice(0, 3);

    try {

    if (!norm) {
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: null,
        confidence: 0,
        matchKind: "unmapped" as MappingMatchKind,
        needsReview: false,
        reason: "Empty column heading",
      };
    }

    if (isDeterministicSkipHeader(sourceColumn)) {
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: null,
        confidence: 0,
        matchKind: "unmapped" as MappingMatchKind,
        needsReview: false,
        isSkipped: true,
        reason: "Row/serial index column — skipped by default",
      };
    }

    const finRule = CAMPAIGN_FINANCIAL_HEADER_RULES.find((r) => r.pattern.test(norm));
    if (finRule) {
      const sampleCheck = validateSampleValuesForField(finRule.target, sampleValues);
      if (!sampleCheck.valid) {
        return {
          sourceColumn,
          normalizedHeader: norm,
          sampleValues,
          targetField: null,
          confidence: 0.45,
          matchKind: "unmapped" as MappingMatchKind,
          needsReview: true,
          reason: `${sampleCheck.reason} — review mapping manually`,
        };
      }
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: finRule.target,
        confidence: 0.98,
        matchKind: "exact" as MappingMatchKind,
        needsReview: false,
        reason: finRule.reason,
      };
    }

    if (isCampaignOnlyHeader(sourceColumn)) {
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: null,
        confidence: 0,
        matchKind: "unmapped" as MappingMatchKind,
        needsReview: false,
        isSkipped: true,
        reason: "Campaign/deal field — skipped for influencer profile (preserved for campaign linking)",
      };
    }

    if (AMBIGUOUS_POC_PATTERN.test(norm)) {
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: "__deal_poc__",
        confidence: 0.72,
        matchKind: "synonym" as MappingMatchKind,
        needsReview: true,
        reason: "Mapped POC to Campaign Point of Contact (not Influencer Manager) — verify if needed",
      };
    }

    if (conflictingHeaders?.has(norm)) {
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: null,
        confidence: 0.5,
        matchKind: "unmapped" as MappingMatchKind,
        needsReview: true,
        reason: "Conflicting learned mappings in workspace — review manually",
      };
    }

    const customMatch = customLookup.get(norm);
    if (customMatch && !(isCustomFieldTarget(customMatch) && EXACT_LOOKUP.has(norm))) {
      const sampleCheck = validateSampleValuesForField(customMatch, sampleValues);
      if (!sampleCheck.valid) {
        return {
          sourceColumn,
          normalizedHeader: norm,
          sampleValues,
          targetField: null,
          confidence: 0.45,
          matchKind: "unmapped" as MappingMatchKind,
          needsReview: true,
          reason: `${sampleCheck.reason} — verify learned workspace mapping`,
        };
      }
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: customMatch,
        confidence: 0.99,
        matchKind: "synonym" as MappingMatchKind,
        needsReview: false,
        reason: "Matched saved workspace mapping rule",
      };
    }

    const exact = EXACT_LOOKUP.get(norm);
    if (exact) {
      let targetField = exact.fieldKey;
      let confidence = exact.isPrimary ? 1.0 : 0.94;
      let needsReview = false;
      let reason = exact.isPrimary ? "Exact Thunder field match" : "Synonym dictionary match";

      if (
        (targetField === "instagram_profile_url" || targetField === "handle") &&
        sampleValues.length > 0 &&
        sampleValues.some((v) => extractInstagramMediaUrl(v) !== null) &&
        !sampleValues.some((v) => !normalizeInstagramInput(v).error && normalizeInstagramInput(v).handle !== null)
      ) {
        targetField = "sample_posts";
        confidence = 0.92;
        needsReview = true;
        reason = "Detected Instagram Reel/Post links — mapped to Reel / Sample Post URL";
      }

      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField,
        confidence,
        matchKind: exact.isPrimary ? ("exact" as MappingMatchKind) : ("synonym" as MappingMatchKind),
        needsReview,
        reason,
      };
    }

    // Fuzzy search
    const fuzzyHits = FUSE.search(norm);
    if (fuzzyHits.length > 0) {
      const top = fuzzyHits[0];
      const second = fuzzyHits.find((h) => h.item.fieldKey !== top.item.fieldKey);
      const fuseScore = top.score ?? 1; // 0 is best in Fuse
      const confidence = Math.max(0.4, Math.round((1 - fuseScore) * 100) / 100);
      const ambiguous =
        second !== undefined && Math.abs((second.score ?? 1) - fuseScore) < 0.08 && confidence < 0.85;

      // Never auto-assign very weak matches (< 0.55)
      if (confidence < 0.55) {
        return {
          sourceColumn,
          normalizedHeader: norm,
          sampleValues,
          targetField: null,
          confidence,
          matchKind: "unmapped" as MappingMatchKind,
          needsReview: true,
          reason: `Low confidence (${Math.round(confidence * 100)}%) — select manually or ignore`,
        };
      }

      const sampleCheck = validateSampleValuesForField(top.item.fieldKey, sampleValues);
      if (!sampleCheck.valid) {
        return {
          sourceColumn,
          normalizedHeader: norm,
          sampleValues,
          targetField: null,
          confidence: 0,
          matchKind: "unmapped" as MappingMatchKind,
          needsReview: false,
          reason: `${sampleCheck.reason} — left unmapped`,
        };
      }

      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: top.item.fieldKey,
        confidence,
        matchKind: "fuzzy" as MappingMatchKind,
        needsReview: confidence < 0.78 || ambiguous,
        reason: ambiguous
          ? "Ambiguous fuzzy match — please verify"
          : `Fuzzy match (${Math.round(confidence * 100)}%)`,
      };
    }

    return {
      sourceColumn,
      normalizedHeader: norm,
      sampleValues,
      targetField: null,
      confidence: 0,
      matchKind: "unmapped" as MappingMatchKind,
      needsReview: false,
      reason: "No automatic match found",
    };
    } catch (err) {
      console.warn("[import-mapper] Column suggestion fallback for header:", sourceColumn, err);
      return {
        sourceColumn,
        normalizedHeader: norm,
        sampleValues,
        targetField: null,
        confidence: 0,
        matchKind: "unmapped" as MappingMatchKind,
        needsReview: true,
        reason: "Unresolved column — select destination manually or ignore",
      };
    }
  });

  // Second pass: prevent multiple columns from auto-claiming the same destination field.
  const claimed = new Map<string, { idx: number; confidence: number }>();
  for (let i = 0; i < candidates.length; i++) {
    const target = candidates[i].targetField;
    if (!target) continue;
    const prev = claimed.get(target);
    if (!prev) {
      claimed.set(target, { idx: i, confidence: candidates[i].confidence });
    } else if (candidates[i].confidence > prev.confidence) {
      // If a secondary "Creator Name" column loses "name" to "Influencer Name", map it to optional creator_name.
      if (target === "name" && candidates[prev.idx].normalizedHeader === "creator name" && !claimed.has("creator_name")) {
        candidates[prev.idx] = {
          ...candidates[prev.idx],
          targetField: "creator_name",
          confidence: 1,
          matchKind: "exact",
          needsReview: false,
          reason: "Mapped to optional Creator Name (Influencer Name already mapped)",
        };
        claimed.set("creator_name", { idx: prev.idx, confidence: 1 });
      } else {
        // Demote previous weaker claim
        candidates[prev.idx] = {
          ...candidates[prev.idx],
          targetField: null,
          needsReview: true,
          reason: `Conflict with "${candidates[i].sourceColumn}" — review manually`,
        };
      }
      claimed.set(target, { idx: i, confidence: candidates[i].confidence });
    } else if (target === "name" && candidates[i].normalizedHeader === "creator name" && !claimed.has("creator_name")) {
      candidates[i] = {
        ...candidates[i],
        targetField: "creator_name",
        confidence: 1,
        matchKind: "exact",
        needsReview: false,
        reason: "Mapped to optional Creator Name (Influencer Name already mapped)",
      };
      claimed.set("creator_name", { idx: i, confidence: 1 });
    } else {
      candidates[i] = {
        ...candidates[i],
        targetField: null,
        needsReview: true,
        reason: `Duplicate mapping candidate with "${candidates[prev.idx].sourceColumn}"`,
      };
    }
  }

  const duplicatePairs = detectDuplicateColumns(headers, safeRows);
  for (const pair of duplicatePairs) {
    const primaryCandidate = candidates.find((c) => c.sourceColumn === pair.primaryColumn);
    const dupIdx = candidates.findIndex((c) => c.sourceColumn === pair.duplicateColumn);
    if (dupIdx === -1) continue;
    const dupCandidate = candidates[dupIdx];
    const sameTarget =
      Boolean(primaryCandidate?.targetField) && dupCandidate.targetField === primaryCandidate?.targetField;
    candidates[dupIdx] = {
      ...dupCandidate,
      targetField: sameTarget ? null : dupCandidate.targetField,
      needsReview: true,
      isDuplicateColumn: true,
      duplicateOfColumn: pair.primaryColumn,
      reason: pair.reason,
    };
  }

  return candidates;
}

export function mappingRecordFromSuggestions(suggestions: ColumnMappingSuggestion[]): ColumnMappingRecord {
  const out: ColumnMappingRecord = {};
  for (const s of suggestions) {
    out[s.sourceColumn] = s.targetField;
  }
  return out;
}
