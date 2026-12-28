"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  classifyReminder,
  resolveScheduledDate,
  type ReminderBucket,
  type ReminderItem,
  type SnoozePreset,
} from "@/lib/reminders-types";
import { useReminders } from "./reminders-provider";

const TABS: Array<{ key: ReminderBucket; label: string; empty: string }> = [
  { key: "today", label: "Today", empty: "Nothing scheduled for today." },
  { key: "upcoming", label: "Upcoming", empty: "No upcoming reminders." },
  { key: "overdue", label: "Overdue", empty: "You're all caught up." },
  { key: "completed", label: "Completed", empty: "No completed reminders yet." },
  { key: "notes", label: "Notes", empty: "No notes yet." },
];

const SNOOZE_OPTIONS: Array<{ value: Exclude<SnoozePreset, "custom">; label: string }> = [
  { value: "30m", label: "30 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "in_2_days", label: "In 2 days" },
  { value: "next_week", label: "Next week" },
];

function formatScheduledLabel(item: ReminderItem): string {
  const dt = resolveScheduledDate(item);
  if (!dt) return "Saved note";
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function RemindersBell() {
  const pathname = usePathname();
  const isDashboard = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");
  const prefersReducedMotion = useReducedMotion();
  const {
    payload,
    badgeCount,
    openNewReminder,
    openEditReminder,
    toggleComplete,
    snoozeReminder,
    deleteReminderItem,
  } = useReminders();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ReminderBucket>("today");
  const [menuState, setMenuState] = useState<{
    item: ReminderItem;
    top: number;
    left: number;
  } | null>(null);
  const [snoozeOpenId, setSnoozeOpenId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-reminders-menu-portal="true"]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) {
        setOpen(false);
        setMenuState(null);
        setSnoozeOpenId(null);
        setConfirmDeleteId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (menuState) {
          setMenuState(null);
          return;
        }
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, menuState]);

  const grouped = useMemo(() => {
    const map: Record<ReminderBucket, Array<{ item: ReminderItem; isDueNow: boolean }>> = {
      today: [],
      upcoming: [],
      overdue: [],
      completed: [],
      notes: [],
    };
    const now = new Date();
    for (const item of payload?.items ?? []) {
      const { bucket, isDueNow } = classifyReminder(item, now);
      map[bucket].push({ item, isDueNow });
    }
    return map;
  }, [payload]);

  const activeItems = grouped[tab];
  const pendingTotal =
    grouped.today.length + grouped.upcoming.length + grouped.overdue.length;
  const currentTabMeta = TABS.find((t) => t.key === tab)!;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={
          badgeCount > 0
            ? `Notes and reminders (${badgeCount} due or overdue)`
            : "Notes and reminders"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Notes & Reminders"
        onClick={() => setOpen((prev) => !prev)}
        style={{
          color: "#1C1917",
          border: "1px solid rgba(255, 255, 255, 0.65)",
          boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.85)",
        }}
        className={`relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A] ${
          isDashboard
            ? open
              ? "bg-white/35 backdrop-blur-[20px]"
              : "bg-white/20 backdrop-blur-[20px] hover:bg-white/30"
            : open
              ? "bg-[#FFE8D5]"
              : "bg-white/65 backdrop-blur-[20px] hover:bg-white/90"
        }`}
      >
        <svg
          className="h-[18px] w-[18px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {badgeCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF7A1A] px-1 text-[10px] font-bold leading-none tabular-nums text-white shadow-xs">
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Notes and reminders"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.17, ease: "easeOut" }}
            style={{
              background: "rgba(255, 252, 246, 0.88)",
              backdropFilter: "blur(28px) saturate(160%)",
              WebkitBackdropFilter: "blur(28px) saturate(160%)",
              border: "1px solid rgba(255, 255, 255, 0.65)",
              boxShadow:
                "inset 0 1px 1px rgba(255, 255, 255, 0.8), 0 8px 24px rgba(0, 0, 0, 0.08), 0 16px 40px rgba(0, 0, 0, 0.05)",
            }}
            className="absolute right-0 top-full z-50 mt-2 flex min-h-[360px] max-h-[min(520px,calc(100vh-110px))] w-[min(540px,calc(100vw-32px))] flex-col rounded-[18px] p-5 text-[#1C1917]"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#1C1917]">Reminders</h2>
                <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#526174]">
                  {pendingTotal}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {payload?.canEdit !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      openNewReminder({
                        defaultPreset: tab === "notes" ? "note" : "in_2_days",
                      });
                    }}
                    className="rounded-[10px] bg-[#FF7A1A] px-2.5 py-1 text-xs font-semibold text-white shadow-xs transition hover:bg-[#F06B0C]"
                  >
                    + New reminder
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close reminders"
                  className="rounded-lg p-1 text-[#526174] hover:bg-black/5 hover:text-[#1C1917]"
                >
                  <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-black/8 pb-3">
              {TABS.map((t) => {
                const active = tab === t.key;
                const count = grouped[t.key].length;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setTab(t.key);
                      setMenuState(null);
                    }}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[#FFE8D5] font-semibold text-[#B9540C]"
                        : "text-[#526174] hover:bg-white/60 hover:text-[#1C1917]"
                    }`}
                  >
                    {t.label}
                    {count > 0 ? ` (${count})` : ""}
                  </button>
                );
              })}
            </div>

            {/* List */}
            <div
              onScroll={() => {
                if (menuState) setMenuState(null);
              }}
              className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1"
            >
              {payload?.tableMissing && (
                <p className="mb-2 rounded-[10px] border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-[#A16207]">
                  Reminders are temporarily unavailable. Please try again.
                </p>
              )}

              {activeItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
                  <p className="text-xs text-[#526174]">{currentTabMeta.empty}</p>
                  {payload?.canEdit !== false && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        openNewReminder({
                          defaultPreset: tab === "notes" ? "note" : "in_2_days",
                        });
                      }}
                      className="rounded-[10px] border border-white/70 bg-white/70 px-3 py-1.5 text-xs font-medium text-[#1C1917] hover:border-[#FF7A1A] hover:text-[#FF7A1A]"
                    >
                      {tab === "notes" ? "New Note" : "New Reminder"}
                    </button>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-black/6">
                  {activeItems.map(({ item, isDueNow }) => {
                    const isCompleted = item.status === "completed";
                    const isOverdue = tab === "overdue";
                    const assignedByOther =
                      item.createdBy &&
                      item.createdBy !== payload?.currentUserId &&
                      item.createdByName;

                    return (
                      <li key={item.id} className="py-3.5 first:pt-1.5 last:pb-1.5">
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={isCompleted}
                            onChange={() => void toggleComplete(item)}
                            aria-label={`Mark "${item.title}" as ${isCompleted ? "incomplete" : "completed"}`}
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded accent-[#FF7A1A]"
                          />

                          <div className="min-w-0 flex-1">
                            <p
                              className={`break-words text-sm font-semibold leading-snug ${
                                isCompleted ? "text-[#526174] line-through" : "text-[#1C1917]"
                              }`}
                            >
                              {item.title}
                            </p>

                            {item.description && (
                              <p className="mt-1 break-words text-xs leading-relaxed text-[#526174]">
                                {item.description}
                              </p>
                            )}

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                              <span
                                className={
                                  isOverdue
                                    ? "font-semibold text-[#B91C1C]"
                                    : isDueNow
                                      ? "font-semibold text-[#FF7A1A]"
                                      : isCompleted
                                        ? "text-[#15803D]"
                                        : "text-[#526174]"
                                }
                              >
                                {isOverdue
                                  ? `Overdue · ${formatScheduledLabel(item)}`
                                  : isDueNow && tab === "today"
                                    ? `Due · ${formatScheduledLabel(item)}`
                                    : formatScheduledLabel(item)}
                              </span>

                              {item.influencerName && (
                                <Link
                                  href={`/influencers/${item.influencerId}`}
                                  onClick={() => setOpen(false)}
                                  className="truncate font-medium text-[#FF7A1A] hover:underline"
                                >
                                  {item.influencerName}
                                </Link>
                              )}

                              {item.campaignName && (
                                <Link
                                  href={`/campaigns/${item.campaignId}`}
                                  onClick={() => setOpen(false)}
                                  className="truncate font-medium text-[#526174] hover:text-[#1C1917] hover:underline"
                                >
                                  {item.campaignName}
                                </Link>
                              )}

                              {assignedByOther && (
                                <span className="text-[#526174]">
                                  Assigned by {item.createdByName}
                                </span>
                              )}
                            </div>

                            {snoozeOpenId === item.id && (
                              <div className="mt-2 flex flex-wrap gap-1 rounded-[10px] border border-white/70 bg-white/75 p-1.5">
                                {SNOOZE_OPTIONS.map((opt) => (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                      setSnoozeOpenId(null);
                                      void snoozeReminder(item, opt.value);
                                    }}
                                    className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-[#1C1917] shadow-2xs hover:bg-[#FFF3E8] hover:text-[#B9540C]"
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            )}

                            {confirmDeleteId === item.id && (
                              <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    void deleteReminderItem(item.id);
                                  }}
                                  className="font-semibold text-[#B91C1C] hover:underline"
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
                              </div>
                            )}
                          </div>

                          <div className="relative shrink-0">
                            <button
                              type="button"
                              aria-label="More reminder actions"
                              onClick={(e) => {
                                if (menuState?.item.id === item.id) {
                                  setMenuState(null);
                                  return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                const menuW = 168;
                                const left = Math.min(
                                  Math.max(16, rect.right - menuW),
                                  window.innerWidth - menuW - 16,
                                );
                                const openUp = rect.bottom + 190 > window.innerHeight;
                                const top = openUp ? Math.max(16, rect.top - 180) : rect.bottom + 6;
                                setMenuState({ item, top, left });
                              }}
                              className="rounded-md p-1 text-[#526174] hover:bg-black/5 hover:text-[#1C1917]"
                            >
                              <svg className="h-4 w-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                <circle cx="8" cy="3" r="1.25" />
                                <circle cx="8" cy="8" r="1.25" />
                                <circle cx="8" cy="13" r="1.25" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {menuState &&
              typeof document !== "undefined" &&
              createPortal(
                <div
                  data-reminders-menu-portal="true"
                  style={{ top: menuState.top, left: menuState.left }}
                  className="fixed z-[1300] w-[168px] rounded-[12px] border border-[#DCE5EF] bg-[#FFFFFF] p-1 text-xs shadow-xl"
                >
                  <button
                    type="button"
                    onClick={() => {
                      const target = menuState.item;
                      setMenuState(null);
                      setOpen(false);
                      openEditReminder(target);
                    }}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[#1C1917] hover:bg-[#EDF3F9]"
                  >
                    Edit
                  </button>
                  {menuState.item.status !== "completed" && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = menuState.item.id;
                        setMenuState(null);
                        setSnoozeOpenId(snoozeOpenId === targetId ? null : targetId);
                      }}
                      className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[#1C1917] hover:bg-[#EDF3F9]"
                    >
                      Snooze
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const target = menuState.item;
                      setMenuState(null);
                      void toggleComplete(target);
                    }}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[#15803D] hover:bg-[#EDF3F9]"
                  >
                    {menuState.item.status === "completed" ? "Reopen" : "Mark completed"}
                  </button>
                  {menuState.item.influencerId && (
                    <Link
                      href={`/influencers/${menuState.item.influencerId}`}
                      onClick={() => {
                        setMenuState(null);
                        setOpen(false);
                      }}
                      className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[#1C1917] hover:bg-[#EDF3F9]"
                    >
                      Open influencer
                    </Link>
                  )}
                  {menuState.item.campaignId && (
                    <Link
                      href={`/campaigns/${menuState.item.campaignId}`}
                      onClick={() => {
                        setMenuState(null);
                        setOpen(false);
                      }}
                      className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[#1C1917] hover:bg-[#EDF3F9]"
                    >
                      Open campaign
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = menuState.item.id;
                      setMenuState(null);
                      setConfirmDeleteId(targetId);
                    }}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[#B91C1C] hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>,
                document.body,
              )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
