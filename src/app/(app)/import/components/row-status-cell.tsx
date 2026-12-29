"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { inr } from "@/lib/format";
import { friendlyValidationMessage } from "@/lib/import/friendly-messages";
import type { AnalyzedImportRow } from "../types";

function formatDealAmount(amount: number | null, currency: string | null): string {
  if (amount === null) return "—";
  if (!currency || currency === "INR") return inr(amount);
  return `${currency} ${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

type StatusTone = "green" | "amber" | "red" | "gray";

type StructuredIssue = {
  field: string;
  value: string;
  reason: string;
  instruction: string;
  tone: "amber" | "red";
};

type ResolvedRowStatus = {
  tone: StatusTone;
  headline: string;
  outcome: string;
  outcomeTone: StatusTone;
  duplicateDetail: string | null;
  issues: { tone: "amber" | "red"; text: string; hint?: string }[];
  structuredIssues: StructuredIssue[];
  matchedName: string | null;
  matchedHandle: string | null;
};

function describeIssue(
  rawMsg: string,
  tone: "amber" | "red",
  column?: string,
  rawValue?: string,
): StructuredIssue {
  const friendly = friendlyValidationMessage(rawMsg);
  const lower = `${rawMsg} ${friendly}`.toLowerCase();
  const quoted = rawMsg.match(/"([^"]+)"/)?.[1];
  const value = rawValue !== undefined ? rawValue : (quoted ?? "");

  const inferField = (): string => {
    if (column && column.trim()) return column.trim();
    if (/follower|followers/.test(lower)) return "Followers";
    if (/name/.test(lower)) return "Influencer Name";
    if (/instagram/.test(lower)) return "Instagram Profile";
    if (/(post|reel|video)/.test(lower)) return "Reel Link";
    if (/client/.test(lower)) return "Cost to Client";
    if (/(payout|influencer cost|cost)/.test(lower)) return "Cost to Influencer";
    if (/profit/.test(lower)) return "Profit";
    if (/payment/.test(lower)) return "Payment Status";
    if (/invoice/.test(lower)) return "Invoice Link";
    if (/email/.test(lower)) return "Email";
    if (/(phone|whatsapp)/.test(lower)) return "Phone Number";
    if (/engagement/.test(lower)) return "Engagement Rate";
    return "Field";
  };

  const field = inferField();

  if (/follower|followers/.test(lower) && /negative/.test(lower)) {
    return {
      field,
      value,
      reason: "Follower count cannot be negative.",
      instruction: "Enter 0 or a positive whole number (e.g. 50000 or 50K).",
      tone,
    };
  }
  if (/follower|followers/.test(lower) && /(invalid|number|numeric|parse|format)/.test(lower)) {
    return {
      field,
      value,
      reason: "Value is not a valid follower number.",
      instruction: "Enter a whole number or shorthand like 50K or 1.5L.",
      tone,
    };
  }
  if (/name/.test(lower) && /(missing|required|empty)/.test(lower)) {
    return {
      field,
      value,
      reason: "Influencer name is required and cannot be blank.",
      instruction: "Enter the creator's display name.",
      tone,
    };
  }
  if (/post, reel, or story urls cannot be used as a profile/.test(lower)) {
    return {
      field,
      value,
      reason: "This is a post or reel link, not an Instagram profile link.",
      instruction: "Enter the creator's profile URL (instagram.com/username) or @username.",
      tone,
    };
  }
  if (/(social|instagram|handle|profile)/.test(lower) && /(missing|required|no\b)/.test(lower)) {
    return {
      field,
      value,
      reason: "An Instagram profile link or @username is required.",
      instruction: "Add the creator's Instagram profile URL or @username.",
      tone,
    };
  }
  if (/instagram/.test(lower) && /(invalid|not an instagram|unsupported|check)/.test(lower)) {
    return {
      field,
      value,
      reason: "Not a valid Instagram profile URL or username.",
      instruction: "Use a profile link like https://instagram.com/username or @username.",
      tone,
    };
  }
  if (/(post|reel|video)/.test(lower) && /(missing|required|empty)/.test(lower)) {
    return {
      field,
      value,
      reason: "A Reel or post link is required.",
      instruction: "Paste a valid Instagram Reel or post URL.",
      tone,
    };
  }
  if (/(post|reel|video|url|link)/.test(lower) && /(invalid|unsupported|could not)/.test(lower)) {
    return {
      field,
      value,
      reason: "Not a valid Instagram Reel or post link.",
      instruction: "Paste a valid URL like https://instagram.com/reel/...",
      tone,
    };
  }
  if (/(price|cost|profit|payout|amount)/.test(lower) && /negative/.test(lower)) {
    return {
      field,
      value,
      reason: "Amount cannot be negative.",
      instruction: "Enter 0 or a positive amount.",
      tone,
    };
  }
  if (/(price|cost|profit|payout|amount)/.test(lower) && /(invalid|number|numeric|currency)/.test(lower)) {
    return {
      field,
      value,
      reason: "Value is not a valid currency amount.",
      instruction: "Enter a number like 15000 or 15K, or leave it blank.",
      tone,
    };
  }
  if (/financial mismatch|inconsistent|does not match/.test(lower)) {
    return {
      field: "Financials",
      value,
      reason: "Client cost minus influencer cost does not match the entered profit.",
      instruction: "Update the amounts or click Continue with Existing Data.",
      tone,
    };
  }
  if (/payment status/.test(lower)) {
    return {
      field,
      value,
      reason: "Payment status is not recognized.",
      instruction: "Use Pending, Paid, Invoice Received, or leave it blank.",
      tone,
    };
  }
  if (/invoice/.test(lower)) {
    return {
      field,
      value,
      reason: "Not a valid invoice link.",
      instruction: "Paste a full URL starting with https:// or leave it blank.",
      tone,
    };
  }
  if (/email/.test(lower) && /invalid/.test(lower)) {
    return {
      field,
      value,
      reason: "Not a valid email address format.",
      instruction: "Enter an email like name@domain.com or leave it blank.",
      tone,
    };
  }
  if (/scientific notation/.test(lower)) {
    return {
      field,
      value,
      reason: "Phone number was cut off by spreadsheet formatting.",
      instruction: "Re-enter the full phone number.",
      tone,
    };
  }
  if (/(phone|whatsapp)/.test(lower) && /invalid/.test(lower)) {
    return {
      field,
      value,
      reason: "Not a valid phone number.",
      instruction: "Include a 7–15 digit phone number or leave it blank.",
      tone,
    };
  }
  if (/engagement/.test(lower)) {
    return {
      field,
      value,
      reason: "Engagement rate must be between 0% and 100%.",
      instruction: "Enter a percentage from 0 to 100 or leave it blank.",
      tone,
    };
  }

  return {
    field,
    value,
    reason: friendly,
    instruction: "Update this value and recheck.",
    tone,
  };
}

function resolveRowStatus(
  row: AnalyzedImportRow,
  isWarning: boolean,
  confirmedMatch?: string,
  isAutoCorrected?: boolean,
  isFinancialMismatchAccepted?: boolean,
): ResolvedRowStatus {
  const rawWarnings = [...row.warnings];
  if (isWarning && row.duplicatePostMatch?.reason) {
    rawWarnings.unshift(row.duplicatePostMatch.reason);
  }

  const seenIssueKeys = new Set<string>();
  const structuredIssues: StructuredIssue[] = [];
  const pushIssue = (issue: StructuredIssue) => {
    const key = `${issue.field.toLowerCase()}|${issue.value}|${issue.reason.toLowerCase()}`;
    if (seenIssueKeys.has(key)) return;
    seenIssueKeys.add(key);
    structuredIssues.push(issue);
  };

  if (row.cellIssues && row.cellIssues.length > 0) {
    for (const ci of row.cellIssues) {
      pushIssue(describeIssue(ci.reason, ci.severity === "error" ? "red" : "amber", ci.column, ci.value));
    }
  } else {
    for (const e of row.errors) {
      pushIssue(describeIssue(e, "red"));
    }
    for (const w of rawWarnings) {
      pushIssue(describeIssue(w, "amber"));
    }
  }

  const errorIssues = structuredIssues.filter((i) => i.tone === "red");
  const warningIssues = structuredIssues.filter((i) => i.tone === "amber");
  const issues = structuredIssues.map((i) => ({
    tone: i.tone,
    text: `${i.field}: ${i.reason}`,
    hint: i.instruction,
  }));

  const duplicateDetail =
    !isWarning && row.matchReason ? friendlyValidationMessage(row.matchReason) : null;

  const matchedName = row.matchedInfluencerName ?? null;
  const matchedHandle: string | null = null;

  if (row.excluded) {
    return {
      tone: "gray",
      headline: "Skipped for Now",
      outcome: "Skipped for Now",
      outcomeTone: "gray",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  if (row.classification === "invalid") {
    return {
      tone: "red",
      headline:
        errorIssues.length > 1
          ? `${errorIssues.length} fields need correction`
          : errorIssues.length === 1
            ? `${errorIssues[0].field} issue`
            : "Needs correction",
      outcome: "Needs correction",
      outcomeTone: "red",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  if (row.classification === "duplicate_in_file") {
    return {
      tone: "gray",
      headline: "Duplicate row in file",
      outcome: "Will skip",
      outcomeTone: "gray",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  if (row.classification === "existing") {
    return {
      tone: "green",
      headline: matchedName ? `Matches ${matchedName}` : "Existing profile",
      outcome: "Will link",
      outcomeTone: "green",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  if (row.classification === "potential_duplicate") {
    const confirmedAsNew = confirmedMatch === "";
    const confirmedExisting = Boolean(confirmedMatch);
    return {
      tone: confirmedAsNew || confirmedExisting ? "green" : "amber",
      headline: matchedName ? `Matches ${matchedName}` : "Potential duplicate",
      outcome: confirmedAsNew ? "Will add as new" : confirmedExisting ? "Will link" : "Will skip",
      outcomeTone: confirmedAsNew || confirmedExisting ? "green" : "amber",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  if (isFinancialMismatchAccepted && row.financial?.inconsistent && row.errors.length === 0) {
    return {
      tone: "amber",
      headline: "Warning Accepted",
      outcome: "Warning Accepted",
      outcomeTone: "amber",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  if (row.classification === "requires_review" || isWarning || warningIssues.length > 0) {
    return {
      tone: "amber",
      headline:
        warningIssues.length > 1
          ? `${warningIssues.length} items to review`
          : warningIssues.length === 1
            ? `${warningIssues[0].field} review`
            : "Needs review",
      outcome: row.classification === "new" ? "Will add" : "Needs correction",
      outcomeTone: row.classification === "new" ? "green" : "amber",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  if (isAutoCorrected) {
    return {
      tone: "green",
      headline: "Auto-corrected",
      outcome: "Auto-corrected",
      outcomeTone: "green",
      duplicateDetail,
      issues,
      structuredIssues,
      matchedName,
      matchedHandle,
    };
  }

  return {
    tone: "green",
    headline: "Ready to Import",
    outcome: "Ready to Import",
    outcomeTone: "green",
    duplicateDetail,
    issues,
    structuredIssues,
    matchedName,
    matchedHandle,
  };
}

const ICON_TONE: Record<StatusTone, string> = {
  green: "text-emerald-600",
  amber: "text-amber-600",
  red: "text-rose-600",
  gray: "text-[#64748B]",
};

const OUTCOME_BADGE: Record<StatusTone, string> = {
  green: "bg-emerald-50 text-emerald-700 border-emerald-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  red: "bg-rose-50 text-rose-700 border-rose-200",
  gray: "bg-[#F4F4F5] text-[#475569] border-[#E4E4E7]",
};

function StatusIcon({ tone }: { tone: StatusTone }) {
  if (tone === "green") {
    return (
      <svg className={`h-4 w-4 shrink-0 ${ICON_TONE.green}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.707-9.293a1 1 0 0 0-1.414-1.414L9 10.586 7.707 9.293a1 1 0 0 0-1.414 1.414l2 2a1 1 0 0 0 1.414 0l4-4Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  if (tone === "red") {
    return (
      <svg className={`h-4 w-4 shrink-0 ${ICON_TONE.red}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  if (tone === "amber") {
    return (
      <svg className={`h-4 w-4 shrink-0 ${ICON_TONE.amber}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  return (
    <svg className={`h-4 w-4 shrink-0 ${ICON_TONE.gray}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM6.75 9.25a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export function RowStatusCell({
  row,
  isWarning,
  confirmedMatch,
  isAutoCorrected,
  isFinancialMismatchAccepted,
}: {
  row: AnalyzedImportRow;
  isWarning: boolean;
  confirmedMatch?: string;
  isAutoCorrected?: boolean;
  isFinancialMismatchAccepted?: boolean;
}) {
  const [expanded, setExpanded] = useState(row.classification === "invalid");
  const prefersReducedMotion = useReducedMotion();
  const status = resolveRowStatus(row, isWarning, confirmedMatch, isAutoCorrected, isFinancialMismatchAccepted);

  const fin = row.financial;
  const hasFinancialIssue = Boolean(
    fin &&
      (fin.inconsistent ||
        fin.derivedField !== null ||
        fin.errors.length > 0 ||
        row.cellIssues?.some((ci) =>
          /cost|client|influencer|profit|price|payout/i.test(ci.column),
        )),
  );

  const hasDetails = Boolean(
    status.matchedName ||
      status.matchedHandle ||
      status.duplicateDetail ||
      status.structuredIssues.length > 0 ||
      hasFinancialIssue,
  );

  return (
    <div className="min-w-0 text-xs">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((prev) => !prev)}
        aria-expanded={hasDetails ? expanded : undefined}
        disabled={!hasDetails}
        className={`group flex min-h-8 w-full items-center justify-between gap-2.5 rounded-lg px-2 py-1 text-left transition-colors duration-150 ${
          hasDetails
            ? "cursor-pointer hover:bg-[#F4F4F5]/80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FF7A1A]"
            : "cursor-default"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <StatusIcon tone={status.tone} />
          <span className="whitespace-normal break-words font-medium leading-snug text-[#18181B]">
            {status.headline}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${OUTCOME_BADGE[status.outcomeTone]}`}
          >
            {status.outcome}
          </span>
          {hasDetails && (
            <svg
              className={`h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform duration-150 group-hover:text-[#18181B] ${
                expanded ? "rotate-180" : ""
              }`}
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m4 6 4 4 4-4" />
            </svg>
          )}
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && hasDetails && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="mt-1 space-y-1 border-l-2 border-[#E4E4E7] pl-3 py-0.5 text-[11px] leading-relaxed text-[#475569]">
              {(status.matchedName || status.matchedHandle) && (
                <div className="flex flex-wrap items-center gap-x-1.5 text-[#18181B]">
                  <span className="text-[#64748B]">Existing profile:</span>
                  <span className="font-medium">{status.matchedName ?? "Matched creator"}</span>
                  {status.matchedHandle && (
                    <span className="text-[#64748B]">@{status.matchedHandle.replace(/^@/, "")}</span>
                  )}
                </div>
              )}

              {status.duplicateDetail && (
                <div>{status.duplicateDetail}</div>
              )}

              {hasFinancialIssue && fin && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-[#E4E4E7] bg-[#F8F9FB] px-2 py-1 text-[11px] tabular-nums">
                  <span>
                    <span className="text-[#64748B]">Client: </span>
                    <strong className="font-medium text-[#18181B]">
                      {formatDealAmount(fin.costToClient, fin.currency)}
                    </strong>
                    {fin.derivedField === "costToClient" && (
                      <span className="ml-1 rounded border border-sky-200 bg-sky-50 px-1 py-0.2 text-[9px] font-medium text-sky-700">
                        Auto-calculated
                      </span>
                    )}
                  </span>
                  <span>
                    <span className="text-[#64748B]">Influencer: </span>
                    <strong className="font-medium text-[#18181B]">
                      {formatDealAmount(fin.costToInfluencer, fin.currency)}
                    </strong>
                    {fin.derivedField === "costToInfluencer" && (
                      <span className="ml-1 rounded border border-sky-200 bg-sky-50 px-1 py-0.2 text-[9px] font-medium text-sky-700">
                        Auto-calculated
                      </span>
                    )}
                  </span>
                  <span>
                    <span className="text-[#64748B]">Profit: </span>
                    <strong className={`font-medium ${fin.isLoss ? "text-[#DC2626]" : "text-[#15803D]"}`}>
                      {formatDealAmount(fin.profit, fin.currency)}
                      {fin.isLoss ? " (Loss)" : ""}
                    </strong>
                    {fin.derivedField === "profit" && (
                      <span className="ml-1 rounded border border-sky-200 bg-sky-50 px-1 py-0.2 text-[9px] font-medium text-sky-700">
                        Auto-calculated
                      </span>
                    )}
                  </span>
                  {fin.inconsistent && (
                    <span className="basis-full text-[11px] text-amber-800">
                      Financial mismatch: Original Profit{" "}
                      <strong>{formatDealAmount(fin.originalProfit ?? fin.profit, fin.currency)}</strong> · Expected{" "}
                      <strong>{formatDealAmount(fin.expectedProfit ?? null, fin.currency)}</strong> · Diff{" "}
                      <strong>{formatDealAmount(fin.profitDifference ?? null, fin.currency)}</strong>
                    </span>
                  )}
                </div>
              )}

              {status.structuredIssues.map((issue, idx) => (
                <div
                  key={`structured-issue-${idx}`}
                  className={`rounded-md border px-2.5 py-2 whitespace-normal break-words ${
                    issue.tone === "red"
                      ? "border-rose-200/80 bg-rose-50/60 text-rose-900"
                      : "border-amber-200/80 bg-amber-50/60 text-amber-950"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[#18181B]">{issue.field}</span>
                    {issue.value !== "" && (
                      <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-[#18181B] border border-black/10">
                        {issue.value}
                      </code>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug">{issue.reason}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[#52525B]">
                    {issue.instruction}
                  </p>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
