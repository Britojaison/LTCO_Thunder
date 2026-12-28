"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  classifyReminder,
  computeSnoozeSchedule,
  countDueAndOverdueReminders,
  type ReminderItem,
  type RemindersPayload,
  type SnoozePreset,
} from "@/lib/reminders-types";
import { ReminderDialog } from "./reminder-dialog";

export type NewReminderPrefill = {
  influencerId?: string | null;
  campaignId?: string | null;
  defaultTitle?: string;
  defaultNote?: string;
  defaultPreset?: "later_today" | "tomorrow" | "in_2_days" | "in_3_days" | "next_week" | "note";
};

type RemindersContextValue = {
  payload: RemindersPayload | null;
  loading: boolean;
  badgeCount: number;
  refresh: () => Promise<void>;
  openNewReminder: (prefill?: NewReminderPrefill) => void;
  openEditReminder: (item: ReminderItem) => void;
  toggleComplete: (item: ReminderItem) => Promise<void>;
  snoozeReminder: (
    item: ReminderItem,
    preset: SnoozePreset,
    custom?: { dueDate: string; dueTime: string },
  ) => Promise<void>;
  deleteReminderItem: (id: string) => Promise<void>;
};

const RemindersContext = createContext<RemindersContextValue | null>(null);

export function useReminders() {
  const ctx = useContext(RemindersContext);
  if (!ctx) throw new Error("useReminders must be used inside RemindersProvider");
  return ctx;
}

export function RemindersProvider({ children }: { children: ReactNode }) {
  const [payload, setPayload] = useState<RemindersPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ReminderItem | null>(null);
  const [prefill, setPrefill] = useState<NewReminderPrefill | undefined>(undefined);
  const [dueToast, setDueToast] = useState<ReminderItem | null>(null);
  const toastedOccurrencesRef = useRef<Set<string>>(new Set());

  const checkDueToast = useCallback((items: ReminderItem[], nowMs: number) => {
    const now = new Date(nowMs);
    for (const item of items) {
      if (item.status === "completed") continue;
      const { bucket, isDueNow } = classifyReminder(item, now);
      if (!isDueNow && bucket !== "overdue") continue;
      const key = `${item.id}:${item.scheduledAt ?? item.dueDate ?? ""}`;
      if (!toastedOccurrencesRef.current.has(key)) {
        toastedOccurrencesRef.current.add(key);
        const sched = item.scheduledAt ? new Date(item.scheduledAt).getTime() : 0;
        if (sched > 0 && Math.abs(nowMs - sched) <= 10 * 60_000) {
          setDueToast(item);
        }
        break;
      }
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/reminders", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as RemindersPayload;
      const nowMs = Date.now();
      setPayload(data);
      setNowTick(nowMs);
      checkDueToast(data.items, nowMs);
    } catch {
      // Ignore transient network errors during background refresh
    } finally {
      setLoading(false);
    }
  }, [checkDueToast]);

  useEffect(() => {
    const bootTimer = window.setTimeout(() => {
      void refresh();
    }, 0);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    const intervalId = window.setInterval(() => {
      setNowTick(Date.now());
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, 60_000);

    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(bootTimer);
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  const badgeCount = payload
    ? countDueAndOverdueReminders(payload.items, new Date(nowTick))
    : 0;

  const openNewReminder = useCallback((nextPrefill?: NewReminderPrefill) => {
    setEditingItem(null);
    setPrefill(nextPrefill);
    setDialogOpen(true);
  }, []);

  const openEditReminder = useCallback((item: ReminderItem) => {
    setPrefill(undefined);
    setEditingItem(item);
    setDialogOpen(true);
  }, []);

  const toggleComplete = useCallback(
    async (item: ReminderItem) => {
      const nextStatus = item.status === "completed" ? "pending" : "completed";
      const res = await fetch(`/api/reminders/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) await refresh();
    },
    [refresh],
  );

  const snoozeReminder = useCallback(
    async (
      item: ReminderItem,
      preset: SnoozePreset,
      custom?: { dueDate: string; dueTime: string },
    ) => {
      const next =
        preset === "custom" && custom
          ? {
              dueDate: custom.dueDate,
              dueTime: custom.dueTime,
              scheduledAt: new Date(`${custom.dueDate}T${custom.dueTime}:00`).toISOString(),
            }
          : computeSnoozeSchedule(preset === "custom" ? "tomorrow" : preset);

      const res = await fetch(`/api/reminders/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          due_date: next.dueDate,
          due_time: next.dueTime,
          scheduled_at: next.scheduledAt,
          status: "pending",
        }),
      });
      if (res.ok) await refresh();
    },
    [refresh],
  );

  const deleteReminderItem = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/reminders/${id}`, { method: "DELETE" });
      if (res.ok) await refresh();
    },
    [refresh],
  );

  return (
    <RemindersContext.Provider
      value={{
        payload,
        loading,
        badgeCount,
        refresh,
        openNewReminder,
        openEditReminder,
        toggleComplete,
        snoozeReminder,
        deleteReminderItem,
      }}
    >
      {children}

      {dueToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[1100] flex max-w-sm items-start gap-3 rounded-[16px] border border-white/70 bg-[#FFFCF6]/95 p-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)] backdrop-blur-xl"
        >
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FFF3E8] text-[#FF7A1A]">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#FF7A1A]">Reminder due</p>
            <p className="truncate text-sm font-semibold text-[#1C1917]">{dueToast.title}</p>
            {dueToast.influencerName && (
              <p className="truncate text-xs text-[#526174]">{dueToast.influencerName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDueToast(null)}
            aria-label="Dismiss reminder notification"
            className="rounded-lg p-1 text-[#526174] hover:bg-black/5 hover:text-[#1C1917]"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      )}

      {dialogOpen && (
        <ReminderDialog
          key={`${editingItem?.id ?? "new"}-${prefill?.influencerId ?? ""}-${prefill?.campaignId ?? ""}`}
          open={dialogOpen}
          editingItem={editingItem}
          prefill={prefill}
          influencers={payload?.influencers ?? []}
          campaigns={payload?.campaigns ?? []}
          members={payload?.members ?? []}
          currentUserId={payload?.currentUserId ?? ""}
          onClose={() => {
            setDialogOpen(false);
            setEditingItem(null);
            setPrefill(undefined);
          }}
          onSaved={refresh}
        />
      )}
    </RemindersContext.Provider>
  );
}
