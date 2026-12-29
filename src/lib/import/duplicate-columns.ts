import {
  cleanText,
  extractInstagramMediaUrl,
  normalizeInstagramInput,
  parseAnySocialInput,
} from "./cleaner";

export interface DuplicateColumnConflictRow {
  rowNumber: number;
  primaryValue: string;
  duplicateValue: string;
  primaryNormalized: string;
  duplicateNormalized: string;
}

export type DuplicateColumnKind = "identical" | "conflicting" | "complementary";

export interface DuplicateColumnPair {
  id: string;
  primaryColumn: string;
  duplicateColumn: string;
  baseHeader: string;
  kind: DuplicateColumnKind;
  comparedRowCount: number;
  identicalRowCount: number;
  primaryOnlyCount: number;
  duplicateOnlyCount: number;
  conflictingRows: DuplicateColumnConflictRow[];
  reason: string;
}

/**
 * Strips trailing numbering / disambiguation suffixes such as "(2)", " 2", "_2", "-2", "#2"
 * to detect duplicate original spreadsheet headers (e.g. "Profile Link" & "Profile Link 2").
 */
export function baseDuplicateHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/[\s_-]+#?\d+\s*$/, "")
    .replace(/[_\-./\\|()[\]{}:;'"!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Deterministically normalizes URLs, Instagram handles, and social links so equivalent
 * values (e.g. http vs https, trailing slash, ?igsh=..., www. vs bare) compare as identical.
 */
export function normalizeComparableUrlValue(raw: unknown): string {
  const cleaned = cleanText(raw);
  if (!cleaned) return "";

  const media = extractInstagramMediaUrl(cleaned);
  if (media) {
    return media.canonicalUrl.toLowerCase().replace(/\/+$/, "");
  }

  const ig = normalizeInstagramInput(cleaned, { requireUrl: false });
  if (!ig.error && ig.handle) {
    return `https://www.instagram.com/${ig.handle.toLowerCase()}`;
  }

  const social = parseAnySocialInput(cleaned);
  if (!social.error && social.canonicalUrl) {
    return social.canonicalUrl.toLowerCase().replace(/\/+$/, "");
  }

  if (/^https?:\/\//i.test(cleaned) || /^www\./i.test(cleaned)) {
    try {
      const parsed = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
      return `${host}${path}`;
    } catch {
      // Fall through to normalized text
    }
  }

  return cleaned.toLowerCase().replace(/\s+/g, " ");
}

export function detectDuplicateColumns(
  headers: string[],
  rows: Record<string, string>[],
): DuplicateColumnPair[] {
  if (!Array.isArray(headers) || headers.length < 2) return [];

  const groups = new Map<string, string[]>();
  for (const header of headers) {
    const base = baseDuplicateHeaderKey(header);
    if (!base || base.length < 2) continue;
    const list = groups.get(base) ?? [];
    list.push(header);
    groups.set(base, list);
  }

  const pairs: DuplicateColumnPair[] = [];
  for (const [baseHeader, cols] of groups.entries()) {
    if (cols.length < 2) continue;
    const [primaryColumn, ...duplicates] = cols;

    for (const duplicateColumn of duplicates) {
      let comparedRowCount = 0;
      let identicalRowCount = 0;
      let primaryOnlyCount = 0;
      let duplicateOnlyCount = 0;
      const conflictingRows: DuplicateColumnConflictRow[] = [];

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] ?? {};
        const primaryRaw = typeof row[primaryColumn] === "string" ? row[primaryColumn].trim() : "";
        const duplicateRaw = typeof row[duplicateColumn] === "string" ? row[duplicateColumn].trim() : "";
        if (!primaryRaw && !duplicateRaw) continue;

        comparedRowCount++;
        const primaryNormalized = normalizeComparableUrlValue(primaryRaw);
        const duplicateNormalized = normalizeComparableUrlValue(duplicateRaw);

        if (primaryNormalized && duplicateNormalized) {
          if (primaryNormalized === duplicateNormalized) {
            identicalRowCount++;
          } else {
            conflictingRows.push({
              rowNumber: i + 1,
              primaryValue: primaryRaw,
              duplicateValue: duplicateRaw,
              primaryNormalized,
              duplicateNormalized,
            });
          }
        } else if (primaryNormalized && !duplicateNormalized) {
          primaryOnlyCount++;
        } else if (!primaryNormalized && duplicateNormalized) {
          duplicateOnlyCount++;
        }
      }

      const kind: DuplicateColumnKind =
        conflictingRows.length > 0
          ? "conflicting"
          : primaryOnlyCount === 0 && duplicateOnlyCount === 0
            ? "identical"
            : "complementary";

      const reason =
        kind === "conflicting"
          ? `Duplicate of "${primaryColumn}" with ${conflictingRows.length} conflicting value${conflictingRows.length === 1 ? "" : "s"} after URL normalization.`
          : kind === "identical"
            ? `Duplicate of "${primaryColumn}" — all ${identicalRowCount} value${identicalRowCount === 1 ? "" : "s"} match after URL normalization.`
            : `Duplicate of "${primaryColumn}" (${identicalRowCount} matching, ${primaryOnlyCount + duplicateOnlyCount} present in only one column).`;

      pairs.push({
        id: `${primaryColumn}::${duplicateColumn}`,
        primaryColumn,
        duplicateColumn,
        baseHeader,
        kind,
        comparedRowCount,
        identicalRowCount,
        primaryOnlyCount,
        duplicateOnlyCount,
        conflictingRows,
        reason,
      });
    }
  }

  return pairs;
}
