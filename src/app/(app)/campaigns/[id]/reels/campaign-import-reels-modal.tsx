"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { btnPrimary, btnSecondary } from "@/components/ui";
import type { ColumnMappingRecord } from "@/lib/import/mapper";

type SourceTab = "file" | "sheets" | "paste";

type PreviewRow = {
  rowNumber: number;
  name: string | null;
  handle: string | null;
  followers: number | null;
  reelUrls: string[];
  classification: string;
  matchedInfluencerId: string | null;
  warnings: string[];
  errors: string[];
};

type UnresolvedRow = {
  rowNumber: number;
  reelUrls: string[];
  reason: string;
};

type WorkspaceInfluencerOption = {
  id: string;
  name: string;
  handle: string | null;
};

export function CampaignImportReelsModal({
  campaignId,
  campaignName,
  campaignStatus,
}: {
  campaignId: string;
  campaignName: string;
  campaignStatus: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sourceTab, setSourceTab] = useState<SourceTab>("file");
  const [googleSheetUrl, setGoogleSheetUrl] = useState("");
  const [pastedText, setPastedText] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<ColumnMappingRecord>({});
  const [sourceType, setSourceType] = useState<string>("csv");
  const [fileName, setFileName] = useState<string | null>(null);

  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [unresolvedRows, setUnresolvedRows] = useState<UnresolvedRow[]>([]);
  const [workspaceInfluencers, setWorkspaceInfluencers] = useState<WorkspaceInfluencerOption[]>([]);
  const [manualHandles, setManualHandles] = useState<Record<number, string>>({});
  const [manualInfluencerIds, setManualInfluencerIds] = useState<Record<number, string>>({});
  const [confirmCompleted, setConfirmCompleted] = useState(false);

  const [busy, setBusy] = useState<"parse" | "execute" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    createdInfluencers: number;
    assignedDeals: number;
    linkedPosts: number;
    syncedPosts: number;
    skippedDuplicates?: number;
  } | null>(null);

  const isClosed = campaignStatus === "completed" || campaignStatus === "archived";

  const resetAll = () => {
    setParsedRows([]);
    setPreviewRows([]);
    setUnresolvedRows([]);
    setManualHandles({});
    setManualInfluencerIds({});
    setConfirmCompleted(false);
    setError(null);
    setResult(null);
  };

  const handleParseAndPreview = async () => {
    setBusy("parse");
    setError(null);
    setResult(null);
    try {
      let parseRes: Response;
      if (sourceTab === "file") {
        if (!file) {
          setError("Select an Excel, CSV, or .txt file.");
          setBusy(null);
          return;
        }
        const form = new FormData();
        form.append("file", file);
        parseRes = await fetch("/api/imports/parse", { method: "POST", body: form });
      } else if (sourceTab === "sheets") {
        if (!googleSheetUrl.trim()) {
          setError("Paste a Google Sheets or Google Forms response sheet URL.");
          setBusy(null);
          return;
        }
        parseRes = await fetch("/api/imports/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ googleSheetUrl: googleSheetUrl.trim() }),
        });
      } else {
        if (!pastedText.trim()) {
          setError("Paste Instagram Reel links or CSV/TSV rows.");
          setBusy(null);
          return;
        }
        parseRes = await fetch("/api/imports/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pastedText }),
        });
      }

      const parseData = (await parseRes.json().catch(() => ({}))) as {
        error?: string;
        sourceType?: string;
        fileName?: string;
        parsed?: { rows: Record<string, string>[] };
        suggestions?: { mapping: ColumnMappingRecord };
      };
      if (!parseRes.ok || !parseData.parsed) {
        setError(parseData.error || "Unable to parse input.");
        setBusy(null);
        return;
      }

      const rows = parseData.parsed.rows;
      const suggestedMapping = parseData.suggestions?.mapping ?? {};
      setParsedRows(rows);
      setMapping(suggestedMapping);
      setSourceType(parseData.sourceType ?? "csv");
      setFileName(parseData.fileName ?? null);

      const previewRes = await fetch(`/api/campaigns/${campaignId}/import-reels`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "preview",
          rows,
          mapping: suggestedMapping,
        }),
      });
      const previewData = (await previewRes.json().catch(() => ({}))) as {
        error?: string;
        rows?: PreviewRow[];
        unresolvedRows?: UnresolvedRow[];
        workspaceInfluencers?: WorkspaceInfluencerOption[];
      };

      if (!previewRes.ok || !previewData.rows) {
        setError(previewData.error || "Unable to preview Reel creators.");
        setBusy(null);
        return;
      }

      setPreviewRows(previewData.rows);
      setUnresolvedRows(previewData.unresolvedRows ?? []);
      setWorkspaceInfluencers(previewData.workspaceInfluencers ?? []);
    } catch {
      setError("Network error while analyzing Reels.");
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmImport = async () => {
    setBusy("execute");
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/import-reels`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "execute",
          rows: parsedRows,
          mapping,
          sourceType,
          fileName,
          manualHandles,
          manualInfluencerIds,
          confirmCompleted,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        createdInfluencers?: number;
        assignedDeals?: number;
        linkedPosts?: number;
        syncedPosts?: number;
      };
      if (!res.ok) {
        setError(body.error || "Unable to import Reels.");
        return;
      }
      setResult({
        createdInfluencers: body.createdInfluencers ?? 0,
        assignedDeals: body.assignedDeals ?? 0,
        linkedPosts: body.linkedPosts ?? 0,
        syncedPosts: body.syncedPosts ?? 0,
      });
      router.refresh();
    } catch {
      setError("Network error while importing Reels.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          resetAll();
          setOpen(true);
        }}
        className={btnSecondary}
      >
        Import Reels
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Import Reels into ${campaignName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-[20px] border border-[#DCE5EF] bg-[#FFFFFF] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EDF3F9] pb-3">
              <div>
                <h2 className="text-lg font-bold text-[#1C2430]">Import Reels</h2>
                <p className="mt-0.5 text-xs text-[#526174]">
                  Destination campaign: <strong className="font-semibold text-[#1C2430]">{campaignName}</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOpen(false)}
                className="rounded-lg px-2 py-1 text-base text-[#526174] hover:bg-[#F1F5F9] hover:text-[#1C2430]"
              >
                ×
              </button>
            </div>

            {result ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
                  <p className="font-semibold">Reels imported into {campaignName}</p>
                  <p className="mt-1">
                    New influencers registered: <strong>{result.createdInfluencers}</strong> · Campaign assignments added:{" "}
                    <strong>{result.assignedDeals}</strong> · Reels linked: <strong>{result.linkedPosts}</strong> · Metrics synced:{" "}
                    <strong>{result.syncedPosts}</strong>
                    {(result.skippedDuplicates ?? 0) > 0 && (
                      <> · Duplicate Reels skipped: <strong>{result.skippedDuplicates}</strong></>
                    )}
                  </p>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className={btnPrimary}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {/* Source tabs */}
                <div className="inline-flex rounded-xl border border-[#DCE5EF] bg-[#F8FAFC] p-0.5 text-xs">
                  {(
                    [
                      { id: "file", label: "Excel / CSV / Text File" },
                      { id: "sheets", label: "Google Sheets / Forms" },
                      { id: "paste", label: "Paste Links / Text" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSourceTab(t.id);
                        setError(null);
                      }}
                      className={`rounded-[9px] px-3 py-1.5 font-medium transition-all ${
                        sourceTab === t.id
                          ? "bg-white text-[#1C2430] shadow-xs"
                          : "text-[#526174] hover:text-[#1C2430]"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {sourceTab === "file" && (
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls,.txt,text/csv,text/plain"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    className="block w-full rounded-xl border border-[#DCE5EF] bg-[#F8FAFC] p-3 text-xs text-[#1C2430]"
                  />
                )}

                {sourceTab === "sheets" && (
                  <input
                    type="url"
                    value={googleSheetUrl}
                    onChange={(e) => setGoogleSheetUrl(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="h-10 w-full rounded-xl border border-[#DCE5EF] bg-white px-3 text-xs text-[#1C2430]"
                  />
                )}

                {sourceTab === "paste" && (
                  <textarea
                    rows={5}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="Paste Instagram Reel URLs (one per line) or CSV/TSV rows..."
                    className="w-full rounded-xl border border-[#DCE5EF] bg-white p-3 text-xs text-[#1C2430]"
                  />
                )}

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleParseAndPreview()}
                    className={btnSecondary}
                  >
                    {busy === "parse" ? "Discovering creators..." : "Preview Reels & Creators"}
                  </button>
                  {previewRows.length > 0 && (
                    <span className="text-xs text-[#526174]">
                      {previewRows.length} row{previewRows.length === 1 ? "" : "s"} analyzed
                    </span>
                  )}
                </div>

                {error && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {error}
                  </p>
                )}

                {/* Preview List */}
                {previewRows.length > 0 && (
                  <div className="space-y-3 border-t border-[#EDF3F9] pt-3">
                    <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                      {previewRows.map((row) => (
                        <div
                          key={row.rowNumber}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EDF3F9] bg-[#F8FAFC] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#1C2430]">
                              {row.handle ? `@${row.handle}` : row.name || `Row ${row.rowNumber}`}
                            </p>
                            <p className="truncate text-[11px] text-[#526174]">
                              {row.reelUrls.length} Reel{row.reelUrls.length === 1 ? "" : "s"}
                              {row.reelUrls[0] ? ` · ${row.reelUrls[0]}` : ""}
                            </p>
                          </div>
                          <span className="rounded-full border border-[#DCE5EF] bg-white px-2 py-0.5 text-[11px] font-medium text-[#1C2430]">
                            {row.classification === "existing"
                              ? "Existing influencer"
                              : row.classification === "duplicate_in_file"
                                ? "Grouped with creator"
                                : row.handle
                                  ? "New influencer"
                                  : "Needs username"}
                          </span>
                        </div>
                      ))}
                    </div>

                    {unresolvedRows.length > 0 && (
                      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs">
                        <p className="font-semibold text-amber-950">
                          Manual creator selection needed for {unresolvedRows.length} row{unresolvedRows.length === 1 ? "" : "s"}
                        </p>
                        {unresolvedRows.map((u) => (
                          <div key={u.rowNumber} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <select
                              aria-label={`Select existing influencer for row ${u.rowNumber}`}
                              value={manualInfluencerIds[u.rowNumber] ?? ""}
                              onChange={(e) =>
                                setManualInfluencerIds((prev) => ({
                                  ...prev,
                                  [u.rowNumber]: e.target.value,
                                }))
                              }
                              className="h-8 rounded-lg border border-amber-200 bg-white px-2 text-xs text-[#1C2430]"
                            >
                              <option value="">Select existing influencer…</option>
                              {workspaceInfluencers.map((inf) => (
                                <option key={inf.id} value={inf.id}>
                                  {inf.name} {inf.handle ? `(@${inf.handle})` : ""}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              placeholder="Or enter @instagram_handle"
                              value={manualHandles[u.rowNumber] ?? ""}
                              onChange={(e) =>
                                setManualHandles((prev) => ({
                                  ...prev,
                                  [u.rowNumber]: e.target.value,
                                }))
                              }
                              className="h-8 rounded-lg border border-amber-200 bg-white px-2 text-xs text-[#1C2430]"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {isClosed && (
                      <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                        <input
                          type="checkbox"
                          checked={confirmCompleted}
                          onChange={(e) => setConfirmCompleted(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          This campaign is currently <strong>{campaignStatus}</strong>. Confirm importing Reels into this closed campaign.
                        </span>
                      </label>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className={btnSecondary}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null || (isClosed && !confirmCompleted)}
                        onClick={() => void handleConfirmImport()}
                        className={btnPrimary}
                      >
                        {busy === "execute" ? "Importing Reels..." : "Confirm Import"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
