"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { btnPrimary, btnSecondary, Field, inputCls } from "@/components/ui";
import { BrandReportDocument, reportTitle, type BrandReportData } from "@/components/report/brand-report-document";
import {
  REPORT_SECTIONS, defaultBrandReportTemplate, defaultCampaignReportContent,
  type BrandReportLayout, type BrandReportTemplate, type CampaignReportContent,
} from "@/lib/services/brand-report-config";
import { saveBrandReportTemplateAction } from "../../actions";

function Text({ label, value, onChange, maxLength, multiline = false }: {
  label: string; value: string; onChange: (value: string) => void; maxLength: number; multiline?: boolean;
}) {
  return (
    <Field label={label}>
      {multiline ? (
        <textarea rows={3} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls} />
      ) : (
        <input maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls} />
      )}
    </Field>
  );
}

function ListEditor({ label, items, onChange }: { label: string; items: string[]; onChange: (items: string[]) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-semibold">{label}</legend>
      {items.map((item, index) => (
        <div key={index} className="flex items-start gap-2">
          <textarea rows={2} aria-label={`${label} item ${index + 1}`} maxLength={500} value={item} className={inputCls}
            onChange={(e) => onChange(items.map((old, i) => i === index ? e.target.value : old))} />
          <button type="button" className={btnSecondary}
            aria-label={`Remove ${label.toLowerCase()} item ${index + 1}`}
            onClick={() => onChange(items.filter((_, i) => i !== index))}>Remove</button>
        </div>
      ))}
      <button type="button" className={btnSecondary} disabled={items.length >= 15} onClick={() => onChange([...items, ""])}>Add item</button>
    </fieldset>
  );
}

function ReportDetails({ campaignId, data, content, onChange }: {
  campaignId: string; data: BrandReportData; content: CampaignReportContent;
  onChange: (patch: Partial<CampaignReportContent>) => void;
}) {
  const [creatorId, setCreatorId] = useState("");
  const creators = new Map(data.reels.filter((reel) => reel.campaignId === campaignId).map((reel) => [reel.creatorId, reel]));
  return (
    <>
      <Text label="Event label" maxLength={80} value={content.eventLabel} onChange={(eventLabel) => onChange({ eventLabel })} />
      <Text label="Report title" maxLength={120} value={content.reportTitle} onChange={(reportTitle) => onChange({ reportTitle })} />
      <Text label="Subtitle" maxLength={240} value={content.subtitle} onChange={(subtitle) => onChange({ subtitle })} />
      <Text label="Campaign summary text" maxLength={2000} value={content.summaryText} onChange={(summaryText) => onChange({ summaryText })} multiline />
      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-sm font-semibold">Sections</legend>
        {(Object.keys(REPORT_SECTIONS) as (keyof typeof REPORT_SECTIONS)[]).map((key) => (
          <label key={key} className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={content.sections[key]}
              onChange={(e) => onChange({ sections: { ...content.sections, [key]: e.target.checked } })} />
            {REPORT_SECTIONS[key]}
          </label>
        ))}
      </fieldset>
      <ListEditor label="Highlights" items={content.highlights} onChange={(highlights) => onChange({ highlights })} />
      <ListEditor label="Next steps" items={content.nextSteps} onChange={(nextSteps) => onChange({ nextSteps })} />
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">Creator notes</legend>
          <Field label="Creator">
            <select value={creatorId} disabled={!creators.size} onChange={(e) => setCreatorId(e.target.value)} className={inputCls}>
              <option value="">Choose a creator</option>
              {[...creators.values()].sort((a, b) => a.creatorName.localeCompare(b.creatorName, "en-IN")).map((reel) => (
                <option key={reel.creatorId} value={reel.creatorId}>{reel.creatorName} (@{reel.handle})</option>
              ))}
            </select>
          </Field>
          {creatorId && <Text label="Client-facing note" maxLength={500} multiline
            value={content.creatorNotes[creatorId] ?? ""} onChange={(note) => {
              const creatorNotes = { ...content.creatorNotes };
              if (note) creatorNotes[creatorId] = note;
              else delete creatorNotes[creatorId];
              onChange({ creatorNotes });
            }} />}
        </fieldset>
    </>
  );
}

function initializeReport(template: BrandReportTemplate, data: BrandReportData): BrandReportTemplate {
  const campaignId = (data.campaigns.find((campaign) => campaign.id === template.campaignId) ?? data.campaigns[0])?.id ?? "";
  if (!campaignId || !template.unassignedDraft || template.reports[campaignId]) return { ...template, campaignId };
  return { ...template, campaignId, reports: { ...template.reports, [campaignId]: template.unassignedDraft }, unassignedDraft: undefined };
}

