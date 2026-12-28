"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Badge, btnPrimary, btnSecondary, Card, Field, inputCls } from "@/components/ui";
import { compact } from "@/lib/format";
import { friendlyValidationMessage } from "@/lib/import/friendly-messages";
import type {
  AnalyzedImportRow,
  ColumnMappingRecord,
  ParseApiResponse,
} from "@/app/(app)/import/types";
import { createCampaignAction } from "../actions";
import { CampaignForm } from "../campaign-form";
import { CardColorPicker } from "../card-color-picker";
import type { CampaignCardColorKey } from "@/lib/campaign-colors";

type CreationMode = "manual" | "import";

type ImportCreateResult = {
  campaignId: string;
  createdInfluencers: number;
  linkedExisting: number;
  skippedInFile: number;
  skippedInvalid: number;
  failedInfluencers?: number;
  failedRows?: { rowNumber: number; handle: string | null; name: string | null; reason: string }[];
  linkedTotal: number;
};

const PREVIEW_BADGE: Record<
  AnalyzedImportRow["classification"],
  { label: string; tone: "green" | "amber" | "red" | "zinc" }
> = {
  new: { label: "New", tone: "green" },
  existing: { label: "Existing", tone: "amber" },
  duplicate_in_file: { label: "Duplicate in file", tone: "zinc" },
  potential_duplicate: { label: "Existing match", tone: "amber" },
  invalid: { label: "Invalid", tone: "red" },
  requires_review: { label: "Needs review", tone: "amber" },
};

