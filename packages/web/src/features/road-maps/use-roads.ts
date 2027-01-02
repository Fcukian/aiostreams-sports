import { t } from '@lingui/core/macro';
import React from 'react';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { useVersionPicker } from '@/features/versions/version-picker';
import { dateFormat, duration, ticksToMs } from '@/lib/format';
import { useEpisodesOf, useKey } from '@/lib/jellyfin/queries';
import { useFeature } from '@/lib/jellyfin/server-info';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { logoUrl } from '@/lib/artwork/urls';
import { kept, useKept } from '@/lib/kept';
import { toast } from '@/lib/toast';
import {
  episodeOf,
  type Road,
  type RoadCard,
  type RoadPrefs,
  type Stop,
  type StopCard,
} from './road';

const stored = kept<RoadPrefs>(
  'road-maps',
  'aiostreams-web-road-maps',
  (here, there) => ({
    orders: { ...here?.orders, ...there?.orders },
    home: { ...here?.home, ...there?.home },
  })
);
const NONE: RoadPrefs = {};
const prefsOf = (userId: string) => stored.get(userId) ?? NONE;

export function useRoadPrefs() {
  const { user } = useSession();
  const userId = user.Id!;
  return {
    prefs: useKept(stored, userId, prefsOf),
    setOrder: (id: string, order: string) =>
      stored.change(userId, (now) => ({
        ...now,
        orders: { ...now?.orders, [id]: order },
      })),
    setOnHome: (ids: string[], on: boolean) =>
      stored.change(userId, (now) => ({
        ...now,
        home: {
          ...now?.home,
          ...Object.fromEntries(ids.map((id) => [id, on])),
        },
      })),
  };
}

export const useRoadMapsShown = () => useFeature('roadMaps');

/** Asked again while the server still reads how many episodes the shows have. */
const again = (data: { Reading?: boolean } | undefined) =>
  data?.Reading ? 4_000 : false;

export function useRoads(enabled = true) {
  const { client } = useSession();
  const { prefs } = useRoadPrefs();
  const orders = Object.entries(prefs.orders ?? {})
    .map((pair) => pair.join(':'))
    .sort()
    .join(',');
  return useQuery({
    queryKey: [...useKey(), 'road-maps', orders],
    meta: { cache: 'home' },
    queryFn: () =>
      client.get<{ Items: RoadCard[]; Reading: boolean }>(
        '/AIOStreams/RoadMaps',
        orders ? { Orders: orders } : undefined
      ),
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => again(query.state.data),
  });
}

export function useRoad(id: string) {
  const { client } = useSession();
  const { prefs } = useRoadPrefs();
  const order = prefs.orders?.[id];
  return useQuery({
    queryKey: [...useKey(), 'road-map', id, order ?? ''],
    meta: { cache: 'titles' },
    queryFn: () =>
      client.get<Road & { Reading: boolean }>(
        `/AIOStreams/RoadMaps/${id}`,
        order ? { Order: order } : undefined
      ),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => again(query.state.data),
  });
}

/** The franchise's logo, from the title that has its name; none while it isn't `near`. */
export function useRoadLogo(road: RoadCard, near: boolean): string | null {
  const { client } = useSession();
  const { Id: id, Logo: stop } = road;
  const found = useQuery({
    queryKey: [...useKey(), 'road-map-items', id, stop],
    meta: { cache: 'titles' },
    queryFn: () =>
      client.get<{ Items: Record<string, BaseItemDto> }>(
        `/AIOStreams/RoadMaps/${id}/Items`,
        { Keys: stop! }
      ),
    enabled: near && !!stop,
    staleTime: 24 * 60 * 60_000,
  });
  const item = stop && found.data?.Items[stop];
  return item ? logoUrl(client, item, { maxWidth: 320 }) : null;
}

const AT_A_TIME = 8;

