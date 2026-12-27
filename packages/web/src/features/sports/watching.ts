import { createLive, useLive } from '@/lib/live-value';
import { titleOf, usePlayback } from '@/lib/playback/session';
import type { SportsGame } from '@aiostreams/core';

/** The game a channel was opened for, which its page and alerts go by. */
interface Watching {
  channelId: string;
  game: Pick<SportsGame, 'id' | 'league' | 'start'>;
}

const watching = createLive<Watching | null>(null);

export const noteWatching = (
  { id, league, start }: Watching['game'],
  channelId: string
) => watching.set({ channelId, game: { id, league, start } });

/** The game on screen, while the channel opened for it plays. */
export function useWatchedGame(): Watching['game'] | undefined {
  const opened = useLive(watching);
  const playing = titleOf(usePlayback())?.itemId;
  return opened && opened.channelId === playing ? opened.game : undefined;
}