export function BrandReportWorkspace({ brandId, data, initialTemplate, canSaveTemplate }: {
  brandId: string; data: BrandReportData; initialTemplate: BrandReportTemplate; canSaveTemplate: boolean;
}) {
  const [saved, setSaved] = useState(() => initializeReport(initialTemplate, data));
  const [template, setTemplate] = useState(saved);
  const [pending, startTransition] = useTransition();
  const [saveStatus, setSaveStatus] = useState<{ text: string; error?: boolean }>();
  const [exportStatus, setExportStatus] = useState("");
  const preview = useRef<HTMLElement>(null);
  const campaign = data.campaigns.find((entry) => entry.id === template.campaignId);
  const content = template.reports[template.campaignId] ?? defaultCampaignReportContent();
  const dirty = JSON.stringify(template) !== JSON.stringify(saved);

  function save(reset = false) {
    if (!campaign) return;
    let nextTemplate = template;
    if (reset) {
      if (!window.confirm("Reset the layout and report settings for this campaign to their defaults?")) return;
      const reports = { ...template.reports };
      delete reports[campaign.id];
      nextTemplate = { ...template, layout: defaultBrandReportTemplate().layout, reports };
      if (!canSaveTemplate) {
        setTemplate(nextTemplate);
        setSaveStatus({ text: "Default settings restored in the preview." });
        return;
      }
    }
    setSaveStatus(undefined);
    startTransition(async () => {
      try {
        const result = await saveBrandReportTemplateAction(brandId, nextTemplate);
        if (result.saved) {
          setTemplate(result.saved);
          setSaved(result.saved);
          setSaveStatus({ text: reset ? "Default template restored." : "Template saved." });
        } else {
          setSaveStatus({ text: result.error, error: true });
        }
      } catch {
        setSaveStatus({ text: "Could not save the template. Try again.", error: true });
      }
    });
  }

  function reportText() {
    const doc = preview.current;
    if (!doc) return "";
    const links = new Set([...doc.querySelectorAll<HTMLAnchorElement>(".brand-report-sheets [data-reel-link]")].map((link) => link.href));
    const text = [...doc.querySelectorAll<HTMLElement>(".brand-report-sheet-body")].map((sheet) => sheet.innerText.trim()).filter(Boolean).join("\n\n");
    return text + (links.size ? `\n\nReel links\n${[...links].join("\n")}` : "");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(reportText());
      setExportStatus("Report text copied.");
    } catch {
      setExportStatus("Clipboard unavailable. Use Download text to export the report.");
    }
  }

  function download() {
    if (!campaign) return;
    const url = URL.createObjectURL(new Blob([reportText()], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reportTitle(campaign, content).replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportStatus("Report text downloaded.");
  }

  return (
    <section className="brand-client-report space-y-4 print:space-y-0">
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/brands/${brandId}`} className="text-sm text-slate-600 hover:underline">← {data.brandName}</Link>
          <h1 className="mt-1 text-2xl font-semibold text-slate-950">Client report</h1>
        </div>
        {campaign && (
          <div className="flex flex-wrap gap-2" aria-label="Export report preview">
            <button type="button" className={btnSecondary} onClick={copy}>Copy text</button>
            <button type="button" className={btnSecondary} onClick={download}>Download text</button>
            <button type="button" className={btnPrimary} onClick={async () => {
              await document.fonts.ready;
              window.print();
            }}>Print / Save PDF</button>
          </div>
        )}
        {exportStatus && <p role="status" className="w-full text-right text-sm text-slate-600">{exportStatus}</p>}
      </div>
      {campaign ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(290px,360px)_minmax(0,1fr)] print:block">
          <aside className="no-print glass-card p-4" aria-label="Template settings">
            <h2 className="mb-3 text-base font-semibold">Template settings</h2>
            {!canSaveTemplate && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              Preview and export are available. Apply database migration 20261130000020 to save templates.
            </p>}
            <fieldset className="space-y-4" disabled={pending}>
              <Field label="Layout">
                <select value={template.layout} onChange={(e) => setTemplate({ ...template, layout: e.target.value as BrandReportLayout })} className={inputCls}>
                  <option value="performance_deck">Performance deck</option>
                  <option value="tabular">Tabular</option>
                </select>
              </Field>
              <Field label="Campaign">
                <select value={campaign.id} onChange={(e) => {
                  setTemplate({ ...template, campaignId: e.target.value });
                  setSaveStatus(undefined);
                  setExportStatus("");
                }} className={inputCls}>
                  {data.campaigns.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
              </Field>
              <ReportDetails key={campaign.id} campaignId={campaign.id} data={data} content={content} onChange={(patch) =>
                setTemplate({ ...template, reports: { ...template.reports, [campaign.id]: { ...content, ...patch } } })} />
              <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
                <button type="button" className={btnPrimary} disabled={!canSaveTemplate || !dirty} onClick={() => save()}>{pending ? "Saving…" : "Save template"}</button>
                <button type="button" className={btnSecondary} onClick={() => save(true)}>Reset to default</button>
              </div>
            </fieldset>
            {saveStatus && <p role={saveStatus.error ? "alert" : "status"} className={`mt-2 text-sm ${saveStatus.error ? "text-red-700" : "text-emerald-700"}`}>{saveStatus.text}</p>}
          </aside>
          <div className="min-w-0">
            <div className="no-print mb-2 flex justify-between gap-2 text-xs text-slate-600">
              <span className="font-semibold">Report preview</span>
              {dirty && <span>Unsaved edits</span>}
            </div>
            <article ref={preview} aria-label="Client report preview">
              <BrandReportDocument data={data} campaign={campaign} content={content} layout={template.layout} />
            </article>
          </div>
        </div>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Add a campaign for this brand to generate a client report.</p>
      )}
    </section>
  );
}
