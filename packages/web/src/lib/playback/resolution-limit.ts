import type { SourceInfo } from '@/lib/jellyfin/types';

/** Those no taller than `limit`, or all where that leaves none. */
export function withinLimit(
  sources: SourceInfo[],
  limit: number | undefined
): SourceInfo[] {
  if (!limit) return sources;
  const fitting = sources.filter(
    (s) =>
      s.IsInfiniteStream ||
      !(parseInt(s.aiostreams?.resolution ?? '', 10) > limit)
  );
  return fitting.length ? fitting : sources;
}
