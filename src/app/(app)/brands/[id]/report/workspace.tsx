"use client";

import { PendingButton } from "@/components/ui/pending-button";
import { CriteriaDisclosure } from "@/components/ui/criteria-disclosure";
import Link from "next/link";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { motion } from "framer-motion";
import { btnPrimary, btnSecondary, Field, inputCls } from "@/components/ui";
import { compact, dateIN, inr } from "@/lib/format";
import { buildCsvDocument } from "@/lib/import/parser";
import { BrandReportDocument, reportTitle, type BrandReportData } from "@/components/report/brand-report-document";
import { buildOverallBrandCampaign, scopeBrandReport } from "@/components/report/report-presentation";
import type { BrandReportInfluencer } from "@/lib/services/brand-reports";
import {
  REPORT_SECTIONS, brandReportTemplateSchema, defaultBrandReportTemplate, defaultCampaignReportContent,
  type BrandReportTemplate, type CampaignReportContent,
} from "@/lib/services/brand-report-config";
import { saveBrandReportTemplateAction } from "../../actions";

function ColorControl({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const normalized = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#ffffff";
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={normalized}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5"
        />
        <input
          type="text"
          aria-label={`${label} hex`}
          maxLength={7}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (!/^#[0-9a-fA-F]{6}$/.test(value.trim())) onChange(normalized);
          }}
          placeholder="#ffffff"
          className={`${inputCls} font-mono uppercase`}
        />
      </div>
    </Field>
  );
}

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

