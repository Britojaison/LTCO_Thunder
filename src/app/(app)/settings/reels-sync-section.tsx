"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  formatIstScheduleLabel,
  type WorkspaceReelSyncState,
} from "@/lib/reels-sync-schedule";
import type { ReelAttentionSummary } from "@/lib/services/reels-sync";

const STATUS_LABEL: Record<WorkspaceReelSyncState["status"], string> = {
  scheduled: "Scheduled",
  syncing: "Synchronizing",
  up_to_date: "Up to date",
  partially_synced: "Partially synced",
  rate_limited: "Rate limited",
  retry_pending: "Retry pending",
  failed: "Sync failed",
  sync_overdue: "Sync overdue",
};

export function ReelsSyncSection({
  initialState,
  initialAttentionReels,
}: {
  initialState: WorkspaceReelSyncState;
  initialAttentionReels: ReelAttentionSummary[];
}) {
  const router = useRouter();
  const [state, setState] = useState(initialState);
  const [attentionReels, setAttentionReels] = useState(initialAttentionReels);
  const [busy, setBusy] = useState<"pause" | "resume" | "retry_failed" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const inCooldown = Boolean(
    state.rateLimitUntil && new Date(state.rateLimitUntil).getTime() > nowMs,
  );

  const runAction = async (action: "pause" | "resume" | "retry_failed") => {
    setBusy(action);
    setMessage(null);
    setNowMs(Date.now());
    try {
      const res = await fetch("/api/reels/sync-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        state?: WorkspaceReelSyncState;
        attentionReels?: ReelAttentionSummary[];
      };
      if (payload.state) setState(payload.state);
      if (payload.attentionReels) setAttentionReels(payload.attentionReels);
      if (!res.ok) {
        setMessage(payload.error || "Unable to update sync settings.");
      } else {
        setMessage(
          action === "pause"
            ? "Automatic Reels synchronization paused."
            : action === "resume"
              ? "Automatic Reels synchronization resumed."
              : "Eligible failed Reels retried.",
        );
        router.refresh();
      }
    } catch {
      setMessage("Unable to reach sync service.");
    } finally {
      setBusy(null);
    }
  };

  const badgeCls = state.paused
    ? "border-amber-200 bg-amber-50 text-amber-800"
    : state.status === "syncing"
      ? "border-blue-200 bg-blue-50 text-blue-800"
      : state.status === "rate_limited" || state.status === "retry_pending"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : state.status === "failed"
          ? "border-rose-200 bg-rose-50 text-rose-800"
          : "border-emerald-200 bg-emerald-50 text-emerald-800";

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-semibold text-[#1C1917]">Adaptive Reels Sync</h2>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badgeCls}`}
            >
              {state.paused ? "Paused" : STATUS_LABEL[state.status]}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#78716C]">
            Daily automatic scheduler runs at <strong className="font-semibold text-[#1C1917]">9:00 AM IST</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runAction(state.paused ? "resume" : "pause")}
            className={`h-9 rounded-[10px] px-4 text-xs font-semibold transition-colors disabled:opacity-50 ${
              state.paused
                ? "bg-[#FB923C] text-white hover:bg-[#F97316]"
                : "border border-[#E5E7EB] bg-[#FFFFFF] text-[#1C1917] hover:bg-[#F9FBFA]"
            }`}
          >
            {busy === "pause"
              ? "Pausing..."
              : busy === "resume"
                ? "Resuming..."
                : state.paused
                  ? "Resume Auto Sync"
                  : "Pause Auto Sync"}
          </button>

          {attentionReels.length > 0 && (
            <button
              type="button"
              disabled={busy !== null || inCooldown}
              title={
                inCooldown
                  ? `Rate limit cooldown active until ${formatIstScheduleLabel(state.rateLimitUntil)}`
                  : "Retry eligible failed or pending Reels"
              }
              onClick={() => void runAction("retry_failed")}
              className="h-9 rounded-[10px] border border-[#FED7AA] bg-[#FFF7ED] px-3.5 text-xs font-semibold text-[#C2410C] transition-colors hover:bg-[#FFEDD5] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === "retry_failed"
                ? "Retrying..."
                : `Retry eligible (${attentionReels.length})`}
            </button>
          )}
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-[14px] border border-[#E5E7EB] bg-[#F9FBFA] p-4">
          <dt className="text-xs font-medium text-[#78716C]">Last successful sync</dt>
          <dd className="mt-1.5 text-sm font-semibold text-[#1C1917]">
            {formatIstScheduleLabel(state.lastSuccessAt)}
          </dd>
        </div>
        <div className="rounded-[14px] border border-[#E5E7EB] bg-[#F9FBFA] p-4">
          <dt className="text-xs font-medium text-[#78716C]">Next scheduled run</dt>
          <dd className="mt-1.5 text-sm font-semibold text-[#1C1917]">
            {state.paused ? "Paused" : formatIstScheduleLabel(state.nextRunAt)}
          </dd>
        </div>
        <div className="rounded-[14px] border border-[#E5E7EB] bg-[#F9FBFA] p-4">
          <dt className="text-xs font-medium text-[#78716C]">Pending retries</dt>
          <dd className="mt-1.5 text-xl font-semibold tabular-nums text-[#1C1917]">
            {state.pendingCount}
          </dd>
        </div>
        <div className="rounded-[14px] border border-[#E5E7EB] bg-[#F9FBFA] p-4">
          <dt className="text-xs font-medium text-[#78716C]">Failed syncs</dt>
          <dd className="mt-1.5 text-xl font-semibold tabular-nums text-[#1C1917]">
            {state.failedCount}
          </dd>
        </div>
      </dl>

      {inCooldown && (
        <p className="mt-4 rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Rate-limit cooldown active until {formatIstScheduleLabel(state.rateLimitUntil)}. Automatic retry is scheduled.
        </p>
      )}

      {message && <p className="mt-4 text-xs font-medium text-[#1C1917]">{message}</p>}

      {attentionReels.length > 0 && (
        <div className="mt-5 border-t border-[#E5E7EB] pt-4">
          <p className="mb-2.5 text-xs font-semibold text-[#1C1917]">
            Reels needing attention ({attentionReels.length})
          </p>
          <ul className="max-h-48 divide-y divide-[#F3F4F6] overflow-y-auto text-xs text-[#526174]">
            {attentionReels.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="truncate font-medium text-[#1C1917]">
                  {r.handle ? `@${r.handle}` : r.url}
                </span>
                <span className="truncate">
                  {STATUS_LABEL[r.syncStatus]}
                  {r.lastError ? ` · ${r.lastError}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
