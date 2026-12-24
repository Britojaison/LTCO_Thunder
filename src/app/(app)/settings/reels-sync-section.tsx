"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import {
  formatIstScheduleLabel,
  type WorkspaceReelSyncState,
} from "@/lib/reels-sync-schedule";
import type { ReelAttentionSummary } from "@/lib/services/reels-sync";

const STATUS_LABEL: Record<WorkspaceReelSyncState["status"], string> = {
  scheduled: "Scheduled",
  syncing: "Syncing",
  up_to_date: "Up to date",
  rate_limited: "Rate limited",
  retry_pending: "Retry pending",
  failed: "Failed",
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
    <Card title="Adaptive Reels Sync">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badgeCls}`}>
              {state.paused ? "Paused" : STATUS_LABEL[state.status]}
            </span>
            <span className="text-xs text-[#526174]">
              Daily scheduler runs at <strong>9:00 AM IST</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction(state.paused ? "resume" : "pause")}
              className="h-8 rounded-lg border border-[#DCE5EF] bg-white px-3 text-xs font-medium text-[#1C2430] hover:bg-[#F8FAFC] disabled:opacity-50"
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
                className="h-8 rounded-lg border border-[#FF7A1A]/40 bg-[#FFF3E8] px-3 text-xs font-medium text-[#B9540C] hover:bg-[#FFE6D1] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === "retry_failed"
                  ? "Retrying..."
                  : `Retry eligible (${attentionReels.length})`}
              </button>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 border-t border-[#EDF3F9] pt-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-[#526174]">Last successful run</dt>
            <dd className="mt-0.5 font-semibold text-[#1C2430]">
              {formatIstScheduleLabel(state.lastSuccessAt)}
            </dd>
          </div>
          <div>
            <dt className="text-[#526174]">Next scheduled run</dt>
            <dd className="mt-0.5 font-semibold text-[#1C2430]">
              {state.paused ? "Paused" : formatIstScheduleLabel(state.nextRunAt)}
            </dd>
          </div>
          <div>
            <dt className="text-[#526174]">Pending / Retry</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-[#1C2430]">
              {state.pendingCount}
            </dd>
          </div>
          <div>
            <dt className="text-[#526174]">Failed</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-[#1C2430]">
              {state.failedCount}
            </dd>
          </div>
        </dl>

        {inCooldown && (
          <p className="text-xs text-amber-800">
            Rate-limit cooldown active until {formatIstScheduleLabel(state.rateLimitUntil)}. Automatic retry is scheduled.
          </p>
        )}

        {message && <p className="text-xs font-medium text-[#1C2430]">{message}</p>}

        {attentionReels.length > 0 && (
          <div className="border-t border-[#EDF3F9] pt-3">
            <p className="mb-2 text-xs font-semibold text-[#1C2430]">
              Reels needing attention ({attentionReels.length})
            </p>
            <ul className="max-h-40 space-y-1.5 overflow-y-auto text-xs text-[#526174]">
              {attentionReels.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="truncate font-medium text-[#1C2430]">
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
      </div>
    </Card>
  );
}