function TemplateSection({ title, open, dark = false, children }: { title: string; open?: boolean; dark?: boolean; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(Boolean(open));
  return (
    <details
      open={open}
      className={dark ? "min-w-0 w-full rounded-lg border border-white/20 bg-white/[0.02]" : "rounded-lg border border-slate-200"}
      onToggle={(e) => setIsOpen(e.currentTarget.open)}
    >
      <summary className={`cursor-pointer rounded-lg px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-thunder-primary ${dark ? "font-medium text-zinc-100" : "font-semibold text-slate-900"}`}>
        {title}
      </summary>
      <motion.div
        initial={false}
        animate={isOpen ? { opacity: 1, y: 0 } : { opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className={`space-y-3 border-t p-3 ${dark ? "border-white/10" : "border-slate-200"}`}
      >
        {children}
      </motion.div>
    </details>
  );
}

type ReportContentChange = Partial<CampaignReportContent> | ((current: CampaignReportContent) => Partial<CampaignReportContent>);

function Checklist({ title, empty, options, selected, onChange }: {
  title: string; empty: string; options: { id: string; label: string }[];
  selected: ReadonlySet<string>; onChange: (ids: string[]) => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const label = title.toLowerCase();

  function apply() {
    const disclosure = details.current;
    if (!disclosure) return;
    disclosure.open = false;
    disclosure.querySelector("summary")?.focus();
  }

  return (
    <CriteriaDisclosure title={title} count={`(${selected.size}/${options.length})`}
      countLabel={`${selected.size} of ${options.length} selected`} detailsRef={details}>
      <div className="flex justify-end gap-3 text-xs font-semibold">
        <button type="button" aria-label={`Select all ${label}`}
          className="text-orange-700 hover:text-thunder-primary disabled:text-slate-400"
          disabled={selected.size === options.length} onClick={() => onChange(options.map(({ id }) => id))}>Select all</button>
        <button type="button" aria-label={`Clear ${label}`}
          className="text-slate-600 hover:text-thunder-primary disabled:text-slate-400"
          disabled={!selected.size} onClick={() => onChange([])}>Clear</button>
      </div>
      {options.length ? (
        <ul className="max-h-44 space-y-1 overflow-y-auto">
          {options.map(({ id, label }) => (
            <li key={id}>
              <label className="flex min-h-7 min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs text-slate-700 hover:bg-slate-100/80">
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-thunder-primary" checked={selected.has(id)}
                  onChange={(e) => onChange(e.target.checked ? [...selected, id] : [...selected].filter((value) => value !== id))} />
                <span className="min-w-0 break-words">{label}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-slate-500">{empty}</p>}
      <button type="button" aria-label={`Apply ${label}`} className={`${btnPrimary} min-h-11 w-full px-2 text-center`} onClick={apply}>Apply</button>
    </CriteriaDisclosure>
  );
}

function influencerLabel({ creatorName, handle }: BrandReportInfluencer) {
  return creatorName && handle ? `${creatorName} (@${handle})` : creatorName || `@${handle}`;
}

function ReportDetails({ filters, content, onChange, dark = false }: {
  filters: ReactNode; content: CampaignReportContent;
  onChange: (change: ReportContentChange) => void;
  dark?: boolean;
}) {
  return (
    <>
      <TemplateSection title="Campaign report" dark={dark}>
        <Text label="Event label" maxLength={80} value={content.eventLabel} onChange={(eventLabel) => onChange({ eventLabel })} />
        <Text label="Report title" maxLength={120} value={content.reportTitle} onChange={(reportTitle) => onChange({ reportTitle })} />
        <Text label="Subtitle" maxLength={240} value={content.subtitle} onChange={(subtitle) => onChange({ subtitle })} />
        <Text label="Campaign summary text" maxLength={2000} value={content.summaryText} onChange={(summaryText) => onChange({ summaryText })} multiline />
        {filters}
      </TemplateSection>
      <TemplateSection title="Matrix section" dark={dark}>
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-sm font-semibold">Sections</legend>
          {(Object.keys(REPORT_SECTIONS) as (keyof typeof REPORT_SECTIONS)[]).map((key) => (
            <label key={key} className={`flex items-center gap-2 text-sm ${dark ? "text-zinc-300" : "text-slate-700"}`}>
              <input type="checkbox" checked={content.sections[key]}
                onChange={(e) => {
                  const { checked } = e.target;
                  onChange((current) => ({ sections: { ...current.sections, [key]: checked } }));
                }} />
              {REPORT_SECTIONS[key]}
            </label>
          ))}
        </fieldset>
        <ListEditor label="Highlights" items={content.highlights} onChange={(highlights) => onChange({ highlights })} />
        <ListEditor label="Next steps" items={content.nextSteps} onChange={(nextSteps) => onChange({ nextSteps })} />
      </TemplateSection>
    </>
  );
}

function initializeReport(template: BrandReportTemplate, data: BrandReportData, campaignId?: string): BrandReportTemplate {
  if (campaignId) {
    if (template.reports[campaignId] || !template.unassignedDraft) return template;
    return {
      ...template,
      reports: { ...template.reports, [campaignId]: template.unassignedDraft },
      unassignedDraft: undefined,
    };
  }
  if (template.overall) return template;
  const fallbackId = (data.campaigns.find((c) => template.reports[c.id]) ?? data.campaigns[0])?.id ?? "";
  const fallbackContent = (fallbackId && template.reports[fallbackId]) || template.unassignedDraft;
  if (!fallbackContent) return template;
  return {
    ...template,
    overall: { ...fallbackContent, selectedCampaignIds: undefined, excludedInfluencerIds: undefined },
    unassignedDraft: undefined,
  };
}

function localTemplateKey(brandId: string) {
  return `thunder:brand-report-template:${brandId}`;
}

function readLocalTemplate(brandId: string): BrandReportTemplate | null {
  try {
    const raw = window.localStorage.getItem(localTemplateKey(brandId));
    if (!raw) return null;
    const parsed = brandReportTemplateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeLocalTemplate(brandId: string, template: BrandReportTemplate): boolean {
  try {
    window.localStorage.setItem(localTemplateKey(brandId), JSON.stringify(template));
    return true;
  } catch {
    return false;
  }
}

function clearLocalTemplate(brandId: string) {
  try {
    window.localStorage.removeItem(localTemplateKey(brandId));
  } catch {
    // ignore storage failures
  }
}

export function BrandReportWorkspace({
  brandId,
  campaignId,
  campaignHeader,
  data,
  initialTemplate,
  canSaveTemplate,
}: {
  brandId: string;
  campaignId?: string;
  campaignHeader?: { name: string; brandId: string; brandName: string };
  data: BrandReportData;
  initialTemplate: BrandReportTemplate;
  canSaveTemplate: boolean;
}) {
  const router = useContext(AppRouterContext);
  const [saved, setSaved] = useState(() => initializeReport(initialTemplate, data, campaignId));
  const [template, setTemplate] = useState(saved);
  const [pending, startTransition] = useTransition();
  const [saveStatus, setSaveStatus] = useState<{ text: string; error?: boolean }>();
  const [exportStatus, setExportStatus] = useState("");
  const preview = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    const local = readLocalTemplate(brandId);
    if (!local) return;
    if (!canSaveTemplate || JSON.stringify(initialTemplate) === JSON.stringify(defaultBrandReportTemplate())) {
      const hydrated = initializeReport(local, data, campaignId);
      queueMicrotask(() => {
        if (!active) return;
        setSaved(hydrated);
        setTemplate(hydrated);
      });
    }
    return () => {
      active = false;
    };
    // Hydrate local fallback on mount for the active brand/campaign scope
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, campaignId, canSaveTemplate]);
  const scopedCampaign = campaignId ? data.campaigns.find((c) => c.id === campaignId) : undefined;
  const hasReportTarget = campaignId ? Boolean(scopedCampaign) : data.campaigns.length > 0;
  const content = campaignId
    ? (template.reports[campaignId] ?? defaultCampaignReportContent())
    : (template.overall ?? defaultCampaignReportContent());
  const defaultCampaignIds = campaignId ? [campaignId] : data.campaigns.map(({ id }) => id);
  const { reportData, campaignIds, influencerIds, availableInfluencers } = scopeBrandReport(
    data, content.selectedCampaignIds ?? defaultCampaignIds, content.excludedInfluencerIds,
  );
  availableInfluencers.sort((a, b) => influencerLabel(a).localeCompare(influencerLabel(b), "en-IN"));
  const singleCampaign = campaignId && reportData.campaigns.length === 1 ? reportData.campaigns[0] : undefined;
  const activeCampaign = singleCampaign ?? buildOverallBrandCampaign(reportData);
  const previewMessage = !campaignIds.size
    ? "Select at least one campaign to preview the report."
    : availableInfluencers.length > 0 && !influencerIds.size
      ? "Select at least one influencer to preview the report."
      : "";
  const canExport = hasReportTarget && !previewMessage;
  const dirty = JSON.stringify(template) !== JSON.stringify(saved);

  function updateReportContent(change: ReportContentChange) {
    setTemplate((current) => {
      const report = (campaignId ? current.reports[campaignId] : current.overall) ?? defaultCampaignReportContent();
      const next = { ...report, ...(typeof change === "function" ? change(report) : change) };
      return campaignId
        ? { ...current, reports: { ...current.reports, [campaignId]: next } }
        : { ...current, overall: next };
    });
  }

  function selectCampaigns(ids: string[]) {
    const selected = new Set(ids);
    const isDefault = selected.size === defaultCampaignIds.length && defaultCampaignIds.every((id) => selected.has(id));
    updateReportContent({ selectedCampaignIds: isDefault ? undefined : ids });
  }

  function selectInfluencers(ids: string[]) {
    const selected = new Set(ids);
    updateReportContent((current) => {
      const excluded = new Set(current.excludedInfluencerIds);
      for (const { creatorId } of availableInfluencers) {
        if (selected.has(creatorId)) excluded.delete(creatorId);
        else excluded.add(creatorId);
      }
      return { excludedInfluencerIds: excluded.size ? [...excluded] : undefined };
    });
  }

  function save(reset = false) {
    if (!hasReportTarget) return;
    let nextTemplate = template;
    if (reset) {
      if (!window.confirm(`Reset the layout, colors, and report settings for this ${campaignId ? "campaign" : "brand"} to their defaults?`)) return;
      const defaults = defaultBrandReportTemplate();
      if (campaignId) {
        const reports = { ...template.reports };
        delete reports[campaignId];
        nextTemplate = {
          ...template,
          layout: defaults.layout,
          primaryColor: defaults.primaryColor,
          secondaryColor: defaults.secondaryColor,
          fontColor: defaults.fontColor,
          reports,
        };
      } else {
        nextTemplate = {
          ...template,
          layout: defaults.layout,
          primaryColor: defaults.primaryColor,
          secondaryColor: defaults.secondaryColor,
          fontColor: defaults.fontColor,
          overall: defaultCampaignReportContent(),
        };
      }
      if (!canSaveTemplate) {
        clearLocalTemplate(brandId);
        setTemplate(nextTemplate);
        setSaved(nextTemplate);
        setSaveStatus({ text: "Default settings restored." });
        return;
      }
    } else if (!canSaveTemplate) {
      const persistedLocally = writeLocalTemplate(brandId, nextTemplate);
      if (persistedLocally) {
        setSaved(nextTemplate);
        setSaveStatus({ text: "Template saved in this browser (apply migration 20261130000020 to sync to database)." });
      } else {
        setSaveStatus({ text: "Could not save locally. Apply migration 20261130000020 to save templates.", error: true });
      }
      return;
    }

    setSaveStatus(undefined);
    startTransition(async () => {
      try {
        const result = await saveBrandReportTemplateAction(brandId, nextTemplate);
        if (result.saved) {
          if (reset) clearLocalTemplate(brandId);
          else writeLocalTemplate(brandId, result.saved);
          setTemplate(result.saved);
          setSaved(result.saved);
          setSaveStatus({ text: reset ? "Default template restored." : "Template saved." });
        } else if (result.missingMigration && !reset && writeLocalTemplate(brandId, nextTemplate)) {
          setSaved(nextTemplate);
          setSaveStatus({ text: "Template saved in this browser (apply migration 20261130000020 to sync to database)." });
        } else {
          console.error("[BrandReportWorkspace] Failed to save report template:", result.error);
          setSaveStatus({ text: result.error || "Could not save the template. Try again.", error: true });
        }
      } catch (error) {
        console.error("[BrandReportWorkspace] Unexpected error saving report template:", error);
        setSaveStatus({ text: "Could not save the template to the database. Try again.", error: true });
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
    if (!canExport) return;
    const url = URL.createObjectURL(new Blob([reportText()], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reportTitle(activeCampaign, content).replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportStatus("Report text downloaded.");
  }

  const printReport = async () => {
    await document.fonts.ready;
    window.print();
  };

  if (campaignHeader) {
    return (
      <section className="brand-client-report brand-campaign-report-wide space-y-6 print:space-y-0">
        {/* Row 1: Print / Save PDF + Download text + Copy text (left) · Campaign title (center) · Brand (right) */}
        <div className="no-print space-y-2">
          <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3 md:items-end">
            <div className="flex flex-wrap items-center gap-2.5 md:justify-self-start" aria-label="Export report preview">
              {canExport && (
                <>
                  <button type="button" className={btnPrimary} onClick={printReport}>
                    Print / Save PDF
                  </button>
                  <button type="button" className={btnSecondary} onClick={download}>
                    Download text
                  </button>
                  <button type="button" className={btnSecondary} onClick={copy}>
                    Copy text
                  </button>
                </>
              )}
            </div>

            <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-zinc-100 sm:text-[36px] md:justify-self-center">
              <Link href={`/campaigns/${campaignId ?? campaignHeader.brandId}`} className="transition hover:text-[#FA7929]">
                {campaignHeader.name}
              </Link>
            </h1>

            <div className="flex items-center gap-2.5 md:justify-self-end">
              <Link
                href={`/brands/${campaignHeader.brandId}`}
                className="text-sm font-medium leading-none text-zinc-200 transition hover:text-[#FA7929] sm:text-base"
              >
                {campaignHeader.brandName}
              </Link>
            </div>
          </div>
          {exportStatus && <p role="status" className="text-xs text-zinc-400">{exportStatus}</p>}
        </div>

        {/* Row 2: Left controls sidebar · Right preview */}
        {hasReportTarget ? (
          <div className="grid items-start gap-6 lg:grid-cols-[278px_minmax(0,1fr)] lg:gap-x-[34px] print:block">
            <div className="no-print min-w-0">
              <p className="mb-[30px] text-sm leading-none text-zinc-200">
                Campaign report for <span className="font-medium text-zinc-100">{activeCampaign.name}</span>
              </p>
              <aside className="glass-card min-w-0 w-full rounded-[20px] p-4" aria-label="Template settings">
                <div className="mb-4 space-y-1">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="text-sm font-medium text-zinc-100">Template</h2>
                    <h3 className="text-sm font-normal text-zinc-200">Performance deck</h3>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Campaign report for {activeCampaign.name}
                  </p>
                </div>

                <fieldset className="min-w-0 w-full space-y-2.5" disabled={pending}>
                  <TemplateSection title="Report layout" dark>
                    <ColorControl
                      label="Primary color"
                      value={template.primaryColor}
                      onChange={(primaryColor) => setTemplate((current) => ({ ...current, primaryColor }))}
                    />
                    <ColorControl
                      label="Secondary color"
                      value={template.secondaryColor}
                      onChange={(secondaryColor) => setTemplate((current) => ({ ...current, secondaryColor }))}
                    />
                    <ColorControl
                      label="Font color"
                      value={template.fontColor}
                      onChange={(fontColor) => setTemplate((current) => ({ ...current, fontColor }))}
                    />
                  </TemplateSection>
                  <ReportDetails
                    dark
                    filters={(
                      <Checklist title="Influencers" empty="No influencers in the selected campaigns."
                        options={availableInfluencers.map((creator) => ({ id: creator.creatorId, label: influencerLabel(creator) }))}
                        selected={influencerIds} onChange={selectInfluencers} />
                    )}
                    content={content}
                    onChange={updateReportContent}
                  />
                  <div className="flex items-center gap-2 pt-3">
                    <PendingButton
                      pending={pending}
                      type="button"
                      className={`${btnPrimary} h-9 min-w-0 flex-1 whitespace-nowrap rounded-xl px-2 text-xs`}
                      disabled={!hasReportTarget}
                      onClick={() => save()}
                    >
                      Save template
                    </PendingButton>
                    <button
                      type="button"
                      className={`${btnSecondary} h-9 min-w-0 flex-1 whitespace-nowrap rounded-xl px-2 text-xs`}
                      onClick={() => save(true)}
                    >
                      Reset to default
                    </button>
                  </div>
                </fieldset>
                {saveStatus && (
                  <p role={saveStatus.error ? "alert" : "status"} className={`mt-2.5 text-xs ${saveStatus.error ? "text-red-400" : "text-emerald-400"}`}>
                    {saveStatus.text}
                  </p>
                )}
              </aside>
            </div>

            <div className="min-w-0">
              <div className="no-print mb-[30px] flex items-center justify-between gap-2 text-xs leading-none text-zinc-400">
                <span>Report preview</span>
                {dirty && <span>Unsaved edits</span>}
              </div>
              {previewMessage ? (
                <p role="status" className="glass-card p-5 text-sm text-zinc-400">{previewMessage}</p>
              ) : (
                <article ref={preview} aria-label="Client report preview">
                  <BrandReportDocument
                    data={reportData}
                    campaign={activeCampaign}
                    content={content}
                    layout={template.layout}
                    colors={{
                      primaryColor: template.primaryColor,
                      secondaryColor: template.secondaryColor,
                      fontColor: template.fontColor,
                    }}
                  />
                </article>
              )}
            </div>
          </div>
        ) : (
          <p className="glass-card p-5 text-sm text-zinc-400">Add a campaign for this brand to generate a client report.</p>
        )}
      </section>
    );
  }

  return (
    <section className="brand-client-report space-y-4 print:space-y-0">
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        {!campaignId ? (
          <div>
            <Link href={`/brands/${brandId}`} className="text-sm text-zinc-400 hover:underline">← {data.brandName}</Link>
            <h1 className="mt-1 text-2xl font-semibold text-[#F4F4F5]">Client report</h1>
          </div>
        ) : (
          <p className="text-sm text-zinc-400">
            Campaign report for <span className="font-semibold text-[#F4F4F5]">{activeCampaign.name}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2" aria-label="Export report preview">
          <button type="button" className={btnSecondary} onClick={() => (router ? router.refresh() : window.location.reload())}>Refresh</button>
          {canExport && (
            <>
              <button type="button" className={btnSecondary} onClick={downloadCsv}>Download CSV</button>
              <button type="button" className={btnSecondary} onClick={copy}>Copy text</button>
              <button type="button" className={btnSecondary} onClick={download}>Download text</button>
              <button type="button" className={btnPrimary} onClick={async () => {
                await document.fonts.ready;
                window.print();
              }}>Print / Save PDF</button>
            </>
          )}
        </div>
        {exportStatus && <p role="status" className="w-full text-right text-sm text-zinc-400">{exportStatus}</p>}
      </div>
      {hasReportTarget ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(290px,360px)_minmax(0,1fr)] print:block">
          <aside className="no-print glass-card p-4" aria-label="Template settings">
            <h2 className="mb-3 text-base font-semibold">Template settings</h2>
            <h3 className="mb-3 text-center text-sm font-semibold text-slate-900">Performance deck</h3>
            <p className="mb-3 text-xs text-slate-500">
              {singleCampaign
                ? `Scoped to ${singleCampaign.name} (${data.brandName}).`
                : `Aggregated across ${campaignIds.size} ${campaignIds.size === 1 ? "campaign" : "campaigns"} for ${data.brandName}.`}
            </p>
            <fieldset className="space-y-3" disabled={pending}>
              <TemplateSection title="Report layout" open>
                <ColorControl
                  label="Primary color"
                  value={template.primaryColor}
                  onChange={(primaryColor) => setTemplate((current) => ({ ...current, primaryColor }))}
                />
                <ColorControl
                  label="Secondary color"
                  value={template.secondaryColor}
                  onChange={(secondaryColor) => setTemplate((current) => ({ ...current, secondaryColor }))}
                />
                <ColorControl
                  label="Font color"
                  value={template.fontColor}
                  onChange={(fontColor) => setTemplate((current) => ({ ...current, fontColor }))}
                />
              </TemplateSection>
              <ReportDetails
                filters={(
                  <>
                    {!campaignId && (
                      <Checklist title="Campaigns" empty="No campaigns available."
                        options={data.campaigns.map(({ id, name }) => ({ id, label: name }))}
                        selected={campaignIds} onChange={selectCampaigns} />
                    )}
                    <Checklist title="Influencers" empty="No influencers in the selected campaigns."
                      options={availableInfluencers.map((creator) => ({ id: creator.creatorId, label: influencerLabel(creator) }))}
                      selected={influencerIds} onChange={selectInfluencers} />
                  </>
                )}
                content={content}
                onChange={updateReportContent}
              />
              <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
                <PendingButton pending={pending} type="button" className={btnPrimary} disabled={!hasReportTarget} onClick={() => save()}>Save template</PendingButton>
                <button type="button" className={btnSecondary} onClick={() => save(true)}>Reset to default</button>
              </div>
            </fieldset>
            {saveStatus && <p role={saveStatus.error ? "alert" : "status"} className={`mt-2 text-sm ${saveStatus.error ? "text-red-700" : "text-emerald-700"}`}>{saveStatus.text}</p>}
          </aside>
          <div className="min-w-0 space-y-4">
            {!previewMessage && (
              <div className="no-print rounded-2xl border border-[#2A2C33] bg-[#141518] p-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#27272A] pb-4">
                  <div>
                    <div className="text-xs font-medium text-[#A1A1AA]">{data.brandName}</div>
                    <h2 className="mt-0.5 text-lg font-semibold text-[#F4F4F5]">{activeCampaign.name}</h2>
                    <p className="mt-1 text-xs text-[#A1A1AA]">
                      {activeCampaign.startDate
                        ? `${dateIN(activeCampaign.startDate)} – ${dateIN(activeCampaign.endDate)}`
                        : "Dates not set"}
                      {activeCampaign.poc ? ` · POC: ${activeCampaign.poc}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-4 text-right">
                    <div>
                      <div className="text-xs text-[#A1A1AA]">Total Influencers</div>
                      <div className="mt-0.5 text-lg font-bold tabular-nums text-[#F4F4F5]">{reportData.influencers.length}</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#A1A1AA]">Total Client Cost</div>
                      <div className="mt-0.5 text-lg font-bold tabular-nums text-[#4ADE80]">
                        {activeCampaign.costToClient != null ? inr(activeCampaign.costToClient) : "—"}
                      </div>
                    </div>
                  </div>
                </div>

                {reportData.influencers.length > 0 ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#27272A] text-[#A1A1AA]">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Name</th>
                          <th className="py-2 pr-3 font-medium">Handle / Profile Link</th>
                          <th className="py-2 pr-3 text-right font-medium">Followers</th>
                          <th className="py-2 pr-3 font-medium">Location</th>
                          <th className="py-2 pr-3 text-right font-medium">Client Cost</th>
                          <th className="py-2 pr-3 font-medium">Deliverables</th>
                          <th className="py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#27272A]/60 text-[#F4F4F5]">
                        {reportData.influencers.map((inf) => {
                          const handle = inf.handle ? inf.handle.replace(/^@/, "") : "";
                          const deliv = (inf.deliverables ?? []).map((d) => `${d.count} ${d.format}`).join(", ") || "—";
                          return (
                            <tr key={`${inf.campaignId}-${inf.creatorId}`}>
                              <td className="py-2.5 pr-3 font-medium">{inf.creatorName || "Creator"}</td>
                              <td className="py-2.5 pr-3 text-sky-300">
                                {handle ? (
                                  <a
                                    href={`https://www.instagram.com/${handle}/`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="hover:underline"
                                  >
                                    @{handle}
                                  </a>
                                ) : (
                                  <span className="text-[#A1A1AA]">—</span>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 text-right tabular-nums text-[#D4D4D8]">
                                {inf.followers != null ? compact(inf.followers) : "—"}
                              </td>
                              <td className="py-2.5 pr-3 text-[#A1A1AA]">{inf.city || "—"}</td>
                              <td className="py-2.5 pr-3 text-right tabular-nums font-medium text-[#4ADE80]">
                                {inf.costToClient != null ? inr(inf.costToClient) : "—"}
                              </td>
                              <td className="py-2.5 pr-3 text-[#D4D4D8]">{deliv}</td>
                              <td className="py-2.5">
                                <span className="rounded-full border border-[#3F3F46] bg-[#18191D] px-2 py-0.5 text-[11px] text-[#D4D4D8]">
                                  {inf.status ?? "Active"}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-[#A1A1AA]">No influencers linked to this campaign yet.</p>
                )}
              </div>
            )}

            <div className="no-print mb-2 flex justify-between gap-2 text-xs text-zinc-400">
              <span className="font-semibold">Report preview</span>
              {dirty && <span>Unsaved edits</span>}
            </div>
            {previewMessage ? (
              <p role="status" className="glass-card p-5 text-sm text-slate-600">{previewMessage}</p>
            ) : (
              <article ref={preview} aria-label="Client report preview">
                <BrandReportDocument
                  data={reportData}
                  campaign={activeCampaign}
                  content={content}
                  layout={template.layout}
                  colors={{
                    primaryColor: template.primaryColor,
                    secondaryColor: template.secondaryColor,
                    fontColor: template.fontColor,
                  }}
                />
              </article>
            )}
          </div>
        </div>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Add a campaign for this brand to generate a client report.</p>
      )}
    </section>
  );
}