/** The titles behind a road's stops, read a few at a time as they come near. */
export function useStopItems(
  id: string,
  stops: Stop[],
  from: number,
  to: number
): Map<string, BaseItemDto> {
  const { client } = useSession();
  const key = useKey();
  const first = Math.max(0, Math.floor(from / AT_A_TIME));
  const last = Math.max(
    first,
    Math.ceil(Math.min(to, stops.length) / AT_A_TIME)
  );
  const chunks = Array.from({ length: last - first }, (_, i) =>
    stops
      .slice((first + i) * AT_A_TIME, (first + i + 1) * AT_A_TIME)
      .map((stop) => stop.Key)
      .join(',')
  );
  return useQueries({
    queries: chunks.map((keys) => ({
      queryKey: [...key, 'road-map-items', id, keys],
      meta: { cache: 'titles' as const },
      queryFn: () =>
        client.get<{ Items: Record<string, BaseItemDto> }>(
          `/AIOStreams/RoadMaps/${id}/Items`,
          { Keys: keys }
        ),
      staleTime: 30 * 60_000,
    })),
    combine: joined,
  });
}

function joined(
  results: { data?: { Items: Record<string, BaseItemDto> } }[]
): Map<string, BaseItemDto> {
  return new Map(
    results.flatMap(({ data }) => Object.entries(data?.Items ?? {}))
  );
}

/** Plays a stop from where the user is in it. */
export function usePlayStop() {
  const picker = useVersionPicker();
  const episodes = useEpisodesOf();
  return React.useCallback(
    async (stop: Stop, item: BaseItemDto) => {
      let playing: BaseItemDto | undefined = item;
      if (stop.Kind === 'show') {
        const list = await episodes(item.Id!).catch(() => undefined);
        playing = episodeOf(stop, list ?? []);
      }
      if (!playing) {
        toast(t`Its episodes couldn't be read. Open the title instead.`);
        return;
      }
      picker.play(playing, {
        startMs: ticksToMs(playing.UserData?.PlaybackPositionTicks),
      });
    },
    [picker, episodes]
  );
}

/** Which of a show a stop is, as `Season 2` or `Seasons 1–3`. */
export function partOf(stop: StopCard): string {
  const seasons = stop.Seasons;
  if (!seasons?.length) return '';
  const first = seasons[0];
  const last = seasons.at(-1)!;
  if (first !== last) return t`Seasons ${first}–${last}`;
  // A special's own title says which it is.
  if (first === 0) return t`Special`;
  if (!stop.Episodes) return t`Season ${first}`;
  const [from, to] = stop.Episodes;
  if (from === to) return t`Season ${first}, episode ${from}`;
  return to === null
    ? t`Season ${first}, from episode ${from}`
    : t`Season ${first}, episodes ${from}–${to}`;
}

export const stopName = (stop: StopCard) =>
  [stop.Title, partOf(stop)].filter(Boolean).join(' · ');

/** A list without the day has the first of the month, and one without that either the year's. */
export function dueDate(iso: string) {
  const date = new Date(iso);
  const first = date.getUTCDate() === 1;
  return dateFormat({
    day: first ? undefined : 'numeric',
    month: first && !date.getUTCMonth() ? undefined : 'short',
    year: 'numeric',
  }).format(date);
}

/** Where the user is with a stop, in a few words. */
export function stopState(stop: Stop): string {
  if (stop.State === 'seen') return t`Watched`;
  if (stop.State === 'soon') {
    const day = stop.Due ? dueDate(stop.Due) : '';
    return day ? t`Out ${day}` : t`Coming soon`;
  }
  const left = stop.LeftMs ? duration(stop.LeftMs) : '';
  if (stop.Episode) {
    const { Season: season, Episode: episode } = stop.Episode;
    const place = t`Season ${season}, episode ${episode}`;
    return left ? t`${place} · ${left} left` : t`Next: ${place}`;
  }
  if (stop.State === 'part') return left ? t`${left} left` : t`Part watched`;
  return t`Not watched yet`;
}
