"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PendingButton } from "@/components/ui/pending-button";
import { friendlyValidationMessage } from "@/lib/import/friendly-messages";
import type {
  DuplicateStrategy,
  ExecuteApiResponse,
  ImportCampaignOption,
  ImportDestinationMode,
  ParseApiResponse,
} from "../types";
import {
  IconAlertTriangle,
  IconCheck,
  IconDownload,
  IconInfo,
  IconSearch,
  IconShield,
} from "./import-icons";

export function StepConfirmImport({
  parseData,
  destinationMode,
  onDestinationModeChange,
  brands,
  campaigns,
  members,
  campaignName,
  onCampaignNameChange,
  campaignBrandId,
  onCampaignBrandIdChange,
  campaignStartDate,
  onCampaignStartDateChange,
  campaignEndDate,
  onCampaignEndDateChange,
  campaignPocId,
  onCampaignPocIdChange,
  campaignObjective,
  onCampaignObjectiveChange,
  selectedCampaignId,
  onSelectedCampaignIdChange,
  duplicateStrategy,
  totalSelected,
  newProfilesCount,
  existingProfilesCount,
  skippedCount,
  unresolvedErrorsCount,
  busy,
  isViewer,
  execResult,
  onBack,
  onCancel,
  onConfirmImport,
  onResetWizard,
}: {
  parseData: ParseApiResponse;
  destinationMode: ImportDestinationMode;
  onDestinationModeChange: (m: ImportDestinationMode) => void;
  brands: { id: string; name: string }[];
  campaigns: ImportCampaignOption[];
  members: { user_id: string; name: string }[];
  campaignName: string;
  onCampaignNameChange: (v: string) => void;
  campaignBrandId: string;
  onCampaignBrandIdChange: (v: string) => void;
  campaignStartDate: string;
  onCampaignStartDateChange: (v: string) => void;
  campaignEndDate: string;
  onCampaignEndDateChange: (v: string) => void;
  campaignPocId: string;
  onCampaignPocIdChange: (v: string) => void;
  campaignObjective: string;
  onCampaignObjectiveChange: (v: string) => void;
  selectedCampaignId: string;
  onSelectedCampaignIdChange: (id: string) => void;
  duplicateStrategy: DuplicateStrategy;
  totalSelected: number;
  newProfilesCount: number;
  existingProfilesCount: number;
  skippedCount: number;
  unresolvedErrorsCount: number;
  busy: boolean;
  isViewer: boolean;
  execResult: ExecuteApiResponse | null;
  onBack: () => void;
  onCancel: () => void;
  onConfirmImport: () => void;
  onResetWizard: () => void;
}) {
  const [campaignQuery, setCampaignQuery] = useState("");

  const filteredCampaigns = useMemo(() => {
    const q = campaignQuery.trim().toLowerCase();
    if (!q) return campaigns;
    return campaigns.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.brandName ?? "").toLowerCase().includes(q),
    );
  }, [campaigns, campaignQuery]);

  const dealsToCreateCount =
    destinationMode === "none" ? 0 : newProfilesCount + existingProfilesCount;

  const existingRuleExplanation =
    duplicateStrategy === "merge"
      ? "Missing fields on existing profiles will be filled in; existing non-empty values remain untouched."
      : duplicateStrategy === "update"
        ? "Existing profiles will be updated with matching values from this spreadsheet."
        : "Existing profiles will remain completely unchanged and will only be linked to the selected campaign.";

  // Completion Screen
  if (execResult) {
    const linkedExisting = execResult.updated + execResult.merged;
    return (
      <div className="space-y-5">
        <section className="rounded-xl border border-[#22C55E]/30 bg-[#141418] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#22C55E]/15 text-[#22C55E]">
                <IconCheck className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-[#F4F4F5]">Import Completed</h2>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Processed {execResult.totalProcessed.toLocaleString("en-IN")} records in{" "}
                  {(execResult.durationMs / 1000).toFixed(2)}s
                  {execResult.campaign ? ` · Linked to ${execResult.campaign.name}` : ""}.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {execResult.campaign && (
                <Link
                  href={`/campaigns/${execResult.campaign.id}`}
                  className="inline-flex h-9 items-center rounded-lg bg-[#FF7A1A] px-4 text-sm font-semibold text-[#0C0C0F] transition hover:brightness-110"
                >
                  View Campaign
                </Link>
              )}
              <Link
                href="/influencers"
                className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-4 text-sm font-medium text-[#F4F4F5] transition hover:border-zinc-600"
              >
                View Influencers
              </Link>
              <button
                type="button"
                onClick={onResetWizard}
                className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-transparent px-3.5 text-sm font-medium text-[#A1A1AA] transition hover:text-[#F4F4F5]"
              >
                Start Another Import
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[#27272A] bg-[#0C0C0F] p-3.5">
              <div className="text-xs text-[#A1A1AA]">Created</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[#22C55E]">
                {execResult.created}
              </div>
            </div>
            <div className="rounded-lg border border-[#27272A] bg-[#0C0C0F] p-3.5">
              <div className="text-xs text-[#A1A1AA]">Existing Linked / Updated</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[#38BDF8]">
                {linkedExisting}
              </div>
            </div>
            <div className="rounded-lg border border-[#27272A] bg-[#0C0C0F] p-3.5">
              <div className="text-xs text-[#A1A1AA]">Skipped</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[#A1A1AA]">
                {execResult.skipped}
              </div>
            </div>
            <div className="rounded-lg border border-[#27272A] bg-[#0C0C0F] p-3.5">
              <div className="text-xs text-[#A1A1AA]">Failed</div>
              <div
                className={`mt-1 text-2xl font-semibold tabular-nums ${
                  execResult.failed > 0 ? "text-[#EF4444]" : "text-[#F4F4F5]"
                }`}
              >
                {execResult.failed}
              </div>
            </div>
          </div>

          {execResult.failedRows.length > 0 && (
            <div role="alert" className="mt-5 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 p-4">
              <div className="mb-2 text-xs font-semibold text-[#EF4444]">
                Failed Records ({execResult.failedRows.length})
              </div>
              <ul className="max-h-44 space-y-1 overflow-y-auto text-xs text-[#F4F4F5]">
                {execResult.failedRows.map((fr) => (
                  <li key={fr.rowNumber}>
                    <span className="text-[#A1A1AA]">Row #{fr.rowNumber}</span> (
                    {fr.name || fr.handle || "Unnamed"}): {friendlyValidationMessage(fr.reason)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#27272A] pt-4">
            <a
              href={`/api/imports/jobs/${execResult.jobId}?download=all`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#1C1C21] px-3 text-xs font-medium text-[#F4F4F5] hover:border-zinc-600"
            >
              <IconDownload className="h-3.5 w-3.5" />
              Download Import Report
            </a>
            {execResult.failed > 0 && (
              <a
                href={`/api/imports/jobs/${execResult.jobId}?download=failed`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/20"
              >
                <IconDownload className="h-3.5 w-3.5" />
                Download Failed Records
              </a>
            )}
          </div>
        </section>
      </div>
    );
  }

  // Confirmation Screen
  return (
    <div className="grid gap-6 pb-24 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        {/* Destination Selection */}
        <section className="rounded-xl border border-[#27272A] bg-[#141418] p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#F4F4F5]">Import Destination</h2>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Choose whether to add creators only to your directory or link them to a campaign.
            </p>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  mode: "none" as const,
                  title: "Directory Only",
                  desc: "Save creators to your workspace directory without creating campaign deals.",
                },
                {
                  mode: "new" as const,
                  title: "Create New Campaign",
                  desc: "Create a new campaign and automatically add all imported creators.",
                },
                {
                  mode: "existing" as const,
                  title: "Existing Campaign",
                  desc: "Link imported creators as deals in an active or planning campaign.",
                },
              ]
            ).map((opt) => {
              const selected = destinationMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => onDestinationModeChange(opt.mode)}
                  className={`rounded-xl border p-3.5 text-left transition-colors ${
                    selected
                      ? "border-[#FF7A1A] bg-[#1C1C21]"
                      : "border-[#27272A] bg-[#0C0C0F]/60 hover:border-zinc-600"
                  }`}
                >
                  <div className="text-[13px] font-semibold text-[#F4F4F5]">{opt.title}</div>
                  <div className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">{opt.desc}</div>
                </button>
              );
            })}
          </div>

          {destinationMode === "new" && (
            <div className="grid gap-3.5 border-t border-[#27272A] pt-4 sm:grid-cols-2">
              <div>
                <label htmlFor="new-campaign-name" className="block text-xs font-medium text-[#F4F4F5]">
                  Campaign Name *
                </label>
                <input
                  id="new-campaign-name"
                  value={campaignName}
                  onChange={(e) => onCampaignNameChange(e.target.value)}
                  placeholder="e.g. December South Creators"
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="new-campaign-brand" className="block text-xs font-medium text-[#F4F4F5]">
                  Brand *
                </label>
                <select
                  id="new-campaign-brand"
                  value={campaignBrandId}
                  onChange={(e) => onCampaignBrandIdChange(e.target.value)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                >
                  <option value="">Choose a brand…</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="new-campaign-start" className="block text-xs font-medium text-[#A1A1AA]">
                  Start Date
                </label>
                <input
                  id="new-campaign-start"
                  type="date"
                  value={campaignStartDate}
                  onChange={(e) => onCampaignStartDateChange(e.target.value)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="new-campaign-end" className="block text-xs font-medium text-[#A1A1AA]">
                  End Date
                </label>
                <input
                  id="new-campaign-end"
                  type="date"
                  value={campaignEndDate}
                  onChange={(e) => onCampaignEndDateChange(e.target.value)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="new-campaign-poc" className="block text-xs font-medium text-[#A1A1AA]">
                  Campaign POC
                </label>
                <select
                  id="new-campaign-poc"
                  value={campaignPocId}
                  onChange={(e) => onCampaignPocIdChange(e.target.value)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] focus:border-[#FF7A1A] focus:outline-none"
                >
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>{m.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="new-campaign-objective" className="block text-xs font-medium text-[#A1A1AA]">
                  Objective / Notes
                </label>
                <input
                  id="new-campaign-objective"
                  value={campaignObjective}
                  onChange={(e) => onCampaignObjectiveChange(e.target.value)}
                  placeholder="e.g. Regional awareness campaign"
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] px-3 text-sm text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
                />
              </div>
            </div>
          )}

          {destinationMode === "existing" && (
            <div className="space-y-3 border-t border-[#27272A] pt-4">
              <div className="relative">
                <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1AA]" />
                <input
                  value={campaignQuery}
                  onChange={(e) => setCampaignQuery(e.target.value)}
                  placeholder="Filter campaigns by name or brand…"
                  className="h-9 w-full rounded-lg border border-[#27272A] bg-[#0C0C0F] pl-8 pr-3 text-xs text-[#F4F4F5] placeholder:text-zinc-500 focus:border-[#FF7A1A] focus:outline-none"
                />
              </div>

              {filteredCampaigns.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#A1A1AA]">
                  No matching campaigns found.
                </p>
              ) : (
                <div className="max-h-56 divide-y divide-[#27272A] overflow-y-auto rounded-lg border border-[#27272A] bg-[#0C0C0F]">
                  {filteredCampaigns.map((c) => {
                    const selected = selectedCampaignId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectedCampaignIdChange(c.id)}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition-colors ${
                          selected ? "bg-[#FF7A1A]/10" : "hover:bg-[#1C1C21]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#F4F4F5]">{c.name}</div>
                          <div className="truncate text-[11px] text-[#A1A1AA]">
                            {c.brandName || "No brand"} · {c.status}
                          </div>
                        </div>
                        {selected && <IconCheck className="h-4 w-4 shrink-0 text-[#FF7A1A]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Existing Record Handling Notice */}
        <section className="flex items-start gap-3 rounded-xl border border-[#27272A] bg-[#141418] p-4">
          <IconShield className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
          <div className="text-xs leading-relaxed text-[#A1A1AA]">
            <div className="font-medium text-[#F4F4F5]">How existing records will be handled</div>
            <p className="mt-0.5">{existingRuleExplanation}</p>
          </div>
        </section>
      </div>

      {/* Right Summary Panel */}
      <aside className="space-y-4">
        <div className="rounded-xl border border-[#27272A] bg-[#141418] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-[#F4F4F5]">Import Summary</h3>
            <p className="mt-0.5 truncate text-xs text-[#A1A1AA]" title={parseData.fileName}>
              {parseData.fileName}
            </p>
          </div>

          <dl className="space-y-2.5 border-t border-[#27272A] pt-3.5 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-[#A1A1AA]">Total selected influencers</dt>
              <dd className="font-semibold tabular-nums text-[#F4F4F5]">{totalSelected}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#A1A1AA]">New profiles to create</dt>
              <dd className="font-semibold tabular-nums text-[#22C55E]">{newProfilesCount}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#A1A1AA]">Existing profiles to reuse</dt>
              <dd className="font-semibold tabular-nums text-[#38BDF8]">{existingProfilesCount}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#A1A1AA]">Campaign deals to create</dt>
              <dd className="font-semibold tabular-nums text-[#F4F4F5]">{dealsToCreateCount}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#A1A1AA]">Skipped / excluded rows</dt>
              <dd className="font-semibold tabular-nums text-[#A1A1AA]">{skippedCount}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#A1A1AA]">Unresolved errors</dt>
              <dd
                className={`font-semibold tabular-nums ${
                  unresolvedErrorsCount > 0 ? "text-[#EF4444]" : "text-[#A1A1AA]"
                }`}
              >
                {unresolvedErrorsCount}
              </dd>
            </div>
          </dl>

          {unresolvedErrorsCount > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-2.5 text-[11px] text-[#F59E0B]">
              <IconAlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Invalid rows will be skipped automatically during execution.</span>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-[#27272A] bg-[#0C0C0F] p-2.5 text-[11px] text-[#A1A1AA]">
            <IconInfo className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
            <span>Nothing has been written to Thunder yet.</span>
          </div>
        </div>
      </aside>

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#27272A] bg-[#141418]/95 px-4 py-3 shadow-2xl backdrop-blur-md lg:col-span-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onBack}
            className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-[#1C1C21] px-3.5 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-zinc-600 disabled:opacity-50"
          >
            Back
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex h-9 items-center rounded-lg border border-[#27272A] bg-transparent px-3.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#F4F4F5] disabled:opacity-50"
          >
            Cancel
          </button>
        </div>

        <PendingButton
          pending={busy}
          type="button"
          disabled={isViewer || totalSelected === 0}
          onClick={onConfirmImport}
          className="inline-flex h-9 items-center justify-center rounded-lg bg-[#FF7A1A] px-5 text-sm font-semibold text-[#0C0C0F] transition hover:brightness-110 disabled:opacity-50"
        >
          Import {totalSelected} {totalSelected === 1 ? "Influencer" : "Influencers"}
        </PendingButton>
      </div>
    </div>
  );
}
