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

type ResolvedRowStatus = {
  tone: StatusTone;
  headline: string;
  outcome: string;
  outcomeTone: StatusTone;
  duplicateDetail: string | null;
  issues: { tone: "amber" | "red"; text: string; hint?: string }[];
  matchedName: string | null;
  matchedHandle: string | null;
};

function toPlainEnglishIssue(rawMsg: string): { text: string; hint?: string } {
  const friendly = friendlyValidationMessage(rawMsg);
  const lower = friendly.toLowerCase();

  if (/follower|followers/.test(lower) && /(invalid|number|numeric|parse|format|negative)/.test(lower)) {
    return { text: "Invalid follower count", hint: "Enter a whole number or shorthand like 50K." };
  }
  if (/name/.test(lower) && /(missing|required|empty)/.test(lower)) {
    return { text: "Name is missing", hint: "Add the creator's display name." };
  }
  if (/(social|instagram|handle|profile)/.test(lower) && /(missing|required|no\b)/.test(lower)) {
    return { text: "Social profile is missing", hint: "Add an Instagram @handle or profile link." };
  }
  if (/(post|reel|video|url|link)/.test(lower) && /(invalid|unsupported|could not)/.test(lower)) {
    return { text: "Invalid post link", hint: "Use a valid Instagram Reel or post URL." };
  }
  if (/email/.test(lower) && /invalid/.test(lower)) {
    return { text: "Invalid email address", hint: "Check the email format (e.g. name@domain.com)." };
  }
  if (/(phone|whatsapp)/.test(lower) && /invalid/.test(lower)) {
    return { text: "Invalid phone number", hint: "Include a valid 7–15 digit phone number." };
  }
  return { text: friendly };
}

function resolveRowStatus(
  row: AnalyzedImportRow,
  isWarning: boolean,
  confirmedMatch?: string,
): ResolvedRowStatus {
  const errorIssues = row.errors.map((e) => ({ tone: "red" as const, ...toPlainEnglishIssue(e) }));
  const rawWarnings = [...row.warnings];
  if (isWarning && row.duplicatePostMatch?.reason) {
    rawWarnings.unshift(row.duplicatePostMatch.reason);
  }
  const warningIssues = rawWarnings.map((w) => ({ tone: "amber" as const, ...toPlainEnglishIssue(w) }));
  const issues = [...errorIssues, ...warningIssues];

  const duplicateDetail =
    !isWarning && row.matchReason ? friendlyValidationMessage(row.matchReason) : null;

  const matchedName = row.matchedInfluencerName ?? null;
  const matchedHandle: string | null = null;

  if (row.excluded) {
    return {
      tone: "gray",
      headline: "Excluded from import",
      outcome: "Will skip",
      outcomeTone: "gray",
      duplicateDetail,
      issues,
      matchedName,
      matchedHandle,
    };
  }

  if (row.classification === "invalid") {
    return {
      tone: "red",
      headline: errorIssues[0]?.text ?? "Invalid data",
      outcome: "Will skip",
      outcomeTone: "red",
      duplicateDetail,
      issues,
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
      matchedName,
      matchedHandle,
    };
  }

  if (row.classification === "requires_review" || isWarning || warningIssues.length > 0) {
    return {
      tone: "amber",
      headline: warningIssues[0]?.text ?? "Missing information",
      outcome: row.classification === "new" ? "Will add" : "Will save for review",
      outcomeTone: row.classification === "new" ? "green" : "amber",
      duplicateDetail,
      issues,
      matchedName,
      matchedHandle,
    };
  }

  return {
    tone: "green",
    headline: "Ready to import",
    outcome: "Will add",
    outcomeTone: "green",
    duplicateDetail,
    issues,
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
}: {
  row: AnalyzedImportRow;
  isWarning: boolean;
  confirmedMatch?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const status = resolveRowStatus(row, isWarning, confirmedMatch);

  const fin = row.financial;
  const hasFinancialSummary = Boolean(
    fin && (fin.costToClient !== null || fin.costToInfluencer !== null || fin.profit !== null),
  );

  const hasDetails = Boolean(
    status.matchedName ||
      status.matchedHandle ||
      status.duplicateDetail ||
      status.issues.length > 0 ||
      hasFinancialSummary,
  );

  return (
    <div className="min-w-0 text-xs">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((prev) => !prev)}
        aria-expanded={hasDetails ? expanded : undefined}
        disabled={!hasDetails}
        className={`group flex h-8 w-full items-center justify-between gap-2.5 rounded-lg px-2 text-left transition-colors duration-150 ${
          hasDetails
            ? "cursor-pointer hover:bg-[#F4F4F5]/80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FF7A1A]"
            : "cursor-default"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <StatusIcon tone={status.tone} />
          <span className="truncate font-medium text-[#18181B]">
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

              {hasFinancialSummary && fin && (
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
                </div>
              )}

              {status.issues.map((issue, idx) => (
                <div
                  key={`issue-${idx}`}
                  className={issue.tone === "red" ? "text-rose-700" : "text-amber-800"}
                >
                  <span>{issue.text}</span>
                  {issue.hint && (
                    <span className="text-[#64748B]"> — {issue.hint}</span>
                  )}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
