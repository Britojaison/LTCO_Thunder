"use client";

import { useDeferredValue, useMemo, useState } from "react";
import type { BotAction, BotActionIcon, BotMessage, BotSelectionOption } from "@/lib/mobile/bot/types";

function ActionIcon({ icon }: { icon: BotActionIcon }) {
  const props = {
    className: "h-4 w-4 shrink-0 text-[#FF7A1A]",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.9",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (icon) {
    case "add_influencer":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M19 8v6" />
          <path d="M22 11h-6" />
        </svg>
      );
    case "add_reel":
      return (
        <svg {...props}>
          <rect width="18" height="18" x="3" y="3" rx="2" />
          <path d="m9 8 6 4-6 4Z" />
        </svg>
      );
    case "create_campaign":
      return (
        <svg {...props}>
          <path d="M12 10v6" />
          <path d="M9 13h6" />
          <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
        </svg>
      );
    case "help":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <path d="M12 17h.01" />
        </svg>
      );
  }
}

function formatBubbleTime(iso: string): string {
  try {
    return new Date(iso)
      .toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      })
      .replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
  } catch {
    return "";
  }
}

export function BotTypingIndicator() {
  return (
    <div className="flex justify-start">
      <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-[#DCE5EF] bg-[#FFFFFF] px-3.5 py-2.5">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#FF7A1A] [animation-delay:-0.2s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#FF7A1A] [animation-delay:-0.1s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#FF7A1A]" />
      </div>
    </div>
  );
}

const KIND_CARD_CLS: Record<BotMessage["kind"], string> = {
  text: "border-[#E5E7EB] bg-[#FFFFFF] text-[#1C2430]",
  confirmation: "border-[#E5E7EB] bg-[#FFFFFF] text-[#1C2430]",
  success: "border-emerald-200 bg-emerald-50/80 text-emerald-950",
  error: "border-rose-200 bg-rose-50/80 text-rose-950",
  warning: "border-amber-200 bg-amber-50/80 text-amber-950",
  form: "border-[#E5E7EB] bg-[#FFFFFF] text-[#1C2430]",
  selection: "border-[#E5E7EB] bg-[#FFFFFF] text-[#1C2430]",
};

export function BotMessageBubble({
  message,
  onAction,
  onSelectOption,
  onSubmitForm,
  busy = false,
  isLatestBot = true,
}: {
  message: BotMessage;
  onAction: (action: BotAction, message: BotMessage) => void;
  onSelectOption?: (option: BotSelectionOption, message: BotMessage) => void;
  onSubmitForm?: (values: Record<string, string>, message: BotMessage) => void;
  busy?: boolean;
  isLatestBot?: boolean;
}) {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (message.form?.fields ?? []).map((f) => [f.name, f.defaultValue ?? ""]),
    ),
  );

  const filteredOptions = useMemo(() => {
    const opts = message.selection?.options ?? [];
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return opts;
    return opts.filter(
      (o) =>
        o.title.toLowerCase().includes(q) ||
        (o.subtitle?.toLowerCase().includes(q) ?? false),
    );
  }, [message.selection, deferredSearch]);

  if (message.sender === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[84%] rounded-2xl rounded-br-sm bg-[#FFF0E3] px-3.5 py-2.5 text-[14.5px] leading-relaxed text-[#1C2430]">
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{message.text}</p>
          <div suppressHydrationWarning className="mt-1 text-right text-[11px] text-[#71717A] tabular-nums">
            {formatBubbleTime(message.timestamp)}
          </div>
        </div>
      </div>
    );
  }

  const hasRichBody = Boolean(
    message.form ||
      message.selection ||
      message.influencerCards?.length ||
      message.campaignCards?.length,
  );

  return (
    <div className="flex justify-start">
      <div className="max-w-[90%] space-y-2 sm:max-w-[80%]">
        <div
          className={`${hasRichBody ? "w-full" : "w-fit max-w-full"} rounded-2xl rounded-bl-sm border px-3.5 py-2.5 text-[14.5px] leading-relaxed ${KIND_CARD_CLS[message.kind]}`}
        >
          {message.title && (
            <div className="mb-1 text-[13.5px] font-medium text-[#1C2430]">
              {message.title}
            </div>
          )}
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{message.text}</p>

          {message.influencerCards && message.influencerCards.length > 0 && (
            <div className="mt-2.5 space-y-2 border-t border-[#E5E7EB] pt-2.5">
              {message.influencerCards.map((inf) => (
                <div
                  key={inf.id}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#1C2430]">{inf.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-[#EA580C]">
                      @{inf.handle}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#64748B]">
                    {inf.followers !== null && (
                      <span>{inf.followers.toLocaleString("en-IN")} followers</span>
                    )}
                    {inf.city && <span>{inf.city}</span>}
                    {inf.engagementRate !== null && <span>ER {inf.engagementRate}%</span>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {message.campaignCards && message.campaignCards.length > 0 && (
            <div className="mt-2.5 space-y-2 border-t border-[#E5E7EB] pt-2.5">
              {message.campaignCards.map((camp) => (
                <div
                  key={camp.id}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#1C2430]">{camp.name}</span>
                    <span className="shrink-0 rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-medium capitalize text-[#526174]">
                      {camp.status}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#64748B]">
                    {camp.brand && <span>{camp.brand}</span>}
                    <span>{camp.influencerCount} influencer{camp.influencerCount === 1 ? "" : "s"}</span>
                    {(camp.startDate || camp.endDate) && (
                      <span>
                        {camp.startDate ?? "—"} → {camp.endDate ?? "—"}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {message.selection && (
            <div className="mt-3 space-y-2 border-t border-[#E4E4E7] pt-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                {message.selection.title}
              </div>
              {message.selection.searchable && (
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search…"
                  className="h-9 w-full rounded-lg border border-[#DCE5EF] bg-[#F9FBFA] px-3 text-xs text-[#1C2430] placeholder:text-[#71717A] focus:border-[#FF7A1A] focus:outline-none"
                />
              )}
              <div
                className={
                  message.selection.layout === "grid"
                    ? "grid grid-cols-2 gap-2"
                    : "space-y-1.5"
                }
              >
                {filteredOptions.map((opt) => {
                  const isSelected = Boolean(opt.active) || selectedOptionId === opt.id;
                  if (message.selection?.layout === "grid") {
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={busy || !isLatestBot}
                        onClick={() => {
                          setSelectedOptionId(opt.id);
                          onSelectOption?.(opt, message);
                        }}
                        title={opt.title}
                        className={`flex h-11 w-full min-w-0 items-center rounded-xl border px-3 text-left font-sans text-[13px] font-medium transition-colors ${
                          isSelected
                            ? "border-[#FF7A1A]/60 bg-[#FFF3E8] text-[#1C2430]"
                            : "border-[#E5E7EB] bg-[#F9FBFA] text-[#1C2430] hover:border-[#FF7A1A]/40 hover:bg-[#FFF3E8]/50 active:bg-[#FFF3E8]"
                        } disabled:opacity-60`}
                      >
                        <span className="block w-full truncate">{opt.title}</span>
                      </button>
                    );
                  }
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busy || !isLatestBot}
                      onClick={() => {
                        setSelectedOptionId(opt.id);
                        onSelectOption?.(opt, message);
                      }}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? "border-[#FF7A1A]/50 bg-[#FFF3E8] text-[#1C2430]"
                          : "border-[#DCE5EF] bg-[#F9FBFA] text-[#1C2430] hover:border-[#FF7A1A]/40 hover:bg-[#FFF3E8]/40"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{opt.title}</div>
                        {opt.subtitle && (
                          <div className="truncate text-[11px] text-[#64748B]">{opt.subtitle}</div>
                        )}
                      </div>
                      {opt.badge && (
                        <span className="shrink-0 rounded-full bg-[#FF7A1A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                          {opt.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
                {filteredOptions.length === 0 && (
                  <p
                    className={`${
                      message.selection.layout === "grid" ? "col-span-2 " : ""
                    }py-2 text-center text-xs text-[#64748B]`}
                  >
                    No matching items.
                  </p>
                )}
              </div>
            </div>
          )}

          {message.form && (
            <form
              className="mt-3 space-y-2.5 border-t border-[#E4E4E7] pt-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!isLatestBot) return;
                onSubmitForm?.(formValues, message);
              }}
            >
              <div className="text-xs font-semibold text-[#1C2430]">{message.form.title}</div>
              {message.form.fields.map((field) => (
                <label key={field.name} className="block">
                  <span className="text-[11px] font-medium text-[#526174]">
                    {field.label}
                    {field.required && <span className="ml-0.5 text-[#FF7A1A]">*</span>}
                  </span>
                  {field.type === "select" ? (
                    <select
                      required={field.required}
                      value={formValues[field.name] ?? ""}
                      onChange={(e) =>
                        setFormValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                      }
                      className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-3 text-xs text-[#1C2430] focus:border-[#D1D5DB] focus:bg-[#FFFFFF] focus:outline-none"
                    >
                      {(field.options ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.type ?? "text"}
                      required={field.required}
                      placeholder={field.placeholder}
                      value={formValues[field.name] ?? ""}
                      onChange={(e) =>
                        setFormValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                      }
                      className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-3 text-xs text-[#1C2430] placeholder:text-[#71717A] focus:border-[#D1D5DB] focus:bg-[#FFFFFF] focus:outline-none"
                    />
                  )}
                </label>
              ))}
              <button
                type="submit"
                disabled={busy || !isLatestBot}
                className="min-h-[40px] w-full rounded-xl bg-[#FF7A1A] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#F06B0C] disabled:opacity-60"
              >
                {message.form.submitLabel}
              </button>
            </form>
          )}

          <div suppressHydrationWarning className="mt-1 text-[11px] text-[#71717A] tabular-nums">
            {formatBubbleTime(message.timestamp)}
          </div>
        </div>

        {message.actions && message.actions.length > 0 && (
          <div
            className={
              message.actionLayout === "grid"
                ? "grid w-full grid-cols-2 gap-2"
                : "flex flex-wrap gap-2"
            }
          >
            {message.actions.map((action) => {
              const isGlobalWelcome = message.actionLayout === "grid";
              const disabled = busy || (!isLatestBot && !isGlobalWelcome);
              return (
                <button
                  key={action.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onAction(action, message)}
                  className={
                    message.actionLayout === "grid"
                      ? `${action.span === 2 ? "col-span-2 " : ""}flex h-[44px] w-full items-center gap-2 rounded-[12px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-left text-[13px] font-medium text-[#1C2430] transition-colors hover:border-[#FF7A1A]/40 hover:bg-[#FFF0E3]/60 active:bg-[#FFF0E3] disabled:opacity-50`
                      : `min-h-[38px] rounded-xl border px-3.5 py-1.5 text-[13px] font-medium transition-colors active:scale-[0.98] disabled:opacity-50 ${
                          action.variant === "danger"
                            ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                            : "border-[#E5E7EB] bg-[#FFFFFF] text-[#EA580C] hover:border-[#FF7A1A]/40 hover:bg-[#FFF0E3]/60 active:bg-[#FFF0E3]"
                        }`
                  }
                >
                  {action.icon && <ActionIcon icon={action.icon} />}
                  <span className="truncate">{action.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
