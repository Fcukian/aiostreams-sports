import React from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import type { SportsGame } from '@aiostreams/core';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import { dayAt, DAYS_AHEAD } from './days';
import { askSports } from './relay';

/*
 * Games after the coming week, a month at a time and only for a row that
 * hasn't its share of them yet: the feed turns away whoever asks for a season
 * of every league at once.
 */

const MONTHS = 12;
/** Games to come that a row shows. */
export const NEXT = 10;
const FRESH_MS = 30 * 60_000;

/** The month that many ahead, the first of them from where the week ends. */
export function monthAt(ahead: number, week = dayAt(DAYS_AHEAD)) {
  const start = new Date(week);
  const first = (n: number) =>
    new Date(start.getFullYear(), start.getMonth() + n, 1).getTime();
  return { from: ahead ? first(ahead) : week, to: first(ahead + 1) };
}

const allOf = (results: UseQueryResult<SportsGame[]>[]) => ({
  lists: results.map((r) => r.data),
  waiting: results.map((r) => r.isLoading),
});

const idsOf = (leagues: string[]) =>
  [...new Set(leagues.filter((id) => !id.startsWith('guide/')))].sort().join();

export interface LaterRow {
  /** Where its games are looked for. */
  leagues: string[];
  /** Games it has that are still to come. */
  ahead: number;
}

/** `groups` are the leagues of each row, `on` once the week itself is known. */
export function useLaterGames(groups: string[][], on: boolean) {
  const { client } = useSession();
  const key = useKey();
  const [depths, setDepths] = React.useState<Record<string, number>>({});
  const all = on ? [...new Set(groups.map(idsOf))].filter(Boolean) : [];
  const asked = all.flatMap((ids) =>
    Array.from({ length: depths[ids] ?? 0 }, (_, i) => ({ ids, i }))
  );
  const { lists, waiting } = useQueries({
    queries: asked.map(({ ids, i }) => {
      const { from, to } = monthAt(i);
      return {
        queryKey: [...key, 'sports-later', ids, from, to],
        queryFn: async ({ signal }: { signal: AbortSignal }) =>
          (
            await askSports<{ games: SportsGame[] }>(
              client,
              '/AIOStreams/Sports/Games',
              {
                Leagues: ids,
                From: new Date(from).toISOString(),
                To: new Date(to).toISOString(),
              },
              signal
            )
          ).games,
        staleTime: FRESH_MS,
        // One put off or moved shows so without the page being opened again.
        refetchInterval: FRESH_MS,
        retry: 1,
      };
    }),
    combine: allOf,
  });
  const games = React.useMemo(() => lists.flatMap((l) => l ?? []), [lists]);
  const busy = (leagues: string[]) => {
    const ids = idsOf(leagues);
    // About to be looked at, where nothing has been yet.
    if (all.includes(ids) && !depths[ids]) return true;
    return asked.some((a, i) => a.ids === ids && waiting[i]);
  };
  /** Looks a month further for these, unless it is or has all there is. */
  const further = (leagues: string[]) => {
    const ids = idsOf(leagues);
    const depth = depths[ids] ?? 0;
    if (!all.includes(ids) || depth >= MONTHS || (depth && busy(leagues)))
      return;
    setDepths((now) => ({ ...now, [ids]: Math.max(now[ids] ?? 0, depth + 1) }));
  };
  return { games, busy, further };
}

/** Looks further for the rows that are still short of games. */
export function useFilled(
  rows: LaterRow[],
  { further }: ReturnType<typeof useLaterGames>,
  most = NEXT
) {
  React.useEffect(() => {
    for (const { leagues, ahead } of rows) if (ahead < most) further(leagues);
  });
}

/** Both lists, each game once, in the order they are played. */
export function withLater(
  near: SportsGame[],
  later: SportsGame[]
): SportsGame[] {
  const seen = new Set<string>();
  return [...near, ...later]
    .filter((g) => !seen.has(g.id) && !!seen.add(g.id))
    .sort((a, b) => a.start - b.start);
}
