import type { ColumnMappingRecord } from "./mapper";

export type DealPaymentStatus = "pending" | "partly_paid" | "paid";

export interface NormalizedPaymentStatus {
  status: DealPaymentStatus;
  isSupported: boolean;
  isEmpty: boolean;
  warning?: string;
}

const EMPTY_RE = /^(?:-|—|–|n\/a|na|null|none)$/i;

const PAID_RE = /^(?:paid|completed|settled|full(?:y)?\s*paid|payment\s*done|done)$/i;
const PARTLY_PAID_RE = /^(?:partly[\s_]*paid|partial(?:ly)?\s*paid|partial|part\s*paid|advance\s*paid)$/i;
const PENDING_RE = /^(?:pending|unpaid|not\s*paid|due|awaiting(?:\s*payment)?|processing|in\s*progress|on\s*hold|hold)$/i;
const INVOICE_STATUS_RE = /\binvoice\b/i;

const PAYMENT_STATUS_HEADER_RE = /^(?:payment\s*status|payout\s*status)$/i;

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/[_\-./\\|()[\]{}:;'"!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractPaymentStatusRaw(
  raw: Record<string, string>,
  mapping?: ColumnMappingRecord,
): string | null {
  if (mapping) {
    for (const [col, target] of Object.entries(mapping)) {
      if (target === "__deal_payment_status__" && typeof raw[col] === "string" && raw[col].trim()) {
        return raw[col].trim();
      }
    }
  }
  for (const [col, val] of Object.entries(raw)) {
    if (typeof val !== "string" || !val.trim()) continue;
    if (PAYMENT_STATUS_HEADER_RE.test(normalizeHeaderKey(col))) {
      return val.trim();
    }
  }
  return null;
}

const INVOICE_LINK_HEADER_RE = /^(?:invoice\s*(?:link|url))$/i;
const INVOICE_RECEIVED_RE = /\binvoice\s*received\b/i;

export function extractInvoiceLinkRaw(
  raw: Record<string, string>,
  mapping?: ColumnMappingRecord,
): string | null {
  if (mapping) {
    for (const [col, target] of Object.entries(mapping)) {
      if (target === "__deal_invoice_url__" && typeof raw[col] === "string" && raw[col].trim()) {
        return raw[col].trim();
      }
    }
  }
  for (const [col, val] of Object.entries(raw)) {
    if (typeof val !== "string" || !val.trim()) continue;
    if (INVOICE_LINK_HEADER_RE.test(normalizeHeaderKey(col))) {
      return val.trim();
    }
  }
  return null;
}

export function isValidInvoiceUrl(raw: string | null | undefined): boolean {
  const txt = typeof raw === "string" ? raw.trim() : "";
  if (!txt || EMPTY_RE.test(txt)) return false;
  try {
    const parsed = new URL(txt);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

export interface PaymentInvoiceValidation {
  paymentStatus: NormalizedPaymentStatus;
  invoiceUrl: string | null;
  warnings: string[];
}

/**
 * Deterministic cross-column validation between Payment Status and Invoice Link:
 * - "Invoice Received": requires a valid http(s) Invoice Link; flags missing or invalid links.
 * - "Pending": empty/placeholder/invalid links are ignored; valid links trigger a status mismatch warning.
 */
export function validatePaymentAndInvoice(
  raw: Record<string, string>,
  mapping?: ColumnMappingRecord,
): PaymentInvoiceValidation {
  const rawPay = extractPaymentStatusRaw(raw, mapping);
  const paymentStatus = normalizePaymentStatus(rawPay);
  const rawInvoice = extractInvoiceLinkRaw(raw, mapping);
  const trimmedInvoice = typeof rawInvoice === "string" ? rawInvoice.trim() : "";
  const isPlaceholderOrEmpty = !trimmedInvoice || EMPTY_RE.test(trimmedInvoice);
  const hasValidUrl = !isPlaceholderOrEmpty && isValidInvoiceUrl(trimmedInvoice);

  const warnings: string[] = [];
  if (paymentStatus.warning) {
    warnings.push(paymentStatus.warning);
  }

  const isInvoiceReceived = Boolean(rawPay && INVOICE_RECEIVED_RE.test(rawPay));
  if (isInvoiceReceived) {
    if (isPlaceholderOrEmpty) {
      warnings.push(
        "Payment status says Invoice Received, but the Invoice Link is missing. Add the invoice link before importing.",
      );
    } else if (!hasValidUrl) {
      warnings.push(
        "Payment status says Invoice Received, but the Invoice Link is not a valid web link (for example, https://...).",
      );
    }
  } else if (paymentStatus.status === "pending" && paymentStatus.isSupported) {
    if (hasValidUrl) {
      warnings.push(
        "An Invoice Link is present while Payment Status is Pending. Confirm whether the status should be updated.",
      );
    }
  }

  return {
    paymentStatus,
    invoiceUrl: hasValidUrl ? trimmedInvoice : null,
    warnings,
  };
}

/**
 * Normalizes spreadsheet payment status against the DB enum
 * (`pending`, `partly_paid`, `paid`).
 *
 * - Never marks invoice statuses (e.g. "Invoice Received") as "paid".
 * - Flags unsupported values for manual review while defaulting safely to "pending".
 */
export function normalizePaymentStatus(raw: string | null | undefined): NormalizedPaymentStatus {
  const txt = typeof raw === "string" ? raw.trim() : "";
  if (!txt || EMPTY_RE.test(txt)) {
    return { status: "pending", isSupported: true, isEmpty: true };
  }

  if (INVOICE_STATUS_RE.test(txt)) {
    return {
      status: "pending",
      isSupported: false,
      isEmpty: false,
      warning: `Payment status "${txt}" reflects an invoice state, not a completed payment — defaulted to "pending" for manual review.`,
    };
  }

  if (PARTLY_PAID_RE.test(txt)) {
    return { status: "partly_paid", isSupported: true, isEmpty: false };
  }
  if (PAID_RE.test(txt)) {
    return { status: "paid", isSupported: true, isEmpty: false };
  }
  if (PENDING_RE.test(txt)) {
    return { status: "pending", isSupported: true, isEmpty: false };
  }

  return {
    status: "pending",
    isSupported: false,
    isEmpty: false,
    warning: `Unsupported payment status "${txt}" — defaulted to "pending" for manual review.`,
  };
}
