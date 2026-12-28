export type BulkIgTarget = {
  id: string;
  name: string;
  handle: string;
};

export type BulkIgFailure = BulkIgTarget & {
  error: string;
};

export type BulkIgProgress = {
  completed: number;
  total: number;
  succeeded: number;
  failed: BulkIgFailure[];
};

export type BulkIgRefreshOptions = {
  batchSize?: number;
  delayMs?: number;
  onProgress?: (progress: BulkIgProgress) => void;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs Instagram profile refreshes in small sequential batches with a pause between
 * batches so rate limits do not block the run. Individual failures are recorded and
 * never abort the remaining influencers.
 */
export async function runBatchedIgRefresh(
  targets: BulkIgTarget[],
  refreshOne: (id: string) => Promise<{ error?: string; ok?: string }>,
  options: BulkIgRefreshOptions = {},
): Promise<BulkIgProgress> {
  const batchSize = Math.max(1, options.batchSize ?? 2);
  const delayMs = Math.max(0, options.delayMs ?? 350);
  const sleep = options.sleep ?? defaultSleep;

  const progress: BulkIgProgress = {
    completed: 0,
    total: targets.length,
    succeeded: 0,
    failed: [],
  };

  for (let i = 0; i < targets.length; i += batchSize) {
    if (i > 0 && delayMs > 0) {
      await sleep(delayMs);
    }
    const batch = targets.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (target) => {
        try {
          const res = await refreshOne(target.id);
          if (res.error) {
            progress.failed.push({ ...target, error: res.error });
          } else {
            progress.succeeded += 1;
          }
        } catch (err) {
          progress.failed.push({
            ...target,
            error: err instanceof Error ? err.message : "Refresh failed",
          });
        } finally {
          progress.completed += 1;
          options.onProgress?.({
            ...progress,
            failed: [...progress.failed],
          });
        }
      }),
    );
  }

  return progress;
}
