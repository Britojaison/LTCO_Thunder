"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { ThunderLoader } from "@/components/ui/thunder-loader";
import type { Filters } from "@/lib/services/filters";
import { runBatchedIgRefresh, type BulkIgFailure, type BulkIgProgress } from "@/lib/bulk-ig-refresh";
import {
  bulkDeleteInfluencersAction,
  checkInfluencerLinksAction,
  listInfluencersForIgRefreshAction,
  refreshInfluencerIgAction,
} from "./actions";

type BulkRefreshSummary = {
  succeeded: number;
  failed: BulkIgFailure[];
  emptyMessage?: string;
  fatalError?: string;
};

type DirectoryContextValue = {
  selected: Set<string>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  toggleSelected: (id: string) => void;
  selectionMode: boolean;
  setSelectionMode: React.Dispatch<React.SetStateAction<boolean>>;
  deletedIds: Set<string>;
  deleteBanner: { ok?: string; error?: string };
  dismissDeleteBanner: () => void;
  deleting: boolean;
  openDeleteModal: (ids?: string[]) => Promise<void>;
  running: boolean;
  progress: BulkIgProgress | null;
  summary: BulkRefreshSummary | null;
  dismissSummary: () => void;
  startBulkRefresh: (filters: Filters) => Promise<void>;
};

const DirectoryContext = createContext<DirectoryContextValue | null>(null);

