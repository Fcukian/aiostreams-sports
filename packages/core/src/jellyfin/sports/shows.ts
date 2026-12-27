import { caughtUp } from '../livetv.js';
import type { SportsChannel } from './channels.js';
import { gameNames, matchGame, networkName, scoreText } from './match.js';
import type { Programme } from '../livetv.js';
import { SHOWS } from './show-list.js';
import type { SportsGame } from './types.js';

/*
 * A finished game on the user's own channels, played back from the provider's
 * archive: the broadcaster's highlights show, as Match of the Day, and the
 * match itself.
 */

const HOUR_MS = 3_600_000;

/** Channels such shows and games are on, so not every guide is read for them. */
export const REPLAY_CHANNELS =
  /\b(bbc (one|two|scotland|alba)|itv ?[14]?|channel 4|quest|sky sports?|tnt sports?|premier sports?|s4c|viaplay|dazn|laliga|espn|fox|nbc|cbs|tsn|supersport|bein)\b/i;

export interface Replay {
  channel: SportsChannel;
  programme: Programme;
}

export interface Replays {
  /** The highlights shows it is in, the first out first. */
  shows: Replay[];
  /** The whole game, as it was shown. */
  matches: Replay[];
  /** Its first show, where that is still to come. */
  next?: Replay;
}

const overAt = (game: SportsGame) =>
  Math.max(game.end ?? 0, game.start + 100 * 60_000);
const kept = ({ channel, programme }: Replay, now: number) =>
  programme.end <= now && caughtUp(channel.listed.meta, programme.start, now);

/** How far past a game to look in the guide for it. */
export const replaysUntil = (game: SportsGame) =>
  overAt(game) +
  Math.max(
    12 * HOUR_MS,
    ...SHOWS.filter((s) => s.leagues.test(game.league)).map((s) => s.within)
  );

export function findReplays(
  game: SportsGame,
  channels: SportsChannel[],
  now = Date.now()
): Replays {
  const over = overAt(game);
  const shows: Replay[] = [];
  const coming: Replay[] = [];
  for (const show of SHOWS) {
    if (!show.leagues.test(game.league)) continue;
    for (const channel of channels) {
      if (!show.on.test(networkName(channel.name))) continue;
      for (const programme of channel.programmes) {
        if (programme.start < over || programme.start > over + show.within)
          continue;
        if (!show.title.test(programme.title.trim())) continue;
        const found = { channel, programme };
        if (kept(found, now)) shows.push(found);
        else if (programme.end > now) coming.push(found);
      }
    }
  }
  const names = gameNames(game);
  const matches = new Map<string, Replay>();
  const add = (found: Replay) => {
    const { channel, programme } = found;
    if (programme.end - programme.start < HOUR_MS || !kept(found, now)) return;
    matches.set(`${channel.listed.meta.id}|${programme.start}`, found);
  };
  for (const { channel, programme, kind } of matchGame(
    game,
    channels,
    Infinity
  ))
    if (kind === 'showing' && programme)
      add({ channel, programme: programme as Programme });
  // Shown again later that day or the next, still whole.
  if (game.home)
    for (const channel of channels)
      for (const programme of channel.programmes)
        if (
          programme.start >= over &&
          scoreText(names, programme.title, '') >= 95
        )
          add({ channel, programme });
  const byStart = (a: Replay, b: Replay) =>
    a.programme.start - b.programme.start;
  coming.sort(byStart);
  return {
    shows: shows.sort(byStart),
    matches: [...matches.values()].sort(byStart),
    ...(coming[0] && { next: coming[0] }),
  };
}
