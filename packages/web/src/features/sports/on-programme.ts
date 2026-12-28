import type { GameSide, SportsGame } from '@aiostreams/core';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { fold } from '../live-tv/find-title';

/** How long before a game its programme can begin, with all the build-up. */
const BUILD_UP_MS = 3 * 3_600_000;

interface Shown {
  kind: 'showing' | 'maybe';
  channel: BaseItemDto;
  programme?: BaseItemDto;
}

const says = (title: string, side: GameSide) =>
  [side.name, side.shortName].some(
    (name) => !!fold(name) && ` ${title} `.includes(` ${fold(name)} `)
  );

/** Whether the programme on a channel now is that game. */
export function isShowing(
  game: Pick<SportsGame, 'start' | 'home' | 'away'>,
  channelId: string,
  programme: BaseItemDto | undefined,
  channels: Shown[] | undefined,
  now: number
): boolean {
  if (!programme?.StartDate || !programme.EndDate) return false;
  const from = Date.parse(programme.StartDate);
  const to = Date.parse(programme.EndDate);
  if (from > now || to <= now) return false;
  if (
    channels?.some(
      (c) =>
        c.kind === 'showing' &&
        c.channel.Id === channelId &&
        (!c.programme || c.programme.Id === programme.Id)
    )
  )
    return true;
  const { home, away } = game;
  if (!home || !away) return false;
  const title = fold(programme.Name ?? '');
  return (
    says(title, home) &&
    says(title, away) &&
    from >= game.start - BUILD_UP_MS &&
    // Shown again later it is no longer live.
    from <= game.start + BUILD_UP_MS / 6
  );
}