export function NewCampaignWorkspace({
  brands,
  members,
  initialBrandId,
  initialPocId,
  cancelHref,
}: {
  brands: { id: string; name: string }[];
  members: { user_id: string; name: string }[];
  initialBrandId: string;
  initialPocId: string;
  cancelHref: string;
}) {
  const [mode, setMode] = useState<CreationMode>("manual");

  // Shared campaign fields for Import mode
  const [brandId, setBrandId] = useState(initialBrandId);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [status, setStatus] = useState("planning");
  const [cardColor, setCardColor] = useState<CampaignCardColorKey | null>(null);
  const [pocId, setPocId] = useState(initialPocId);
  const [objective, setObjective] = useState("");
  const [brief, setBrief] = useState("");
  const [deliverables, setDeliverables] = useState<Record<string, string>>({
    reel: "",
    story: "",
    carousel: "",
    collab: "",
  });

  // Sheet upload & validation state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [sheetName, setSheetName] = useState<string | null>(null);
  const [sourceType, setSourceType] = useState<"csv" | "excel">("csv");
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<ColumnMappingRecord>({});
  const [previewRows, setPreviewRows] = useState<AnalyzedImportRow[] | null>(null);
  const [result, setResult] = useState<ImportCreateResult | null>(null);

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    setError(null);
    setResult(null);
    setParsing(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const parseRes = await fetch("/api/imports/parse", { method: "POST", body: form });
      const parseJson = await parseRes.json();
      if (!parseRes.ok) {
        throw new Error(parseJson.error || "Could not read this file. Try a .xlsx, .xls, or .csv sheet.");
      }

      const parsed = parseJson as ParseApiResponse;
      const autoMapping: ColumnMappingRecord = {};
      for (const s of parsed.suggestions) {
        autoMapping[s.sourceColumn] = s.targetField;
      }

      const previewRes = await fetch("/api/imports/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          rows: parsed.parsed.rows,
          mapping: autoMapping,
          options: { defaultCountry: "IN", autoCategorize: true },
        }),
      });
      const previewJson = await previewRes.json();
      if (!previewRes.ok) {
        throw new Error(previewJson.error || "Could not validate the rows in this sheet.");
      }

      setFileName(parsed.fileName);
      setSheetName(parsed.parsed.selectedSheet ?? null);
      setSourceType(parsed.sourceType === "excel" ? "excel" : "csv");
      setRawRows(parsed.parsed.rows);
      setMapping(autoMapping);
      setPreviewRows((previewJson.rows ?? []) as AnalyzedImportRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process this file.");
      setPreviewRows(null);
      setRawRows([]);
      setFileName(null);
    } finally {
      setParsing(false);
    }
  }

  function clearSheet() {
    setFileName(null);
    setSheetName(null);
    setRawRows([]);
    setMapping({});
    setPreviewRows(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  const newRowsCount =
    previewRows?.filter((r) => r.classification === "new" || r.classification === "requires_review").length ?? 0;
  const existingLinkCount =
    previewRows?.filter(
      (r) => (r.classification === "existing" || r.classification === "potential_duplicate") && Boolean(r.matchedInfluencerId),
    ).length ?? 0;
  const inFileDupCount = previewRows?.filter((r) => r.classification === "duplicate_in_file").length ?? 0;
  const invalidCount = previewRows?.filter((r) => r.classification === "invalid").length ?? 0;
  const readyLinkTotal = newRowsCount + existingLinkCount;

  async function handleImportCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!brandId) {
      setError("Choose a brand before creating the campaign.");
      return;
    }
    if (!name.trim()) {
      setError("Enter a campaign name.");
      return;
    }
    if (!pocId) {
      setError("Choose a POC for this campaign.");
      return;
    }
    if (!rawRows.length || !previewRows) {
      setError("Upload an Excel or CSV file of influencers first.");
      return;
    }
    if (readyLinkTotal === 0) {
      setError("No valid creators were found in this sheet to add to the campaign.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/campaigns/import-create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campaign: {
            brand_id: brandId,
            name: name.trim(),
            start_date: startDate || null,
            end_date: endDate || null,
            status,
            card_color: cardColor,
            poc_id: pocId,
            objective: objective.trim() || null,
            brief: brief.trim() || null,
            deliv_reel: deliverables.reel,
            deliv_story: deliverables.story,
            deliv_carousel: deliverables.carousel,
            deliv_collab: deliverables.collab,
          },
          rows: rawRows,
          mapping,
          sourceType,
          fileName,
          sheetName,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Could not create the campaign.");
      }
      setResult(json as ImportCreateResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the campaign.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5 overflow-x-clip">
      <div className="inline-flex flex-wrap items-center rounded-lg bg-white/[0.08] backdrop-blur-md">
        <button
          type="button"
          onClick={() => setMode("manual")}
          aria-pressed={mode === "manual"}
          className={`rounded-lg px-4 py-1.5 text-sm transition ${
            mode === "manual"
              ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-normal text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
              : "text-zinc-200 hover:text-white"
          }`}
        >
          Add manually
        </button>
        <button
          type="button"
          onClick={() => setMode("import")}
          aria-pressed={mode === "import"}
          className={`rounded-lg px-4 py-1.5 text-sm transition ${
            mode === "import"
              ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-normal text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
              : "text-zinc-200 hover:text-white"
          }`}
        >
          Import Campaign (Excel / CSV)
        </button>
      </div>

      {mode === "manual" ? (
        <CampaignForm
          action={createCampaignAction}
          brands={brands}
          members={members}
          initial={{ brand_id: initialBrandId, poc_id: initialPocId }}
          cancelHref={cancelHref}
          submitLabel="Create campaign"
        />
      ) : result ? (
        <Card title="Campaign created & creators linked">
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
              <p className="font-semibold">
                {name.trim()} is ready with {result.linkedTotal} {result.linkedTotal === 1 ? "creator" : "creators"} attached.
              </p>
              <p className="mt-1 text-emerald-300">
                Added <strong>{result.createdInfluencers}</strong> new {result.createdInfluencers === 1 ? "creator" : "creators"} to Thunder
                and linked <strong>{result.linkedExisting}</strong> existing {result.linkedExisting === 1 ? "creator" : "creators"} without creating duplicates
                {(result.skippedInFile > 0 || result.skippedInvalid > 0) && (
                  <>
                    {" "}
                    ({result.skippedInFile} in-file {result.skippedInFile === 1 ? "duplicate" : "duplicates"} and {result.skippedInvalid} invalid {result.skippedInvalid === 1 ? "row" : "rows"} skipped)
                  </>
                )}
                .
              </p>
            </div>
            {Boolean(result.failedInfluencers) && (
              <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                <p className="font-semibold">
                  {result.failedInfluencers} {result.failedInfluencers === 1 ? "row" : "rows"} failed to save to the database:
                </p>
                {result.failedRows && result.failedRows.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {result.failedRows.slice(0, 10).map((f) => (
                      <li key={f.rowNumber}>
                        Row #{f.rowNumber} ({f.name || f.handle || "Unnamed"}): {f.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Link href={`/campaigns/${result.campaignId}`} className={btnPrimary}>
                Open Campaign
              </Link>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setName("");
                  clearSheet();
                }}
                className={btnSecondary}
              >
                Create Another
              </button>
            </div>
          </div>
        </Card>
      ) : (
        <form onSubmit={handleImportCreate} className="w-full space-y-5">
          {error && (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </p>
          )}

          <Card>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Brand *">
                <select value={brandId} onChange={(e) => setBrandId(e.target.value)} required className={inputCls}>
                  <option value="">Choose a brand</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Campaign name *">
                <input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} />
              </Field>
              <Field label="Start date">
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
              </Field>
              <Field label="End date">
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Status">
                <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
                  <option value="planning">Planning</option>
                  <option value="live">Live</option>
                  <option value="completed">Completed</option>
                  <option value="archived">Archived</option>
                </select>
              </Field>
              <Field label="POC *" hint="Team member responsible for this campaign">
                <select value={pocId} onChange={(e) => setPocId(e.target.value)} required className={inputCls}>
                  <option value="">Choose a team member</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Objective">
                <input
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  placeholder="e.g. Launch awareness in Tamil Nadu"
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="mt-3">
              <Field label="Brief" hint="Optional">
                <textarea rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} className={inputCls} />
              </Field>
            </div>
            <div className="mt-4 border-t border-[#E4E4E7] pt-4">
              <CardColorPicker value={cardColor} onChange={setCardColor} />
            </div>
          </Card>

          <Card title="Deliverables required">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["reel", "Reels"],
                ["story", "Stories"],
                ["carousel", "Carousels"],
                ["collab", "Collab posts"],
              ].map(([key, label]) => (
                <Field key={key} label={label}>
                  <input
                    type="number"
                    min={0}
                    value={deliverables[key]}
                    onChange={(e) => setDeliverables((prev) => ({ ...prev, [key]: e.target.value }))}
                    className={inputCls}
                  />
                </Field>
              ))}
            </div>
          </Card>

          <Card
            title="Influencer Sheet (Excel / CSV)"
            actions={
              fileName ? (
                <button type="button" onClick={clearSheet} className={btnSecondary}>
                  Replace file
                </button>
              ) : null
            }
          >
            {!previewRows ? (
              <div className="space-y-3">
                <p className="text-sm text-zinc-300">
                  Upload an <strong>.xlsx</strong>, <strong>.xls</strong>, or <strong>.csv</strong> file of creators.
                  Existing profiles in Thunder are linked automatically without creating duplicates, and new creators are added to the database.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  disabled={parsing}
                  onChange={(e) => void handleFileSelect(e.target.files?.[0])}
                  className="block w-full cursor-pointer rounded-xl border border-dashed border-white/20 bg-white/[0.04] px-4 py-6 text-sm text-zinc-300 transition hover:border-[#FA7929]/50 hover:bg-white/[0.07] file:mr-4 file:cursor-pointer file:rounded-full file:border-0 file:bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:brightness-105"
                />
                {parsing && <p className="text-xs font-medium text-[#FA7929]">Reading and checking creator rows…</p>}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                  <span>
                    File: <strong className="text-zinc-100">{fileName}</strong> ({previewRows.length} rows)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {[
                    ["Total rows", previewRows.length, "text-zinc-100"],
                    ["New to add", newRowsCount, "text-emerald-400"],
                    ["Existing (will link)", existingLinkCount, "text-amber-300"],
                    ["In-file dupes (skipped)", inFileDupCount, "text-zinc-300"],
                    ["Invalid (skipped)", invalidCount, "text-red-400"],
                  ].map(([label, val, cls]) => (
                    <div key={String(label)} className="rounded-xl border border-white/15 bg-white/[0.05] p-3">
                      <div className="text-xs text-zinc-400">{label}</div>
                      <div className={`mt-1 text-lg font-semibold tabular-nums ${cls}`}>{val}</div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-xl border border-white/15">
                  <table className="w-full text-sm">
                    <thead className="border-b border-white/10 bg-white/[0.04] text-left text-xs font-medium text-zinc-400">
                      <tr>
                        <th className="p-2.5">Row</th>
                        <th className="p-2.5">Creator</th>
                        <th className="p-2.5">Socials</th>
                        <th className="p-2.5 text-right">Followers</th>
                        <th className="min-w-[220px] p-2.5">Status & Messages</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.slice(0, 50).map((row) => {
                        const badge = PREVIEW_BADGE[row.classification];
                        const messages = [
                          ...row.errors.map(friendlyValidationMessage),
                          ...(row.matchReason ? [friendlyValidationMessage(row.matchReason)] : []),
                          ...row.warnings.map(friendlyValidationMessage),
                        ];
                        return (
                          <tr key={row.rowNumber} className="border-b border-white/10 last:border-0">
                            <td className="p-2.5 align-top text-xs tabular-nums text-zinc-400">#{row.rowNumber}</td>
                            <td className="p-2.5 align-top">
                              <div className="font-medium text-zinc-100">{row.normalized.name || "–"}</div>
                              <div className="text-xs text-zinc-400">
                                {[row.normalized.email, row.normalized.city].filter(Boolean).join(" · ") || "—"}
                              </div>
                            </td>
                            <td className="p-2.5 align-top text-xs text-zinc-300">
                              {row.normalized.handle ? <div>IG: @{row.normalized.handle}</div> : null}
                              {row.normalized.youtube_channel_url ? (
                                <div className="max-w-44 truncate">{row.normalized.youtube_channel_url}</div>
                              ) : null}
                              {!row.normalized.handle && !row.normalized.youtube_channel_url && "–"}
                            </td>
                            <td className="p-2.5 align-top text-right text-xs tabular-nums text-zinc-200">
                              {row.normalized.followers !== null ? compact(row.normalized.followers) : "–"}
                            </td>
                            <td className="min-w-[220px] p-2.5 align-top text-xs">
                              <Badge tone={badge.tone}>{badge.label}</Badge>
                              {messages.length > 0 ? (
                                <ul className="mt-1 space-y-0.5 leading-snug text-zinc-300">
                                  {messages.map((msg, idx) => (
                                    <li
                                      key={idx}
                                      className={row.errors.length > 0 ? "text-red-400" : "text-amber-300"}
                                    >
                                      {msg}
                                    </li>
                                  ))}
                                </ul>
                              ) : row.classification === "new" ? (
                                <p className="mt-1 text-emerald-400">New creator — will be added and linked.</p>
                              ) : (
                                <p className="mt-1 text-amber-300">Existing creator — will be linked to this campaign.</p>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {previewRows.length > 50 && (
                  <p className="text-xs text-zinc-400">Showing first 50 of {previewRows.length} rows in preview; all valid rows will be processed.</p>
                )}
              </div>
            )}
          </Card>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={submitting || parsing || !previewRows || readyLinkTotal === 0}
              className={btnPrimary}
            >
              {submitting
                ? "Creating campaign…"
                : `Create Campaign & Link ${readyLinkTotal} ${readyLinkTotal === 1 ? "Creator" : "Creators"}`}
            </button>
            <Link href={cancelHref} className={btnSecondary}>
              Cancel
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}
