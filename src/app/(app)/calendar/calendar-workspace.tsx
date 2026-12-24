"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { btnPrimary, btnSecondary, filterSelectCls } from "@/components/ui";
import { inr } from "@/lib/format";
import {
  EVENT_TYPE_META,
  type CalendarEvent,
  type CalendarFilterCategory,
  type CalendarPageData,
} from "@/lib/calendar-types";
import { CalendarEventDialog } from "./calendar-event-dialog";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const FILTER_CATEGORIES: Array<{ value: CalendarFilterCategory; label: string }> = [
  { value: "all", label: "All events" },
  { value: "campaigns", label: "Campaign events" },
  { value: "campaign_start", label: "Campaign start" },
  { value: "campaign_end", label: "Campaign end" },
  { value: "planning", label: "Planning" },
  { value: "live", label: "Live" },
  { value: "pending_closure", label: "Pending closure / Review" },
  { value: "completed_campaigns", label: "Completed campaigns" },
  { value: "expected_payments", label: "Expected payments" },
  { value: "completed_payments", label: "Completed payments" },
  { value: "overdue_payments", label: "Overdue payments" },
  { value: "todos", label: "To-dos" },
  { value: "content_deadlines", label: "Content deadlines" },
];

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatDateHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function eventOccursOnDate(ev: CalendarEvent, dateStr: string): boolean {
  return ev.startDate <= dateStr && ev.endDate >= dateStr;
}

