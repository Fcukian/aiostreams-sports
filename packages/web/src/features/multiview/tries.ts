/*
 * What a screen plays, and what it moves on to when that fails: the same once
 * more, as a provider can take a moment to let go of a connection, then the
 * channel's next copy, then the game's next channel.
 */

export interface Try {
  channel: number;
  copy: number;
  /** Times this one has been opened again. */
  again: number;
  /** Nothing is left to try, or the device can't play another. */
  over?: 'none' | 'device';
  /** Failures the device's decoders are behind. */
  refused: number;
}

export const FIRST: Try = { channel: 0, copy: 0, again: 0, refused: 0 };

/**
 * Each game's channels, one an earlier game begins with put last: a sports
 * channel's guide can name several games on at once.
 */
export function apart<T>(games: T[][], idOf: (channel: T) => unknown): T[][] {
  const taken = new Set<unknown>();
  return games.map((channels) => {
    const free = channels.filter((c) => !taken.has(idOf(c)));
    const all = [...free, ...channels.filter((c) => !free.includes(c))];
    if (all.length) taken.add(idOf(all[0]));
    return all;
  });
}

const MOST_COPIES = 3;
const MOST_CHANNELS = 4;
/** After this many, it isn't the channel. */
const MOST_REFUSED = 2;

export function nextTry(
  now: Try,
  {
    link,
    played,
    copies,
    channels,
  }: {
    /** Its link failed, rather than the device to play it. */
    link: boolean;
    /** It had played a while, so it is worth opening again. */
    played: boolean;
    copies: number;
    channels: number;
  }
): Try {
  if (now.over) return now;
  const refused = now.refused + (link ? 0 : 1);
  if (refused > MOST_REFUSED) return { ...now, refused, over: 'device' };
  if (link && (played || now.again < 1))
    return { ...now, again: played ? 1 : now.again + 1 };
  if (now.copy + 1 < Math.min(copies, MOST_COPIES))
    return { ...now, copy: now.copy + 1, again: 0, refused };
  if (now.channel + 1 < Math.min(channels, MOST_CHANNELS))
    return { channel: now.channel + 1, copy: 0, again: 0, refused };
  return { ...now, refused, over: 'none' };
}
