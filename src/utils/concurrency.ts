/**
 * Bounded async task runner to cap peak memory and match the Web Worker pool size
 * during heavy multi-layer project serialization and hydration.
 */
export function getDefaultWorkerConcurrency(hardwareConcurrency?: number): number {
  const raw =
    typeof hardwareConcurrency === 'number'
      ? hardwareConcurrency
      : typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 3;
  if (!Number.isFinite(raw)) return 3;
  return Math.max(2, Math.min(4, Math.floor(raw)));
}

export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(items.length, Math.floor(concurrency) || 1));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const runners: Promise<void>[] = [];
  for (let i = 0; i < limit; i++) {
    runners.push(runWorker());
  }
  await Promise.all(runners);
  return results;
}
