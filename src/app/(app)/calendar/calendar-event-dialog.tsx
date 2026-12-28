"use client";

import { useState } from "react";
import { btnPrimary, btnSecondary, inputCls } from "@/components/ui";
import type { CalendarEvent, CalendarPageData } from "@/lib/calendar-types";

export type EventDialogCategory =
  | "todo"
  | "planning"
  | "content_deadline"
  | "payment_deadline"
  | "campaign_event";

const CATEGORY_LABELS: Array<{ value: EventDialogCategory; label: string }> = [
  { value: "todo", label: "To-do" },
  { value: "planning", label: "Planning" },
  { value: "content_deadline", label: "Content deadline" },
  { value: "payment_deadline", label: "Payment deadline" },
  { value: "campaign_event", label: "General campaign event" },
];

export function CalendarEventDialog({
  open,
  defaultDate,
  editingEvent,
  campaigns,
  members,
  dealsForPayment,
  onClose,
  onSaved,
}: {
  open: boolean;
  defaultDate: string;
  editingEvent: CalendarEvent | null;
  campaigns: CalendarPageData["campaigns"];
  members: CalendarPageData["members"];
  dealsForPayment: CalendarPageData["dealsForPayment"];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const initialCategory: EventDialogCategory = editingEvent?.itemType ?? "todo";
  const [category, setCategory] = useState<EventDialogCategory>(initialCategory);
  const [title, setTitle] = useState(editingEvent?.title ?? "");
  const [campaignId, setCampaignId] = useState(editingEvent?.campaignId ?? "");
  const [assignedTo, setAssignedTo] = useState(editingEvent?.assignedToId ?? "");
  const [dueDate, setDueDate] = useState(editingEvent?.startDate ?? defaultDate);
  const [endDate, setEndDate] = useState(
    editingEvent && editingEvent.endDate !== editingEvent.startDate ? editingEvent.endDate : "",
  );
  const [dueTime, setDueTime] = useState(editingEvent?.dueTime ?? "");
  const [priority, setPriority] = useState<"low" | "medium" | "high">(
    editingEvent?.priority ?? "medium",
  );
  const [status, setStatus] = useState<"pending" | "in_progress" | "completed">(
    editingEvent?.itemStatus ?? "pending",
  );
  const [notes, setNotes] = useState(editingEvent?.notes ?? "");
  const [dealId, setDealId] = useState(dealsForPayment[0]?.id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isEditing = Boolean(editingEvent);
  const isPayment = category === "payment_deadline";
  const showEndDate = category === "planning" || category === "campaign_event";
  const showTimeAndPriority = category === "todo" || category === "content_deadline";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (isPayment) {
      if (!dealId) {
        setError("Select a creator deal to set its payment deadline.");
        return;
      }
      if (!dueDate) {
        setError("Select a payment due date.");
        return;
      }
    } else {
      if (!title.trim()) {
        setError("Enter a title.");
        return;
      }
      if (!dueDate) {
        setError("Select a start/due date.");
        return;
      }
      if (showEndDate && endDate && endDate < dueDate) {
        setError("End date must be on or after the start date.");
        return;
      }
    }

    setSaving(true);
    try {
      const url = isEditing ? `/api/calendar/${editingEvent!.sourceId}` : "/api/calendar";
      const method = isEditing ? "PATCH" : "POST";

      const payload = isPayment
        ? {
            category: "payment_deadline",
            deal_id: dealId,
            due_date: dueDate,
          }
        : {
            item_type: category,
            title: title.trim(),
            due_date: dueDate,
            end_date: showEndDate && endDate ? endDate : null,
            due_time: showTimeAndPriority && dueTime ? dueTime : null,
            priority: category === "todo" ? priority : "medium",
            status: category === "todo" ? status : "pending",
            campaign_id: campaignId || null,
            assigned_to: assignedTo || null,
            notes: notes.trim() || null,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || "Unable to save calendar event.");
        setSaving(false);
        return;
      }

      await onSaved();
      onClose();
    } catch {
      setError("Network error while saving. Please try again.");
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C2430]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendar-event-dialog-title"
    >
      <div className="w-full max-w-lg rounded-[16px] border border-[#DCE5EF] bg-[#FFFFFF] p-6 shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#DCE5EF] pb-3">
          <h2 id="calendar-event-dialog-title" className="text-base font-semibold text-[#1C2430]">
            {isEditing ? "Edit task / event" : "New calendar event"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-[#526174] transition hover:bg-[#EDF3F9] hover:text-[#1C2430]"
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {!isEditing && (
            <div>
              <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-category">
                Event type
              </label>
              <select
                id="cal-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as EventDialogCategory);
                  setError(null);
                }}
                className={`${inputCls} mt-1 h-10`}
              >
                {CATEGORY_LABELS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isPayment ? (
            <>
              <div>
                <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-deal">
                  Creator deal
                </label>
                {dealsForPayment.length === 0 ? (
                  <p className="mt-1.5 rounded-[10px] border border-[#DCE5EF] bg-[#F8FAFC] px-3 py-2 text-xs text-[#526174]">
                    No active creator deals found. Add an influencer to a campaign first to set a payment deadline.
                  </p>
                ) : (
                  <select
                    id="cal-deal"
                    value={dealId}
                    onChange={(e) => setDealId(e.target.value)}
                    className={`${inputCls} mt-1 h-10`}
                  >
                    {dealsForPayment.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label} ({d.paymentStatus.replace("_", " ")})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-pay-date">
                  Payment due date
                </label>
                <input
                  id="cal-pay-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={`${inputCls} mt-1 h-10`}
                  required
                />
                <p className="mt-1 text-xs text-[#526174]">
                  Updates the existing deal&apos;s payment due date without creating a duplicate financial record.
                </p>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-title">
                  Title
                </label>
                <input
                  id="cal-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    category === "todo"
                      ? "e.g., Follow up on reel draft"
                      : category === "planning"
                        ? "e.g., Q1 Creator Shortlisting"
                        : "e.g., Final reel submission"
                  }
                  maxLength={160}
                  className={`${inputCls} mt-1 h-10`}
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-due-date">
                    {showEndDate ? "Start date" : "Due date"}
                  </label>
                  <input
                    id="cal-due-date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className={`${inputCls} mt-1 h-10`}
                    required
                  />
                </div>

                {showEndDate ? (
                  <div>
                    <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-end-date">
                      End date (optional)
                    </label>
                    <input
                      id="cal-end-date"
                      type="date"
                      value={endDate}
                      min={dueDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className={`${inputCls} mt-1 h-10`}
                    />
                  </div>
                ) : showTimeAndPriority ? (
                  <div>
                    <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-due-time">
                      Due time (optional)
                    </label>
                    <input
                      id="cal-due-time"
                      type="time"
                      value={dueTime}
                      onChange={(e) => setDueTime(e.target.value)}
                      className={`${inputCls} mt-1 h-10`}
                    />
                  </div>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-campaign">
                    Related campaign
                  </label>
                  <select
                    id="cal-campaign"
                    value={campaignId}
                    onChange={(e) => setCampaignId(e.target.value)}
                    className={`${inputCls} mt-1 h-10`}
                  >
                    <option value="">No specific campaign</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-member">
                    Assigned team member
                  </label>
                  <select
                    id="cal-member"
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    className={`${inputCls} mt-1 h-10`}
                  >
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {category === "todo" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-priority">
                      Priority
                    </label>
                    <select
                      id="cal-priority"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as "low" | "medium" | "high")}
                      className={`${inputCls} mt-1 h-10`}
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-status">
                      Status
                    </label>
                    <select
                      id="cal-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as "pending" | "in_progress" | "completed")}
                      className={`${inputCls} mt-1 h-10`}
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In progress</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#1C2430]" htmlFor="cal-notes">
                  Notes (optional)
                </label>
                <textarea
                  id="cal-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={1000}
                  placeholder="Context, deliverables, or next steps..."
                  className={`${inputCls} mt-1 py-2`}
                />
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[#DCE5EF] pt-3">
            <button type="button" onClick={onClose} className={`${btnSecondary} h-9 px-4`}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || (isPayment && dealsForPayment.length === 0)}
              className={`${btnPrimary} h-9 px-4`}
            >
              {saving ? "Saving..." : isEditing ? "Save changes" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
