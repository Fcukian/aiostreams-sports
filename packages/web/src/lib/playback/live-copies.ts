import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { BaseItemDto, SourceInfo } from '@/lib/jellyfin/types';
import type { JellyfinClient } from '@/lib/jellyfin/client';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import { pictureSize } from './picture-size';

/** One that failed is left alone this long, so a dead station ends rather than going round. */
const FAILED_MS = 2 * 60_000;

const failed = new Map<string, number>();
const keyOf = (itemId: string, sourceId: string) => `${itemId}|${sourceId}`;

export function noteLiveFailed(itemId: string, sourceId: string): void {
  failed.set(keyOf(itemId, sourceId), Date.now());
}

/** The best version that hasn't just failed, as a pick by hand may have been a lesser one. */
export function nextLive(
  itemId: string,
  versions: SourceInfo[],
  current: string,
  now = Date.now()
): SourceInfo | undefined {
  return versions.find(
    (v) =>
      v.Id !== current &&
      now - (failed.get(keyOf(itemId, v.Id!)) ?? -Infinity) > FAILED_MS
  );
}

export const hasOtherCopies = (item: BaseItemDto): boolean =>
  ((item as { aiostreams?: { copies?: number } }).aiostreams?.copies ?? 1) > 1;

/** Tells the server what a channel's copy turned out to be. */
export function reportCopy(
  client: JellyfinClient,
  itemId: string,
  sourceId: string,
  seen: { Failed: true } | { Height: number; FrameRate?: number }
): Promise<unknown> {
  return client
    .post('/AIOStreams/LiveTv/Played', {
      ItemId: itemId,
      MediaSourceId: sourceId,
      ...seen,
    })
    .catch(() => undefined);
}

/** Streams that adapt start small, so the size is taken once it settled. */
const SETTLED_MS = 12_000;

/** Reports the real picture of a copy once it has played a while. */
export function useCopyReport(
  started: boolean,
  item: BaseItemDto,
  source: SourceInfo
): void {
  const { client } = useSession();
  const queries = useQueryClient();
  const key = useKey();
  const copy = item.Type === 'TvChannel' ? source.aiostreams?.copy : undefined;
  const latest = React.useRef({ queries, key });
  latest.current = { queries, key };
  React.useEffect(() => {
    if (!started || !copy) return;
    let sent = '';
    const report = async () => {
      const size = pictureSize.get();
      if (!size) return;
      const said = `${size.height}|${Math.round(size.frameRate ?? 0)}`;
      if (said === sent) return;
      sent = said;
      await reportCopy(client, item.Id!, source.Id!, {
        Height: size.height,
        FrameRate: size.frameRate,
      });
      const { queries, key } = latest.current;
      void queries.invalidateQueries({ queryKey: [...key, 'live-channels'] });
    };
    const timer = setInterval(() => void report(), SETTLED_MS);
    return () => clearInterval(timer);
  }, [started, copy, client, item.Id, source.Id]);
}
