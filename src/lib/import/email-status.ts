import type { ColumnMappingRecord } from "./mapper";

export type DealEmailStatus = "unknown" | "not_sent" | "sent";

export interface NormalizedEmailStatus {
  status: DealEmailStatus;
  label: "Sent" | "Not Sent" | "Unknown";
  isSupported: boolean;
  isEmpty: boolean;
  warning?: string;
}

const EMPTY_RE = /^(?:-|—|–|n\/a|na|null|none|unknown)$/i;
const SENT_RE = /^(?:sent|yes|true|y|1|done|emailed|mailed|email\s*sent|mail\s*sent)$/i;
const NOT_SENT_RE = /^(?:not[\s_]*sent|unsent|no|false|n|0|pending|not\s*yet|to\s*send|not\s*emailed|not\s*mailed)$/i;
const EMAIL_STATUS_HEADER_RE = /^(?:email\s*status|mail\s*status|mail\s*sent|email\s*sent)$/i;

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/[_\-./\\|()[\]{}:;'"!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractEmailStatusRaw(
  raw: Record<string, string>,
  mapping?: ColumnMappingRecord,
): string | null {
  if (mapping) {
    for (const [col, target] of Object.entries(mapping)) {
      if (target === "__deal_email_status__" && typeof raw[col] === "string" && raw[col].trim()) {
        return raw[col].trim();
      }
    }
  }
  for (const [col, val] of Object.entries(raw)) {
    if (typeof val !== "string" || !val.trim()) continue;
    if (EMAIL_STATUS_HEADER_RE.test(normalizeHeaderKey(col))) {
      return val.trim();
    }
  }
  return null;
}

export function normalizeEmailStatus(raw: string | null | undefined): NormalizedEmailStatus {
  const txt = typeof raw === "string" ? raw.trim() : "";
  if (!txt || EMPTY_RE.test(txt)) {
    return { status: "unknown", label: "Unknown", isSupported: true, isEmpty: true };
  }
  if (SENT_RE.test(txt)) {
    return { status: "sent", label: "Sent", isSupported: true, isEmpty: false };
  }
  if (NOT_SENT_RE.test(txt)) {
    return { status: "not_sent", label: "Not Sent", isSupported: true, isEmpty: false };
  }
  return {
    status: "unknown",
    label: "Unknown",
    isSupported: false,
    isEmpty: false,
    warning: `Unsupported Email Status "${txt}" — saved as Unknown.`,
  };
}

export function formatEmailStatusLabel(status: string | null | undefined): "Sent" | "Not Sent" | "Unknown" {
  if (status === "sent") return "Sent";
  if (status === "not_sent") return "Not Sent";
  return "Unknown";
}