export function InfluencersDirectoryProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [deleteBanner, setDeleteBanner] = useState<{ ok?: string; error?: string }>({});
  const [deleteToastKey, setDeleteToastKey] = useState(0);
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const [checkingLinks, setCheckingLinks] = useState(false);
  const [linkWarning, setLinkWarning] = useState<{ linkedDeals: number; linkedReels: number } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<BulkIgProgress | null>(null);
  const [summary, setSummary] = useState<BulkRefreshSummary | null>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    if (!confirmIds) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deleting) setConfirmIds(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [confirmIds, deleting]);

  const dismissDeleteBanner = useCallback(() => setDeleteBanner({}), []);

  useEffect(() => {
    if (!deleteBanner.ok && !deleteBanner.error) return;
    const timer = setTimeout(() => {
      setDeleteBanner({});
    }, 5000);
    return () => clearTimeout(timer);
  }, [deleteBanner, deleteToastKey]);

  const openDeleteModal = useCallback(async (ids?: string[]) => {
    const targetIds = ids && ids.length > 0 ? ids : Array.from(selected);
    if (targetIds.length === 0) return;
    setConfirmIds(targetIds);
    setCheckingLinks(true);
    setLinkWarning(null);
    try {
      const res = await checkInfluencerLinksAction(targetIds);
      if (res.error) {
        console.error("[influencers] Failed to check linked deals/reels:", res.error);
      } else {
        setLinkWarning({ linkedDeals: res.linkedDeals, linkedReels: res.linkedReels });
      }
    } catch (err) {
      console.error("[influencers] Error checking linked deals/reels:", err);
    } finally {
      setCheckingLinks(false);
    }
  }, [selected]);

  const confirmBulkDelete = useCallback(async () => {
    if (!confirmIds || confirmIds.length === 0 || deleting) return;
    setDeleting(true);
    setDeleteBanner({});
    try {
      const res = await bulkDeleteInfluencersAction(confirmIds);
      if (res.error) {
        console.error("[influencers] Bulk delete failed:", res.error);
        setConfirmIds(null);
        setDeleteToastKey((k) => k + 1);
        setDeleteBanner({ error: res.error });
        return;
      }

      const count = res.deletedCount ?? confirmIds.length;
      setDeletedIds((prev) => {
        const next = new Set(prev);
        for (const id of confirmIds) next.add(id);
        return next;
      });
      setSelected(new Set());
      setSelectionMode(false);
      setConfirmIds(null);
      setDeleteToastKey((k) => k + 1);
      setDeleteBanner({ ok: `Deleted ${count} influencer${count === 1 ? "" : "s"}.` });
      router.refresh();
    } catch (err) {
      console.error("[influencers] Unexpected error deleting influencers:", err);
      setConfirmIds(null);
      setDeleteToastKey((k) => k + 1);
      setDeleteBanner({
        error: err instanceof Error ? err.message : "Failed to delete selected influencers.",
      });
    } finally {
      setDeleting(false);
    }
  }, [confirmIds, deleting, router]);

  const toggleSelected = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const dismissSummary = useCallback(() => setSummary(null), []);

  const startBulkRefresh = useCallback(async (filters: Filters) => {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setSummary(null);
    setProgress(null);

    try {
      const selectedIds = selected.size > 0 ? Array.from(selected) : undefined;
      const listResult = await listInfluencersForIgRefreshAction(filters, selectedIds);

      if (listResult.error) {
        setSummary({ succeeded: 0, failed: [], fatalError: listResult.error });
        return;
      }

      const targets = listResult.targets ?? [];
      if (targets.length === 0) {
        setSummary({
          succeeded: 0,
          failed: [],
          emptyMessage: selectedIds
            ? "None of the selected influencers have an Instagram handle."
            : "No influencers with an Instagram handle match the current view.",
        });
        return;
      }

      setProgress({ completed: 0, total: targets.length, succeeded: 0, failed: [] });

      const result = await runBatchedIgRefresh(
        targets,
        (id) => refreshInfluencerIgAction(id, { revalidate: false }),
        {
          batchSize: 2,
          delayMs: 350,
          onProgress: (next) => setProgress(next),
        },
      );

      setSummary({
        succeeded: result.succeeded,
        failed: result.failed,
      });
      router.refresh();
    } catch (err) {
      setSummary({
        succeeded: 0,
        failed: [],
        fatalError: err instanceof Error ? err.message : "Something went wrong while updating from Instagram.",
      });
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [router, selected]);

  const value = useMemo<DirectoryContextValue>(
    () => ({
      selected,
      setSelected,
      toggleSelected,
      selectionMode,
      setSelectionMode,
      deletedIds,
      deleteBanner,
      dismissDeleteBanner,
      deleting,
      openDeleteModal,
      running,
      progress,
      summary,
      dismissSummary,
      startBulkRefresh,
    }),
    [
      selected,
      toggleSelected,
      selectionMode,
      deletedIds,
      deleteBanner,
      dismissDeleteBanner,
      deleting,
      openDeleteModal,
      running,
      progress,
      summary,
      dismissSummary,
      startBulkRefresh,
    ],
  );

  return (
    <DirectoryContext.Provider value={value}>
      {children}
      {confirmIds &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-[#FFFFFF] p-4 backdrop-blur-sm"
            onClick={() => {
              if (!deleting) setConfirmIds(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="bulk-delete-influencers-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 shadow-2xl"
            >
              <h2 id="bulk-delete-influencers-title" className="text-lg font-semibold text-[#18181B]">
                Delete {confirmIds.length} selected influencer{confirmIds.length === 1 ? "" : "s"}?
              </h2>
              <p className="mt-2 text-sm text-[#71717A]">
                Selected profiles will be removed from your directory. You can restore them within 30 days if needed.
              </p>

              {checkingLinks ? (
                <p className="mt-3 text-xs text-[#71717A]">Checking linked campaigns and reels…</p>
              ) : linkWarning && (linkWarning.linkedDeals > 0 || linkWarning.linkedReels > 0) ? (
                <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-[#B45309]">
                  <strong className="font-semibold text-[#B45309]">Linked activity detected:</strong>{" "}
                  These influencers are linked to{" "}
                  {linkWarning.linkedDeals > 0 && (
                    <span>
                      {linkWarning.linkedDeals} active campaign deal{linkWarning.linkedDeals === 1 ? "" : "s"}
                    </span>
                  )}
                  {linkWarning.linkedDeals > 0 && linkWarning.linkedReels > 0 && " and "}
                  {linkWarning.linkedReels > 0 && (
                    <span>
                      {linkWarning.linkedReels} reel{linkWarning.linkedReels === 1 ? "" : "s"}
                    </span>
                  )}
                  .
                </div>
              ) : null}

              <div className="mt-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmIds(null)}
                  className="rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-4 py-2 text-sm font-medium text-[#18181B] transition-colors hover:bg-[#F4F4F5] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void confirmBulkDelete()}
                  className="rounded-lg border border-rose-500/40 bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-500 disabled:opacity-50"
                >
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {(deleteBanner.ok || deleteBanner.error) && (
              <motion.div
                key={deleteToastKey}
                role={deleteBanner.error ? "alert" : "status"}
                aria-live="polite"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                transition={{ duration: 0.2 }}
                className={`fixed bottom-5 left-5 z-50 flex w-auto max-w-sm items-center gap-3 rounded-xl border bg-[#F8F9FB] px-4 py-2.5 text-sm shadow-lg backdrop-blur-md ${
                  deleteBanner.error
                    ? "border-rose-500/40 text-[#DC2626]"
                    : "border-emerald-500/40 text-[#15803D]"
                }`}
              >
                {deleteBanner.error ? (
                  <svg
                    className="h-4 w-4 shrink-0 text-[#DC2626]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" x2="12" y1="8" y2="12" />
                    <line x1="12" x2="12.01" y1="16" y2="16" />
                  </svg>
                ) : (
                  <svg
                    className="h-4 w-4 shrink-0 text-[#15803D]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                )}
                <span className="min-w-0 flex-1">{deleteBanner.error ?? deleteBanner.ok}</span>
                <button
                  type="button"
                  onClick={dismissDeleteBanner}
                  aria-label="Close notification"
                  className="shrink-0 px-1 text-base leading-none opacity-75 transition-opacity hover:opacity-100"
                >
                  ×
                </button>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </DirectoryContext.Provider>
  );
}

export function useInfluencersDirectory() {
  const ctx = useContext(DirectoryContext);
  if (!ctx) throw new Error("useInfluencersDirectory must be used inside InfluencersDirectoryProvider");
  return ctx;
}

export function BulkDeleteIconButton() {
  const { selected, deleting, openDeleteModal } = useInfluencersDirectory();
  const hasSelection = selected.size > 0;

  return (
    <button
      type="button"
      disabled={!hasSelection || deleting}
      onClick={() => void openDeleteModal()}
      title={hasSelection ? "Delete selected influencers" : "Select influencers to delete"}
      aria-label={
        hasSelection
          ? `Delete ${selected.size} selected influencer${selected.size === 1 ? "" : "s"}`
          : "Delete selected influencers"
      }
      className={`pointer-events-auto relative z-20 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
        hasSelection
          ? "cursor-pointer border-rose-500/40 bg-rose-500/15 text-[#DC2626] hover:bg-rose-500/25 disabled:opacity-50"
          : "cursor-not-allowed border-[#E4E4E7] bg-[#F8F9FB] text-[#71717A] opacity-50"
      }`}
    >
      <svg
        className="h-4 w-4 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 6h18" />
        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
        <line x1="10" x2="10" y1="11" y2="17" />
        <line x1="14" x2="14" y1="11" y2="17" />
      </svg>
      {hasSelection && (
        <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold leading-none tabular-nums text-white shadow">
          {selected.size}
        </span>
      )}
    </button>
  );
}

export function ClearSelectionButton() {
  const { selected, setSelected, setSelectionMode, deleting } = useInfluencersDirectory();
  if (selected.size === 0) return null;

  return (
    <button
      type="button"
      disabled={deleting}
      onClick={() => {
        setSelected(new Set());
        setSelectionMode(false);
      }}
      title="Clear selection"
      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white/90 px-3 text-xs font-medium text-[#18181B] shadow-xs transition-colors hover:bg-[#F8F9FB] disabled:opacity-50"
    >
      <span>Unselect</span>
      <span className="tabular-nums text-[#64748B]">({selected.size})</span>
    </button>
  );
}

export function SelectModeButton() {
  const { selectionMode, setSelectionMode, setSelected, selected } = useInfluencersDirectory();
  const active = selectionMode || selected.size > 0;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => {
        if (active) {
          setSelectionMode(false);
          setSelected(new Set());
        } else {
          setSelectionMode(true);
        }
      }}
      className={`creator-control ${active ? "!border-amber-500/50 !bg-amber-500/15 !text-[#B45309]" : ""}`}
    >
      {active ? "Cancel select" : "Select"}
    </button>
  );
}

export function BulkInstagramRefreshButton({ filters }: { filters: Filters }) {
  const { selected, running, progress, startBulkRefresh } = useInfluencersDirectory();

  const label = running
    ? progress && progress.total > 0
      ? `Updating ${progress.completed} / ${progress.total} from Instagram…`
      : "Preparing Instagram update…"
    : selected.size > 0
      ? `Update selected from Instagram (${selected.size})`
      : "Update all from Instagram";

  return (
    <button
      disabled={running}
      aria-busy={running || undefined}
      type="button"
      className="creator-control"
      onClick={() => void startBulkRefresh(filters)}
      title="Refresh followers, avg reel views, engagement rate, and cover image from Instagram"
    >
      {running && (
        <ThunderLoader
          variant="inline"
          logoSize={15}
          showProgress={false}
          showText={false}
          aria-hidden="true"
        />
      )}
      <span>{label}</span>
    </button>
  );
}

export function BulkInstagramRefreshBanner() {
  const { running, progress, summary, dismissSummary } = useInfluencersDirectory();
  const [showFailed, setShowFailed] = useState(false);

  if (running && progress && progress.total > 0) {
    const pct = Math.round((progress.completed / progress.total) * 100);
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] px-4 py-2.5 text-sm text-[#18181B]"
      >
        <span>
          Updating {progress.completed} / {progress.total} from Instagram…
          {progress.failed.length > 0 && (
            <span className="ml-2 text-[#B45309]">({progress.failed.length} failed)</span>
          )}
        </span>
        <div className="h-1.5 w-36 overflow-hidden rounded-full bg-[#F4F4F5]" aria-hidden="true">
          <div
            className="h-full rounded-full bg-[#FA7929] transition-all duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  }

  if (!summary) return null;

  const isError = Boolean(summary.fatalError || (summary.succeeded === 0 && summary.failed.length > 0));
  const headline = summary.fatalError
    ? summary.fatalError
    : summary.emptyMessage
      ? summary.emptyMessage
      : `Updated ${summary.succeeded} influencer${summary.succeeded === 1 ? "" : "s"} from Instagram${
          summary.failed.length > 0 ? ` · ${summary.failed.length} failed` : ""
        }`;

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live="polite"
      className={`rounded-xl border px-4 py-2.5 text-sm ${
        isError
          ? "border-red-500/35 bg-red-500/10 text-red-200"
          : summary.failed.length > 0
            ? "border-amber-400/35 bg-amber-500/10 text-amber-100"
            : "border-emerald-400/35 bg-emerald-500/10 text-emerald-100"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{headline}</span>
        <div className="flex items-center gap-3">
          {summary.failed.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFailed((prev) => !prev)}
              className="text-xs font-semibold underline underline-offset-2 hover:opacity-80"
            >
              {showFailed ? "Hide failed" : `View failed (${summary.failed.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowFailed(false);
              dismissSummary();
            }}
            aria-label="Dismiss Instagram update summary"
            className="px-1 text-base leading-none opacity-75 hover:opacity-100"
          >
            ×
          </button>
        </div>
      </div>

      {showFailed && summary.failed.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-[#E4E4E7] pt-2 text-xs text-[#18181B]">
          {summary.failed.map((item) => (
            <li key={item.id} className="flex flex-wrap gap-x-2">
              <span className="font-semibold">@{item.handle}</span>
              <span className="text-[#71717A]">({item.name})</span>
              <span className="text-[#DC2626]">— {item.error}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
