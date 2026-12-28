"use client";

import { useActionState, useState } from "react";
import { PendingButton } from "@/components/ui/pending-button";
import { brandingAction, type State } from "./actions";

export function BrandingForm({
  name,
  color,
  logoUrl,
  presets,
}: {
  name: string;
  color: string;
  logoUrl?: string;
  presets: string[];
}) {
  const [state, action, pending] = useActionState<State, FormData>(brandingAction, {});
  const [c, setC] = useState(color);
  const [preview, setPreview] = useState<string | undefined>(logoUrl);
  const [agency, setAgency] = useState(name);

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-5">
        <div>
          <h2 className="text-base font-semibold text-[#1C1917]">Agency Branding</h2>
          <p className="mt-0.5 text-xs text-[#78716C]">
            Customize the agency name, logo, and accent color shown on client reports.
          </p>
        </div>
        {state.ok && <span className="text-xs font-medium text-[#15803D]">{state.ok}</span>}
      </div>

      <form action={action} className="grid gap-8 border-t border-[#E5E7EB] pt-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left: Branding Controls */}
        <div className="space-y-4">
          {state.error && (
            <p className="rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {state.error}
            </p>
          )}

          <div>
            <label htmlFor="branding-agency-name" className="block text-xs font-medium text-[#1C1917]">
              Agency name
            </label>
            <input
              id="branding-agency-name"
              name="name"
              required
              value={agency}
              onChange={(e) => setAgency(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm text-[#1C1917] focus:border-[#FB923C] focus:outline-none focus:ring-2 focus:ring-[#FB923C]/20"
            />
          </div>

          <div>
            <label htmlFor="branding-logo" className="block text-xs font-medium text-[#1C1917]">
              Logo
            </label>
            <p className="mt-0.5 text-xs text-[#78716C]">
              PNG, JPG, WebP or SVG, under 900 KB. A wide logo with a transparent background works best.
            </p>
            <input
              id="branding-logo"
              type="file"
              name="logo"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="mt-2 block w-full text-xs text-[#526174] file:mr-3 file:rounded-lg file:border file:border-[#E5E7EB] file:bg-[#F9FBFA] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[#1C1917] hover:file:bg-[#F3F4F6]"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setPreview(URL.createObjectURL(f));
              }}
            />
          </div>

          {logoUrl && (
            <label className="flex items-center gap-2 text-xs text-[#1C1917]">
              <input
                type="checkbox"
                name="remove_logo"
                onChange={(e) => setPreview(e.target.checked ? undefined : logoUrl)}
              />
              <span>Remove current logo</span>
            </label>
          )}

          <div>
            <span className="block text-xs font-medium text-[#1C1917]">Report color</span>
            <p className="mt-0.5 text-xs text-[#78716C]">
              Used for headings and accents in client reports.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setC(p)}
                  aria-label={`Use ${p}`}
                  className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-105 ${
                    c.toLowerCase() === p
                      ? "border-[#1C1917]"
                      : "border-white ring-1 ring-[#E5E7EB]"
                  }`}
                  style={{ backgroundColor: p }}
                />
              ))}
              <input
                type="color"
                value={c}
                onChange={(e) => setC(e.target.value)}
                className="h-8 w-10 cursor-pointer rounded-lg border border-[#E5E7EB] bg-white p-0.5"
                aria-label="Custom color"
              />
              <input
                name="color"
                value={c}
                onChange={(e) => setC(e.target.value)}
                className="h-8 w-28 rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-2.5 font-mono text-xs text-[#1C1917] focus:border-[#FB923C] focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-2">
            <PendingButton
              pending={pending}
              className="inline-flex h-9 items-center justify-center rounded-[10px] bg-[#FB923C] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#F97316] disabled:opacity-50"
            >
              Save Branding
            </PendingButton>
          </div>
        </div>

        {/* Right: Live Client Report Preview */}
        <div>
          <p className="mb-2 text-xs font-medium text-[#78716C]">Live client report preview</p>
          <div className="aspect-[1/1.35] rounded-[14px] border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-none">
            <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-3">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="" className="h-7 max-w-[65%] object-contain" />
              ) : (
                <span className="text-xs font-bold tracking-tight" style={{ color: c }}>
                  {agency || "Your Agency"}
                </span>
              )}
              <span className="text-[9px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                Report
              </span>
            </div>

            <div className="mt-10 text-[9px] font-semibold uppercase tracking-wider text-[#78716C]">
              Client Campaign
            </div>
            <div className="mt-1 text-base font-semibold leading-tight text-[#1C1917]">
              Campaign performance report
            </div>
            <div className="mt-2.5 h-1 w-10 rounded-full" style={{ backgroundColor: c }} />

            <div className="mt-7 text-[10px] font-semibold" style={{ color: c }}>
              Summary metrics
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-9 rounded-lg border border-[#E5E7EB] bg-[#F9FBFA] p-1.5"
                >
                  <div className="h-1.5 w-6 rounded bg-[#E5E7EB]" />
                  <div
                    className="mt-2 h-2 w-8 rounded opacity-70"
                    style={{ backgroundColor: c }}
                  />
                </div>
              ))}
            </div>

            <div className="mt-6 space-y-1.5">
              <div className="h-2 w-full rounded bg-[#F3F4F6]" />
              <div className="h-2 w-4/5 rounded bg-[#F3F4F6]" />
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
