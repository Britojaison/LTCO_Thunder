"use client";

import { useState } from "react";
import {
  CAMPAIGN_CARD_COLORS,
  resolveCampaignPalette,
  type CampaignCardColorKey,
} from "@/lib/campaign-colors";

export function CardColorPicker({
  name = "card_color",
  defaultValue = null,
  value: controlledValue,
  onChange,
}: {
  name?: string;
  defaultValue?: string | null;
  value?: string | null;
  onChange?: (next: CampaignCardColorKey | null) => void;
}) {
  const [internal, setInternal] = useState<string | null>(defaultValue ?? null);
  const current = controlledValue !== undefined ? controlledValue : internal;
  const activePreset = CAMPAIGN_CARD_COLORS.find((c) => c.key === current) ?? null;
  const previewPalette = resolveCampaignPalette(current, 0);

  function select(next: CampaignCardColorKey | null) {
    if (controlledValue === undefined) {
      setInternal(next);
    }
    onChange?.(next);
  }

  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={current ?? ""} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#475569]">Card Color</span>
        <span className="text-xs text-[#64748B]">
          {activePreset ? activePreset.label : "Auto (default rotation)"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {/* Auto swatch */}
        <button
          type="button"
          onClick={() => select(null)}
          title="Auto (automatic card color)"
          aria-label="Auto card color"
          aria-pressed={!current}
          className={`relative flex h-8 w-8 items-center justify-center rounded-full border border-[#CBD5E1] bg-gradient-to-br from-[#2DD4BF] via-[#8B5CF6] to-[#FB7138] transition ${
            !current
              ? "ring-2 ring-[#18181B] ring-offset-2 ring-offset-white"
              : "opacity-80 hover:opacity-100"
          }`}
        >
          {!current && (
            <svg className="h-3.5 w-3.5 text-white drop-shadow" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42 0l-3.25-3.27a1 1 0 1 1 1.42-1.41l2.54 2.556 6.54-6.584a1 1 0 0 1 1.414-.006Z" clipRule="evenodd" />
            </svg>
          )}
        </button>

        {CAMPAIGN_CARD_COLORS.map((preset) => {
          const active = current === preset.key;
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() => select(preset.key)}
              title={preset.label}
              aria-label={preset.label}
              aria-pressed={active}
              style={{ backgroundColor: preset.swatch }}
              className={`relative flex h-8 w-8 items-center justify-center rounded-full border border-[#CBD5E1] transition ${
                active
                  ? "ring-2 ring-[#18181B] ring-offset-2 ring-offset-white"
                  : "opacity-85 hover:scale-105 hover:opacity-100"
              }`}
            >
              {active && (
                <svg className="h-3.5 w-3.5 text-[#09090B]" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fillRule="evenodd" d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42 0l-3.25-3.27a1 1 0 1 1 1.42-1.41l2.54 2.556 6.54-6.584a1 1 0 0 1 1.414-.006Z" clipRule="evenodd" />
                </svg>
              )}
            </button>
          );
        })}

        {/* Gradient live preview pill matching campaign card */}
        <div
          className="ml-auto hidden items-center gap-2 rounded-xl border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-[#1C1917] sm:flex"
          style={{
            background:
              previewPalette.deep === "#FFFFFF" && previewPalette.mid === "#FFFFFF"
                ? "#FFFFFF"
                : `linear-gradient(135deg, ${previewPalette.deep}, ${previewPalette.mid})`,
          }}
        >
          <span
            className="h-2.5 w-2.5 rounded-full border border-black/15"
            style={{ backgroundColor: activePreset ? activePreset.swatch : previewPalette.accent }}
          />
          <span>{activePreset ? activePreset.label : "Auto preview"}</span>
        </div>
      </div>
    </div>
  );
}
