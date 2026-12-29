import type { ColumnMappingRecord } from "./mapper";

export type FinancialFieldName = "costToInfluencer" | "costToClient" | "profit";

export interface ParsedFinancialValue {
  amount: number | null;
  currency: string | null;
  error?: string;
}

export interface RowFinancialCalculation {
  costToInfluencer: number | null;
  costToClient: number | null;
  profit: number | null;
  originalProfit?: number | null;
  expectedProfit?: number | null;
  profitDifference?: number | null;
  currency: string | null;
  derivedField: FinancialFieldName | null;
  status: "complete" | "auto_calculated" | "inconsistent" | "incomplete" | "invalid";
  inconsistent: boolean;
  isLoss: boolean;
  errors: string[];
  warnings: string[];
}

const CURRENCY_PATTERNS: Array<[RegExp, string]> = [
  [/₹|\binr\b|\brs\.?(?=\s|\d|-|\(|$)/gi, "INR"],
  [/\$|\busd\b/gi, "USD"],
  [/€|\beur\b/gi, "EUR"],
  [/£|\bgbp\b/gi, "GBP"],
  [/\baed\b/gi, "AED"],
  [/\bsgd\b/gi, "SGD"],
];

const PLACEHOLDER_RE = /^(?:-|—|–|n\/a|na|null|none|tbd)$/i;

const COST_TO_INFLUENCER_HEADER_RE =
  /^(cost\s*to\s*influencer|influencer\s*(cost|fee|payout)|creator\s*(cost|fee|payout)|talent\s*fee|cost\s*to\s*agency|agency\s*(cost|payout)|campaign\s*(cost|payout)|deal\s*(cost|payout)|payout|cost)$/i;

const COST_TO_CLIENT_HEADER_RE =
  /^(cost\s*to\s*client|client\s*price|client\s*cost|client\s*fee|client\s*budget|budget)$/i;

const PROFIT_HEADER_RE =
  /^(profit|estimated\s*profit|net\s*profit|agency\s*profit|margin)$/i;

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/[_\-./\\|()[\]{}:;'"!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses currency-formatted and abbreviated numeric strings, supporting
 * zero (`0`), Indian/international suffixes (`K`, `L`, `Cr`, `M`, `B`),
 * and negative amounts (`-₹5,000`, `₹-5,000`, `(₹5,000)`).
 */
export function parseFinancialCell(
  raw: unknown,
  defaultCurrency: string | null = null,
): ParsedFinancialValue {
  if (raw === null || raw === undefined) return { amount: null, currency: null };
  const txt = String(raw).trim();
  if (!txt || PLACEHOLDER_RE.test(txt)) return { amount: null, currency: null };

  let isNegative = false;
  let working = txt;

  // Accounting negative notation: (₹5,000) or ($1,200)
  if (/^\(.*\)$/.test(working)) {
    isNegative = true;
    working = working.slice(1, -1).trim();
  }

  let detectedCurrency: string | null = null;
  for (const [pattern, code] of CURRENCY_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(working)) {
      detectedCurrency = code;
      working = working.replace(pattern, " ").trim();
      break;
    }
  }

  // Handle leading sign after currency symbol is stripped (e.g. "₹ -5,000" or "- 5000")
  working = working.replace(/[,\s_]/g, "");
  if (working.startsWith("-")) {
    isNegative = !isNegative;
    working = working.slice(1);
  } else if (working.startsWith("+")) {
    working = working.slice(1);
  }

  const match = working.match(
    /^(\d+(?:\.\d+)?)(k|m|b|l|lac|lakh|lakhs|cr|crore|crores)?$/i,
  );
  if (!match) {
    return { amount: null, currency: null, error: `Invalid financial amount "${txt}"` };
  }

  const base = Number(match[1]);
  if (!Number.isFinite(base)) {
    return { amount: null, currency: null, error: `Invalid financial amount "${txt}"` };
  }

  const suffix = (match[2] ?? "").toLowerCase();
  let multiplier = 1;
  if (suffix === "k") multiplier = 1_000;
  else if (suffix === "m") multiplier = 1_000_000;
  else if (suffix === "b") multiplier = 1_000_000_000;
  else if (suffix === "l" || suffix === "lac" || suffix === "lakh" || suffix === "lakhs") {
    multiplier = 100_000;
  } else if (suffix === "cr" || suffix === "crore" || suffix === "crores") {
    multiplier = 10_000_000;
  }

  const rounded = Math.round(base * multiplier * 100) / 100;
  const amount = isNegative && rounded !== 0 ? -rounded : rounded;

  return {
    amount,
    currency: detectedCurrency ?? (defaultCurrency || null),
  };
}

function findRawHeaderValue(
  raw: Record<string, string>,
  headerPattern: RegExp,
  mapping?: ColumnMappingRecord,
  mappedTarget?: string,
): string | null {
  if (mapping && mappedTarget) {
    for (const [col, target] of Object.entries(mapping)) {
      if (target === mappedTarget && typeof raw[col] === "string" && raw[col].trim()) {
        return raw[col].trim();
      }
    }
  }
  for (const [col, val] of Object.entries(raw)) {
    if (typeof val !== "string" || !val.trim()) continue;
    if (headerPattern.test(normalizeHeaderKey(col))) {
      return val.trim();
    }
  }
  return null;
}

function roundMoney(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Deterministically computes and validates row-level campaign financials:
 *   Profit = Cost to Client - Cost to Influencer
 *   Cost to Influencer = Cost to Client - Profit
 *   Cost to Client = Cost to Influencer + Profit
 *
 * - Treats 0 as valid (not missing).
 * - Derives missing value only when exactly two valid values are present.
 * - Flags inconsistent 3-value rows without overwriting original values.
 */
export function computeRowFinancials(
  raw: Record<string, string>,
  mapping?: ColumnMappingRecord,
  defaultCurrency: string | null = null,
): RowFinancialCalculation {
  const rawCost = findRawHeaderValue(
    raw,
    COST_TO_INFLUENCER_HEADER_RE,
    mapping,
    "__deal_payout__",
  );
  const rawClient = findRawHeaderValue(
    raw,
    COST_TO_CLIENT_HEADER_RE,
    mapping,
    "__deal_client_price__",
  );
  const rawProfit = findRawHeaderValue(raw, PROFIT_HEADER_RE, mapping, "__deal_profit__");

  const parsedCost = parseFinancialCell(rawCost, defaultCurrency);
  const parsedClient = parseFinancialCell(rawClient, defaultCurrency);
  const parsedProfit = parseFinancialCell(rawProfit, defaultCurrency);

  const errors: string[] = [];
  const warnings: string[] = [];

  if (parsedCost.error) errors.push(`Cost to Influencer: ${parsedCost.error}`);
  if (parsedClient.error) errors.push(`Cost to Client: ${parsedClient.error}`);
  if (parsedProfit.error) errors.push(`Profit: ${parsedProfit.error}`);

  if (parsedCost.amount !== null && parsedCost.amount < 0) {
    errors.push("Cost to Influencer cannot be negative.");
  }
  if (parsedClient.amount !== null && parsedClient.amount < 0) {
    errors.push("Cost to Client cannot be negative.");
  }

  const currency =
    parsedClient.currency ?? parsedCost.currency ?? parsedProfit.currency ?? (defaultCurrency || null);

  if (errors.length > 0) {
    return {
      costToInfluencer: parsedCost.amount,
      costToClient: parsedClient.amount,
      profit: parsedProfit.amount,
      currency,
      derivedField: null,
      status: "invalid",
      inconsistent: false,
      isLoss: parsedProfit.amount !== null && parsedProfit.amount < 0,
      errors,
      warnings,
    };
  }

  let costToInfluencer = parsedCost.amount;
  let costToClient = parsedClient.amount;
  let profit = parsedProfit.amount;
  let derivedField: FinancialFieldName | null = null;
  let inconsistent = false;

  const hasCost = costToInfluencer !== null;
  const hasClient = costToClient !== null;
  const hasProfit = profit !== null;
  const validCount = Number(hasCost) + Number(hasClient) + Number(hasProfit);

  let originalProfit: number | null = null;
  let expectedProfitVal: number | null = null;
  let profitDifference: number | null = null;

  if (validCount === 3) {
    const expectedProfit = roundMoney(costToClient! - costToInfluencer!);
    if (Math.abs(expectedProfit - profit!) > 0.01) {
      inconsistent = true;
      originalProfit = profit!;
      expectedProfitVal = expectedProfit;
      profitDifference = roundMoney(profit! - expectedProfit);
      warnings.push(
        `Financial mismatch detected: Original Profit (${profit}), Expected Profit (${expectedProfit}), Difference (${profitDifference}). Original values preserved.`,
      );
    }
  } else if (validCount === 2) {
    if (!hasProfit && hasClient && hasCost) {
      profit = roundMoney(costToClient! - costToInfluencer!);
      derivedField = "profit";
    } else if (!hasCost && hasClient && hasProfit) {
      const derivedCost = roundMoney(costToClient! - profit!);
      if (derivedCost < 0) {
        warnings.push(
          `Derived Cost to Influencer (${derivedCost}) is negative from Cost to Client (${costToClient}) - Profit (${profit}).`,
        );
      } else {
        costToInfluencer = derivedCost;
        derivedField = "costToInfluencer";
      }
    } else if (!hasClient && hasCost && hasProfit) {
      const derivedClient = roundMoney(costToInfluencer! + profit!);
      if (derivedClient < 0) {
        warnings.push(
          `Derived Cost to Client (${derivedClient}) is negative from Cost to Influencer (${costToInfluencer}) + Profit (${profit}).`,
        );
      } else {
        costToClient = derivedClient;
        derivedField = "costToClient";
      }
    }
  }

  const isLoss = profit !== null && profit < 0;
  const status: RowFinancialCalculation["status"] = inconsistent
    ? "inconsistent"
    : derivedField !== null
      ? "auto_calculated"
      : validCount === 3
        ? "complete"
        : "incomplete";

  return {
    costToInfluencer,
    costToClient,
    profit,
    ...(inconsistent ? { originalProfit, expectedProfit: expectedProfitVal, profitDifference } : {}),
    currency,
    derivedField,
    status,
    inconsistent,
    isLoss,
    errors,
    warnings,
  };
}