export function CalendarWorkspace({ initialData }: { initialData: CalendarPageData }) {
  const [data, setData] = useState<CalendarPageData>(initialData);
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [view, setView] = useState<"month" | "agenda">("month");
  const [selectedDate, setSelectedDate] = useState<string>(initialData.today);
  const [categoryFilter, setCategoryFilter] = useState<CalendarFilterCategory>("all");
  const [brandFilter, setBrandFilter] = useState<string>("");
  const [campaignFilter, setCampaignFilter] = useState<string>("");
  const [memberFilter, setMemberFilter] = useState<string>("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function fetchMonth(monthKey: string) {
    setLoadingMonth(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/calendar?month=${encodeURIComponent(monthKey)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(j.error || "Unable to load calendar events.");
        return;
      }
      const next = (await res.json()) as CalendarPageData;
      setData(next);
    } catch {
      setActionError("Network error while loading calendar.");
    } finally {
      setLoadingMonth(false);
    }
  }

  const filteredEvents = useMemo(() => {
    return data.events.filter((ev) => {
      if (categoryFilter !== "all" && !ev.categories.includes(categoryFilter)) return false;
      if (brandFilter && ev.brandId !== brandFilter) return false;
      if (campaignFilter && ev.campaignId !== campaignFilter) return false;
      if (memberFilter && ev.assignedToId !== memberFilter) return false;
      return true;
    });
  }, [data.events, categoryFilter, brandFilter, campaignFilter, memberFilter]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const day of data.days) {
      const dayEvents = filteredEvents
        .filter((ev) => eventOccursOnDate(ev, day))
        .sort((a, b) => {
          if (a.isSpan !== b.isSpan) return a.isSpan ? -1 : 1;
          return a.title.localeCompare(b.title);
        });
      map.set(day, dayEvents);
    }
    return map;
  }, [data.days, filteredEvents]);

  const selectedDayEvents = useMemo(() => {
    return filteredEvents.filter((ev) => eventOccursOnDate(ev, selectedDate));
  }, [filteredEvents, selectedDate]);

  const agendaGroups = useMemo(() => {
    const today = data.today;
    const tomorrow = addDays(today, 1);

    const todayList = filteredEvents.filter((ev) => eventOccursOnDate(ev, today));
    const tomorrowList = filteredEvents.filter((ev) => eventOccursOnDate(ev, tomorrow));
    const upcomingList = filteredEvents
      .filter((ev) => ev.startDate > tomorrow)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

    return [
      { key: "today", label: "Today", dateHint: formatDateHeading(today), items: todayList },
      { key: "tomorrow", label: "Tomorrow", dateHint: formatDateHeading(tomorrow), items: tomorrowList },
      { key: "upcoming", label: "Upcoming", dateHint: `After ${tomorrow}`, items: upcomingList },
    ];
  }, [data.today, filteredEvents]);

  async function toggleTodoComplete(ev: CalendarEvent) {
    if (ev.source !== "calendar_item") return;
    setBusyId(ev.sourceId);
    setActionError(null);
    const nextStatus = ev.itemStatus === "completed" ? "pending" : "completed";
    try {
      const res = await fetch(`/api/calendar/${ev.sourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(j.error || "Unable to update task.");
        return;
      }
      await fetchMonth(data.monthKey);
    } finally {
      setBusyId(null);
    }
  }

  async function saveReschedule(ev: CalendarEvent) {
    if (ev.source !== "calendar_item" || !rescheduleDate) return;
    setBusyId(ev.sourceId);
    setActionError(null);
    try {
      const res = await fetch(`/api/calendar/${ev.sourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ due_date: rescheduleDate, end_date: null }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(j.error || "Unable to reschedule task.");
        return;
      }
      setRescheduleId(null);
      setSelectedDate(rescheduleDate);
      await fetchMonth(data.monthKey);
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete(ev: CalendarEvent) {
    if (ev.source !== "calendar_item") return;
    setBusyId(ev.sourceId);
    setActionError(null);
    try {
      const res = await fetch(`/api/calendar/${ev.sourceId}`, { method: "DELETE" });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(j.error || "Unable to delete task.");
        return;
      }
      setConfirmDeleteId(null);
      await fetchMonth(data.monthKey);
    } finally {
      setBusyId(null);
    }
  }

  function openNewDialog(date = selectedDate) {
    setEditingEvent(null);
    setSelectedDate(date);
    setDialogOpen(true);
  }

  function openEditDialog(ev: CalendarEvent) {
    setEditingEvent(ev);
    setDialogOpen(true);
  }

  const goToToday = () => {
    const todayMonth = data.today.slice(0, 7);
    setSelectedDate(data.today);
    if (todayMonth !== data.monthKey) {
      void fetchMonth(todayMonth);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em] text-[#1C2430]">
          Calendar
        </h1>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Calendar view"
            className="inline-flex rounded-[12px] border border-[#DCE5EF] bg-[#FFFFFF] p-1 shadow-xs"
          >
            <button
              type="button"
              onClick={() => setView("month")}
              aria-pressed={view === "month"}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-medium transition-colors ${
                view === "month"
                  ? "bg-[#FFF3E8] text-[#FF7A1A]"
                  : "text-[#526174] hover:text-[#1C2430]"
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setView("agenda")}
              aria-pressed={view === "agenda"}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-medium transition-colors ${
                view === "agenda"
                  ? "bg-[#FFF3E8] text-[#FF7A1A]"
                  : "text-[#526174] hover:text-[#1C2430]"
              }`}
            >
              Agenda
            </button>
          </div>

          {data.canEdit && (
            <button
              type="button"
              onClick={() => openNewDialog(selectedDate)}
              className={`${btnPrimary} h-10 gap-1.5 px-4`}
            >
              <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M8 3.25v9.5M3.25 8h9.5" />
              </svg>
              <span>New event</span>
            </button>
          )}
        </div>
      </header>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-[16px] border border-[#DCE5EF] bg-[#FFFFFF] p-4 shadow-[0_2px_4px_rgba(28,36,48,0.03),0_6px_20px_rgba(28,36,48,0.04)] lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchMonth(shiftMonth(data.monthKey, -1))}
            disabled={loadingMonth}
            aria-label="Previous month"
            className={`${btnSecondary} h-9 w-9 px-0`}
          >
            ←
          </button>
          <span className="min-w-[148px] text-center text-sm font-semibold text-[#1C2430]">
            {formatMonthLabel(data.monthKey)}
          </span>
          <button
            type="button"
            onClick={() => void fetchMonth(shiftMonth(data.monthKey, 1))}
            disabled={loadingMonth}
            aria-label="Next month"
            className={`${btnSecondary} h-9 w-9 px-0`}
          >
            →
          </button>
          <button
            type="button"
            onClick={goToToday}
            disabled={loadingMonth}
            className={`${btnSecondary} ml-1 h-9 px-3 text-xs`}
          >
            Today
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <select
            aria-label="Filter by event category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as CalendarFilterCategory)}
            className={`${filterSelectCls} h-9 lg:w-auto`}
          >
            {FILTER_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className={`${filterSelectCls} h-9 lg:w-auto`}
          >
            <option value="">All brands</option>
            {data.brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by campaign"
            value={campaignFilter}
            onChange={(e) => setCampaignFilter(e.target.value)}
            className={`${filterSelectCls} h-9 lg:w-auto`}
          >
            <option value="">All campaigns</option>
            {data.campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by team member"
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className={`${filterSelectCls} h-9 lg:w-auto`}
          >
            <option value="">All team members</option>
            {data.members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Compact Color Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-[#526174]">
        {(Object.keys(EVENT_TYPE_META) as Array<keyof typeof EVENT_TYPE_META>).map((key) => {
          const meta = EVENT_TYPE_META[key];
          return (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full border border-black/5"
                style={{ backgroundColor: meta.text }}
                aria-hidden="true"
              />
              <span>{meta.label}</span>
            </span>
          );
        })}
      </div>

      {data.todoTableMissing && (
        <div
          role="status"
          className="rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-[#A16207]"
        >
          Campaign, deliverable, and payment events are live. Custom tasks are temporarily unavailable.
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-[12px] border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-[#DC2626]"
        >
          {actionError}
        </div>
      )}

      {/* Main Content */}
      {view === "month" ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          {/* 7-Column Monthly Grid */}
          <div className="overflow-hidden rounded-[16px] border border-[#DCE5EF] bg-[#FFFFFF] shadow-[0_2px_4px_rgba(28,36,48,0.03),0_6px_20px_rgba(28,36,48,0.04)]">
            <div className="grid grid-cols-7 border-b border-[#DCE5EF] bg-[#F8FAFC]">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="px-2 py-2.5 text-center text-xs font-semibold uppercase tracking-wide text-[#526174]"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-[#DCE5EF]">
              {data.days.map((day) => {
                const inMonth = day.slice(0, 7) === data.monthKey;
                const isToday = day === data.today;
                const isSelected = day === selectedDate;
                const dayEvents = eventsByDate.get(day) ?? [];
                const visibleEvents = dayEvents.slice(0, 3);
                const extraCount = dayEvents.length - visibleEvents.length;
                const dayNumber = Number(day.slice(8, 10));

                return (
                  <div
                    key={day}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedDate(day)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedDate(day);
                      }
                    }}
                    aria-label={`${formatDateHeading(day)}, ${dayEvents.length} events`}
                    aria-pressed={isSelected}
                    className={`min-h-[104px] cursor-pointer p-1.5 transition-colors duration-150 sm:min-h-[122px] sm:p-2 ${
                      isSelected
                        ? "bg-[#FFF3E8]/60 ring-2 ring-inset ring-[#FF7A1A]"
                        : inMonth
                          ? "bg-[#FFFFFF] hover:bg-[#F8FAFC]"
                          : "bg-[#F8FAFC]/70 hover:bg-[#F1F5F9]/70"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums ${
                          isToday
                            ? "bg-[#FF7A1A] text-white"
                            : inMonth
                              ? "text-[#1C2430]"
                              : "text-[#94A3B8]"
                        }`}
                      >
                        {dayNumber}
                      </span>
                      {dayEvents.length > 0 && (
                        <span className="text-[10px] font-medium tabular-nums text-[#526174] sm:hidden">
                          {dayEvents.length}
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 hidden space-y-1 sm:block">
                      {visibleEvents.map((ev) => {
                        const meta = EVENT_TYPE_META[ev.type];
                        const isSpanStart = ev.startDate === day;
                        const isSpanEnd = ev.endDate === day;
                        const roundedCls = ev.isSpan
                          ? `${isSpanStart ? "rounded-l-[6px]" : "rounded-l-none"} ${isSpanEnd ? "rounded-r-[6px]" : "rounded-r-none"}`
                          : "rounded-[6px]";

                        return (
                          <div
                            key={`${day}-${ev.id}`}
                            title={`${meta.label}: ${ev.title}`}
                            style={{ backgroundColor: meta.bg, color: meta.text }}
                            className={`truncate px-1.5 py-0.5 text-[11px] font-medium leading-tight ${roundedCls} ${
                              ev.completed ? "line-through opacity-75" : ""
                            }`}
                          >
                            {ev.isSpan && !isSpanStart ? "\u00A0" : ev.title}
                          </div>
                        );
                      })}

                      {extraCount > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDate(day);
                          }}
                          className="block w-full truncate px-1 text-left text-[11px] font-semibold text-[#FF7A1A] hover:underline"
                        >
                          +{extraCount} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Selected Date Details Panel */}
          <aside className="flex flex-col rounded-[16px] border border-[#DCE5EF] bg-[#FFFFFF] p-5 shadow-[0_2px_4px_rgba(28,36,48,0.03),0_6px_20px_rgba(28,36,48,0.04)]">
            <div className="flex items-start justify-between gap-3 border-b border-[#DCE5EF] pb-3.5">
              <div>
                <p className="text-xs font-medium text-[#526174]">Selected date</p>
                <h2 className="mt-0.5 text-base font-semibold text-[#1C2430]">
                  {formatDateHeading(selectedDate)}
                </h2>
              </div>
              {data.canEdit && (
                <button
                  type="button"
                  onClick={() => openNewDialog(selectedDate)}
                  className="rounded-[10px] border border-[#DCE5EF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#1C2430] transition hover:border-[#FF7A1A] hover:text-[#FF7A1A]"
                >
                  + Add event
                </button>
              )}
            </div>

            {selectedDayEvents.length === 0 ? (
              <div className="flex flex-1 items-center justify-center py-12 text-center">
                <p className="text-sm text-[#526174]">No scheduled events.</p>
              </div>
            ) : (
              <ul className="mt-3.5 space-y-3">
                {selectedDayEvents.map((ev) => {
                  const meta = EVENT_TYPE_META[ev.type];
                  const isTodoItem = ev.source === "calendar_item";
                  const isBusy = busyId === ev.sourceId;

                  return (
                    <li
                      key={ev.id}
                      className="rounded-[12px] border border-[#DCE5EF] bg-[#F8FAFC] p-3.5 transition-colors hover:border-[#C5D2E0]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          style={{ backgroundColor: meta.bg, color: meta.text }}
                          className="inline-flex items-center rounded-[6px] px-2 py-0.5 text-[11px] font-semibold"
                        >
                          {meta.label}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            ev.overdue ? "font-semibold text-[#DC2626]" : "text-[#526174]"
                          }`}
                        >
                          {ev.statusLabel}
                        </span>
                      </div>

                      <p
                        className={`mt-2 text-sm font-semibold text-[#1C2430] ${
                          ev.completed ? "line-through opacity-70" : ""
                        }`}
                      >
                        {ev.title}
                      </p>

                      <dl className="mt-2 space-y-1 text-xs text-[#526174]">
                        {ev.campaignName && (
                          <div className="flex justify-between gap-2">
                            <dt>Campaign</dt>
                            <dd className="truncate font-medium text-[#1C2430]">{ev.campaignName}</dd>
                          </div>
                        )}
                        {ev.brandName && (
                          <div className="flex justify-between gap-2">
                            <dt>Brand</dt>
                            <dd className="truncate font-medium text-[#1C2430]">{ev.brandName}</dd>
                          </div>
                        )}
                        {ev.assignedToName && (
                          <div className="flex justify-between gap-2">
                            <dt>Assigned to</dt>
                            <dd className="truncate font-medium text-[#1C2430]">{ev.assignedToName}</dd>
                          </div>
                        )}
                        {ev.dueTime && (
                          <div className="flex justify-between gap-2">
                            <dt>Time</dt>
                            <dd className="font-medium tabular-nums text-[#1C2430]">{ev.dueTime}</dd>
                          </div>
                        )}
                        {ev.priority && (
                          <div className="flex justify-between gap-2">
                            <dt>Priority</dt>
                            <dd className="font-medium capitalize text-[#1C2430]">{ev.priority}</dd>
                          </div>
                        )}
                        {ev.amount !== null && (
                          <div className="flex justify-between gap-2">
                            <dt>{ev.completed ? "Paid amount" : "Unpaid obligation"}</dt>
                            <dd className="font-bold tabular-nums text-[#1C2430]">{inr(ev.amount)}</dd>
                          </div>
                        )}
                      </dl>

                      {ev.notes && (
                        <p className="mt-2 border-t border-[#DCE5EF] pt-2 text-xs text-[#526174]">
                          {ev.notes}
                        </p>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#DCE5EF] pt-2.5 text-xs">
                        {ev.href && (
                          <Link
                            href={ev.href}
                            className="font-medium text-[#FF7A1A] hover:underline"
                          >
                            {ev.source === "campaign" ? "Open campaign →" : "Manage deal →"}
                          </Link>
                        )}

                        {isTodoItem && data.canEdit && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void toggleTodoComplete(ev)}
                              className="font-medium text-[#15803D] hover:underline disabled:opacity-50"
                            >
                              {ev.completed ? "Reopen" : "Mark completed"}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditDialog(ev)}
                              className="font-medium text-[#1C2430] hover:text-[#FF7A1A] hover:underline disabled:opacity-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRescheduleId(rescheduleId === ev.sourceId ? null : ev.sourceId);
                                setRescheduleDate(ev.startDate);
                              }}
                              className="font-medium text-[#526174] hover:text-[#1C2430] hover:underline disabled:opacity-50"
                            >
                              Reschedule
                            </button>
                            {confirmDeleteId === ev.sourceId ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void confirmDelete(ev)}
                                  className="font-semibold text-[#DC2626] hover:underline"
                                >
                                  Confirm delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-[#526174] hover:underline"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(ev.sourceId)}
                                className="font-medium text-[#DC2626] hover:underline disabled:opacity-50"
                              >
                                Delete
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      {isTodoItem && rescheduleId === ev.sourceId && (
                        <div className="mt-2.5 flex items-center gap-2">
                          <input
                            type="date"
                            value={rescheduleDate}
                            onChange={(e) => setRescheduleDate(e.target.value)}
                            className="h-8 flex-1 rounded-[8px] border border-[#DCE5EF] bg-white px-2 text-xs text-[#1C2430]"
                          />
                          <button
                            type="button"
                            disabled={isBusy || !rescheduleDate}
                            onClick={() => void saveReschedule(ev)}
                            className="rounded-[8px] bg-[#FF7A1A] px-2.5 py-1 text-xs font-medium text-white"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      ) : (
        /* Agenda View */
        <div className="space-y-4">
          {agendaGroups.map((group) => (
            <section
              key={group.key}
              className="rounded-[16px] border border-[#DCE5EF] bg-[#FFFFFF] p-5 shadow-[0_2px_4px_rgba(28,36,48,0.03),0_6px_20px_rgba(28,36,48,0.04)]"
            >
              <div className="flex items-baseline justify-between gap-2 border-b border-[#DCE5EF] pb-3">
                <h2 className="text-base font-semibold text-[#1C2430]">{group.label}</h2>
                <span className="text-xs text-[#526174]">{group.dateHint}</span>
              </div>

              {group.items.length === 0 ? (
                <p className="mt-3 text-sm text-[#526174]">No scheduled events.</p>
              ) : (
                <ul className="mt-2 divide-y divide-[#DCE5EF]">
                  {group.items.map((ev) => {
                    const meta = EVENT_TYPE_META[ev.type];
                    return (
                      <li
                        key={`${group.key}-${ev.id}`}
                        className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              style={{ backgroundColor: meta.bg, color: meta.text }}
                              className="inline-flex items-center rounded-[6px] px-2 py-0.5 text-[11px] font-semibold"
                            >
                              {meta.label}
                            </span>
                            <span className="text-xs font-medium tabular-nums text-[#526174]">
                              {ev.startDate}
                              {ev.endDate !== ev.startDate ? ` → ${ev.endDate}` : ""}
                              {ev.dueTime ? ` · ${ev.dueTime}` : ""}
                            </span>
                          </div>
                          <p
                            className={`truncate text-sm font-semibold text-[#1C2430] ${
                              ev.completed ? "line-through opacity-70" : ""
                            }`}
                          >
                            {ev.title}
                          </p>
                          <p className="text-xs text-[#526174]">
                            {[ev.campaignName, ev.brandName, ev.assignedToName]
                              .filter(Boolean)
                              .join(" · ") || "General"}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-3 text-xs">
                          <span className="font-medium text-[#526174]">{ev.statusLabel}</span>
                          {ev.amount !== null && (
                            <span className="font-bold tabular-nums text-[#1C2430]">
                              {inr(ev.amount)}
                            </span>
                          )}
                          {ev.href && (
                            <Link
                              href={ev.href}
                              className="font-medium text-[#FF7A1A] hover:underline"
                            >
                              Open →
                            </Link>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {dialogOpen && (
        <CalendarEventDialog
          key={`${editingEvent?.id ?? "new"}-${selectedDate}`}
          open={dialogOpen}
          defaultDate={selectedDate}
          editingEvent={editingEvent}
          campaigns={data.campaigns}
          members={data.members}
          dealsForPayment={data.dealsForPayment}
          onClose={() => {
            setDialogOpen(false);
            setEditingEvent(null);
          }}
          onSaved={() => fetchMonth(data.monthKey)}
        />
      )}
    </div>
  );
}
