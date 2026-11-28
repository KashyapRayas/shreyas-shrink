/**
 * Settings are ordered from best quality (index 0) to smallest file (last).
 * Find the best-quality setting whose output fits the target, using as few
 * (expensive) runs as possible. Results are assumed to shrink with the index.
 */
export async function searchLadder<T extends { size: number }>(
  count: number,
  target: number,
  run: (index: number, pass: number) => Promise<T>,
): Promise<{ fits: boolean; result: T; index: number }> {
  const cache = new Map<number, T>();
  let pass = 0;
  const get = async (i: number) => {
    if (!cache.has(i)) cache.set(i, await run(i, pass++));
    return cache.get(i)!;
  };

  const last = await get(count - 1);
  if (last.size > target) return { fits: false, result: last, index: count - 1 };
  const first = await get(0);
  if (first.size <= target) return { fits: true, result: first, index: 0 };

  let lo = 0; // known too big
  let hi = count - 1; // known to fit
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((await get(mid)).size <= target) hi = mid;
    else lo = mid;
  }
  return { fits: true, result: cache.get(hi)!, index: hi };
}

/** Rough number of runs searchLadder needs – used for progress bars. */
export const ladderPasses = (count: number) => 2 + Math.ceil(Math.log2(count));
