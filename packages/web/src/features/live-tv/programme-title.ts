import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { POSTER_WIDTH, posterUrl } from '@/lib/artwork/urls';
import { warmImage } from '@/lib/cache/images';
import { useItemOptions, useKey } from '@/lib/jellyfin/queries';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { findable, wantedFor } from './find-and-stream';
import { newestFirst } from './newest-first';

const HOUR_MS = 60 * 60_000;
const FOUND_MS = 24 * HOUR_MS;
/** The server may have it by then. */
const UNFOUND_MS = 10 * 60_000;

/** The latest row reached is asked for before those already passed. */
const lookUp = newestFirst(4);

const idOf = (...parts: unknown[]) => JSON.stringify(parts);

/** "Arsenal v Chelsea" is no film or show, whatever the guide calls it. */
const GAME = /\s(?:v|vs)\.?\s/i;

function useTitleOptions() {
  const { client } = useSession();
  const key = useKey();
  return React.useCallback(
    (programme: BaseItemDto | undefined) => {
      const wanted =
        programme && findable(programme) && !GAME.test(programme.Name ?? '')
          ? wantedFor(programme)
          : undefined;
      const { name, others, year, movie, long } = wanted ?? {};
      return {
        // The same show on another day needn't be looked for again.
        queryKey: [...key, 'poster-of', name, year, movie, long],
        queryFn: () =>
          lookUp.run(idOf(name, year, movie, long), () =>
            client.get<{ item: BaseItemDto | null }>(
              '/AIOStreams/LiveTv/Title',
              {
                Name: name,
                Cut: others?.[0],
                After: others?.[1],
                Year: year,
                Movie: movie,
                Long: long,
              }
            )
          ),
        enabled: !!name,
        staleTime: (query: {
          state: { data?: { item: BaseItemDto | null } };
        }) => (query.state.data?.item ? FOUND_MS : UNFOUND_MS),
        gcTime: FOUND_MS,
        meta: { cache: 'titles' as const },
      };
    },
    [client, key]
  );
}

/** The film or show a programme is, where the user's sources have it. */
export function useTitleOf(
  programme: BaseItemDto | undefined
): BaseItemDto | undefined {
  const itemOptions = useItemOptions();
  const options = useTitleOptions()(programme);
  const id = idOf(...options.queryKey.slice(-4));
  React.useEffect(() => lookUp.hurry(id), [id]);
  const title = useQuery(options).data?.item ?? undefined;
  // Some sources leave the rating and genre to a title's own page.
  const full = useQuery({
    ...itemOptions(title?.Id ?? ''),
    enabled: !!title && !title.CommunityRating,
  }).data;
  return title && full
    ? {
        ...title,
        CommunityRating: full.CommunityRating,
        Genres: title.Genres?.length ? title.Genres : full.Genres,
        ProductionYear: title.ProductionYear ?? full.ProductionYear,
      }
    : title;
}

/** Has the posters of programmes at hand before the guide reaches them. */
export function useTitlesAhead(programmes: (BaseItemDto | undefined)[]) {
  const { client } = useSession();
  const queries = useQueryClient();
  const optionsOf = useTitleOptions();
  const ids = programmes.map((p) => p?.Id ?? '').join();
  const latest = React.useRef(programmes);
  React.useEffect(() => {
    latest.current = programmes;
  });
  React.useEffect(() => {
    for (const programme of latest.current) {
      const { enabled, ...options } = optionsOf(programme);
      if (!enabled) continue;
      void queries
        .fetchQuery(options)
        .then(({ item }) => {
          const src =
            item && posterUrl(client, item, { maxWidth: POSTER_WIDTH });
          if (src) warmImage(src);
        })
        .catch(() => undefined);
    }
  }, [ids, client, queries, optionsOf]);
}
