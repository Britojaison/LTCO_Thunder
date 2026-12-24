"use client";

import { useMemo, useState } from "react";
import { btnPrimary, btnSecondary, inputCls } from "@/components/ui";
import {
  computeQuickSchedule,
  toLocalDateString,
  toLocalTimeString,
  type ReminderCampaignOption,
  type ReminderInfluencerOption,
  type ReminderItem,
  type ReminderMemberOption,
  type ReminderPriority,
  type ReminderQuickPreset,
} from "@/lib/reminders-types";
import type { NewReminderPrefill } from "./reminders-provider";

const PRESETS: Array<{ value: ReminderQuickPreset; label: string }> = [
  { value: "later_today", label: "Later today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "in_2_days", label: "In 2 days" },
  { value: "in_3_days", label: "In 3 days" },
  { value: "next_week", label: "Next week" },
  { value: "custom", label: "Custom date & time" },
  { value: "note", label: "Save as note only" },
];

function formatPreview(dueDate: string, dueTime: string): string {
  if (!dueDate) return "";
  const dt = new Date(`${dueDate}T${dueTime || "10:00"}:00`);
  if (Number.isNaN(dt.getTime())) return dueDate;
  return dt.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ReminderDialog({
  open,
  editingItem,
  prefill,
  influencers,
  campaigns,
  members,
  currentUserId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingItem: ReminderItem | null;
  prefill?: NewReminderPrefill;
  influencers: ReminderInfluencerOption[];
  campaigns: ReminderCampaignOption[];
  members: ReminderMemberOption[];
  currentUserId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const initialPreset: ReminderQuickPreset = editingItem
    ? editingItem.itemType === "note"
      ? "note"
      : "custom"
    : prefill?.defaultPreset ?? "in_2_days";

  const initialComputed =
    initialPreset !== "custom" && initialPreset !== "note"
      ? computeQuickSchedule(initialPreset)
      : {
          dueDate:
            editingItem?.dueDate ??
            (editingItem?.scheduledAt ? toLocalDateString(new Date(editingItem.scheduledAt)) : toLocalDateString(new Date())),
          dueTime:
            editingItem?.dueTime ??
            (editingItem?.scheduledAt ? toLocalTimeString(new Date(editingItem.scheduledAt)) : "10:00"),
        };

  const [preset, setPreset] = useState<ReminderQuickPreset>(initialPreset);
  const [title, setTitle] = useState(editingItem?.title ?? prefill?.defaultTitle ?? "");
  const [description, setDescription] = useState(
    editingItem?.description ?? prefill?.defaultNote ?? "",
  );
  const [dueDate, setDueDate] = useState(initialComputed.dueDate);
  const [dueTime, setDueTime] = useState(initialComputed.dueTime);
  const [influencerId, setInfluencerId] = useState(
    editingItem?.influencerId ?? prefill?.influencerId ?? "",
  );
  const [influencerSearch, setInfluencerSearch] = useState("");
  const [influencerMenuOpen, setInfluencerMenuOpen] = useState(false);
  const [campaignId, setCampaignId] = useState(
    editingItem?.campaignId ?? prefill?.campaignId ?? "",
  );
  const [assignedTo, setAssignedTo] = useState(
    editingItem?.assignedTo ?? currentUserId ?? "",
  );
  const [priority, setPriority] = useState<ReminderPriority>(
    editingItem?.priority ?? "medium",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedInfluencer = useMemo(
    () => influencers.find((i) => i.id === influencerId) ?? null,
    [influencers, influencerId],
  );

  const filteredInfluencers = useMemo(() => {
    const q = influencerSearch.trim().toLowerCase();
    if (!q) return influencers.slice(0, 20);
    return influencers
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          (i.handle && i.handle.toLowerCase().includes(q)),
      )
      .slice(0, 20);
  }, [influencers, influencerSearch]);

  if (!open) return null;

  const isNote = preset === "note";

  function handlePresetChange(next: ReminderQuickPreset) {
    setPreset(next);
    setError(null);
    if (next !== "custom" && next !== "note") {
      const calc = computeQuickSchedule(next);
      setDueDate(calc.dueDate);
      setDueTime(calc.dueTime);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError("Enter a title.");
      return;
    }
    if (!isNote && !dueDate) {
      setError("Select a reminder date and time, or choose Save as note only.");
      return;
    }

    const scheduledAt =
      !isNote && dueDate
        ? new Date(`${dueDate}T${dueTime || "10:00"}:00`).toISOString()
        : null;

    setSaving(true);
    try {
      const url = editingItem ? `/api/reminders/${editingItem.id}` : "/api/reminders";
      const method = editingItem ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: isNote ? "note" : "reminder",
          title: title.trim(),
          description: description.trim() || null,
          due_date: isNote ? null : dueDate,
          due_time: isNote ? null : dueTime || "10:00",
          scheduled_at: scheduledAt,
          influencer_id: influencerId || null,
          campaign_id: campaignId || null,
          assigned_to: assignedTo || null,
          priority,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || "Unable to save reminder.");
        setSaving(false);
        return;
      }
      await onSaved();
      onClose();
    } catch {
      setError("Network error while saving.");
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#1C2430]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reminder-dialog-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[18px] border border-[#DCE5EF] bg-[#FFFFFF] p-6 shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#DCE5EF] pb-3">
          <h2 id="reminder-dialog-title" className="text-base font-semibold text-[#1C1917]">
            {editingItem ? "Edit reminder" : isNote ? "New note" : "New reminder"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-[#526174] hover:bg-[#EDF3F9] hover:text-[#1C1917]"
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-title">
              Title
            </label>
            <input
              id="rem-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Contact Nishita regarding reel pricing"
              maxLength={160}
              className={`${inputCls} mt-1 h-10`}
              required
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[#1C1917]">Remind me</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => {
                const active = preset === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => handlePresetChange(p.value)}
                    aria-pressed={active}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-[#FF7A1A]/30 bg-[#FFF3E8] text-[#B9540C]"
                        : "border-[#DCE5EF] bg-[#F8FAFC] text-[#526174] hover:border-[#C5D2E0] hover:text-[#1C1917]"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            {!isNote && dueDate && (
              <p className="mt-2 text-xs text-[#526174]">
                Scheduled for <strong className="font-semibold text-[#1C1917]">{formatPreview(dueDate, dueTime)}</strong>
              </p>
            )}
          </div>

          {!isNote && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-date">
                  Date
                </label>
                <input
                  id="rem-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => {
                    setPreset("custom");
                    setDueDate(e.target.value);
                  }}
                  className={`${inputCls} mt-1 h-10`}
                  required={!isNote}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-time">
                  Time
                </label>
                <input
                  id="rem-time"
                  type="time"
                  value={dueTime}
                  onChange={(e) => {
                    setPreset("custom");
                    setDueTime(e.target.value);
                  }}
                  className={`${inputCls} mt-1 h-10`}
                />
              </div>
            </div>
          )}

          {/* Searchable Influencer Selector */}
          <div className="relative">
            <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-inf-search">
              Related influencer (optional)
            </label>
            {selectedInfluencer ? (
              <div className="mt-1 flex items-center justify-between gap-2 rounded-[12px] border border-[#DCE5EF] bg-[#F8FAFC] px-3 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  {selectedInfluencer.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={selectedInfluencer.avatarUrl}
                      alt=""
                      className="h-7 w-7 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FFE5CE] text-xs font-semibold text-[#B9540C]">
                      {selectedInfluencer.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#1C1917]">
                      {selectedInfluencer.name}
                    </p>
                    {selectedInfluencer.handle && (
                      <p className="truncate text-[11px] text-[#526174]">
                        @{selectedInfluencer.handle}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInfluencerId("");
                    setInfluencerSearch("");
                  }}
                  className="text-xs font-medium text-[#526174] hover:text-[#DC2626]"
                >
                  Clear
                </button>
              </div>
            ) : (
              <div className="relative mt-1">
                <input
                  id="rem-inf-search"
                  type="text"
                  value={influencerSearch}
                  onFocus={() => setInfluencerMenuOpen(true)}
                  onChange={(e) => {
                    setInfluencerSearch(e.target.value);
                    setInfluencerMenuOpen(true);
                  }}
                  placeholder="Search creator by name or @handle..."
                  className={`${inputCls} h-10`}
                />
                {influencerMenuOpen && filteredInfluencers.length > 0 && (
                  <ul className="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-[12px] border border-[#DCE5EF] bg-[#FFFFFF] p-1 shadow-lg">
                    {filteredInfluencers.map((inf) => (
                      <li key={inf.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setInfluencerId(inf.id);
                            setInfluencerMenuOpen(false);
                            setInfluencerSearch("");
                          }}
                          className="flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-left hover:bg-[#FFF3E8]"
                        >
                          {inf.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={inf.avatarUrl}
                              alt=""
                              className="h-7 w-7 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FFE5CE] text-xs font-semibold text-[#B9540C]">
                              {inf.name.charAt(0).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#1C1917]">
                              {inf.name}
                            </p>
                            {inf.handle && (
                              <p className="truncate text-[11px] text-[#526174]">@{inf.handle}</p>
                            )}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-campaign">
                Related campaign (optional)
              </label>
              <select
                id="rem-campaign"
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className={`${inputCls} mt-1 h-10`}
              >
                <option value="">None</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-assignee">
                Assign to
              </label>
              <select
                id="rem-assignee"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className={`${inputCls} mt-1 h-10`}
              >
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.userId === currentUserId ? `${m.name} (Me)` : m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-priority">
              Priority
            </label>
            <select
              id="rem-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as ReminderPriority)}
              className={`${inputCls} mt-1 h-10`}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1C1917]" htmlFor="rem-desc">
              Note / Description (optional)
            </label>
            <textarea
              id="rem-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Follow-up details, pricing notes, or next steps..."
              maxLength={2000}
              className={`${inputCls} mt-1 py-2`}
            />
          </div>

          {error && (
            <p role="alert" className="rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[#DCE5EF] pt-3">
            <button type="button" onClick={onClose} className={`${btnSecondary} h-9 px-4`}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={`${btnPrimary} h-9 px-4`}>
              {saving ? "Saving..." : isNote ? "Save note" : "Save reminder"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
