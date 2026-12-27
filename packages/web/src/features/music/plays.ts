import { kept } from '@/lib/kept';
import type { MusicItem, MusicLink } from './parse';

/*
 * What a profile played here, which YouTube is never told of. It is what the
 * picks and mixes on Music's own page go by, on every device of the profile.
 */

export interface Play {
  id: string;
  title: string;
  artist: string;
  by?: string;
  album?: MusicLink;
  picture?: string;
  length?: string;
  clip?: string;
  /** How often, and when last. */
  count: number;
  at: number;
}

const MOST = 80;

const newest = (plays: Play[]) =>
  [...plays].sort((a, b) => b.at - a.at).slice(0, MOST);

function joined(here: Play[], there: Play[] = []): Play[] {
  const all = new Map(there.map((play) => [play.id, play]));
  for (const play of here) {
    const other = all.get(play.id);
    if (!other || other.at < play.at) all.set(play.id, play);
  }
  return newest([...all.values()]);
}

const stored = kept<Play[]>(
  'music-plays',
  'aiostreams-web-music-plays',
  joined
);

export const playsStore = stored;
/** The latest first. */
export const playsOf = (userId: string): Play[] => stored.get(userId) ?? [];

export function notePlay(userId: string, song: MusicItem): void {
  const at = Date.now();
  stored.change(userId, (now = []) => {
    const before = now.find((play) => play.id === song.id);
    // Run again on what already has it.
    if (before?.at === at) return now;
    const play: Play = {
      id: song.id,
      title: song.title,
      artist: song.by?.name ?? song.lines[0] ?? '',
      by: song.by?.id,
      album: song.album,
      picture: song.picture,
      length: song.length,
      clip: song.clip,
      count: (before?.count ?? 0) + 1,
      at,
    };
    return newest([play, ...now.filter((other) => other.id !== song.id)]);
  });
}

export const songOfPlay = (play: Play): MusicItem => ({
  kind: 'song',
  id: play.id,
  title: play.title,
  lines: play.artist ? [play.artist] : [],
  by: play.by ? { id: play.by, name: play.artist } : undefined,
  album: play.album,
  picture: play.picture,
  length: play.length,
  clip: play.clip,
  // Noted once it was found.
  released: true,
});
