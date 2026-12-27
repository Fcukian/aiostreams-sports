import { askMusic } from '../youtube/account';
import { songName } from './match';
import { lyricsPage, lyricsText, type MusicItem } from './parse';

/*
 * A song's words. LRCLIB, which is free and open, has them with when each line
 * is sung; YouTube Music's own come without.
 */

export interface LyricLine {
  /** Nothing for words without times. */
  ms?: number;
  text: string;
}
export interface Lyrics {
  lines: LyricLine[];
  timed: boolean;
  /** How long the recording is that the times are for. */
  seconds?: number;
}

const LRCLIB = 'https://lrclib.net/api';
const TIMEOUT_MS = 12_000;
/** Of another length, it is another recording, whose lines come at other times. */
const NEAR_S = 4;

const TIME = /\[(\d+):(\d+(?:[.:]\d+)?)\]/g;

export function parseLrc(text: string): LyricLine[] {
  return text
    .split(/\r?\n/)
    .flatMap((line) => {
      const words = line.replace(TIME, '').trim();
      return [...line.matchAll(TIME)].map(([, m, s]) => ({
        ms: Math.round((Number(m) * 60 + Number(s.replace(':', '.'))) * 1000),
        text: words,
      }));
    })
    .sort((a, b) => a.ms - b.ms);
}

/** The line sung at a time, or -1 before the first. */
export function lineAt(lines: LyricLine[], ms: number): number {
  let at = -1;
  while (at + 1 < lines.length && (lines[at + 1].ms ?? Infinity) <= ms) at++;
  return at;
}

export const secondsOf = (length: string | undefined) =>
  length?.split(':').reduce((total, part) => total * 60 + Number(part), 0);

interface Found {
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

async function lrclib<T>(path: string): Promise<T | undefined> {
  const res = await fetch(`${LRCLIB}${path}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return res.ok ? ((await res.json()) as T) : undefined;
}

/** The best of what was found for a song this long. */
export function bestOf(found: Found[], seconds: number | undefined) {
  const near = (f: Found) =>
    !seconds || !f.duration || Math.abs(f.duration - seconds) <= NEAR_S;
  return (
    found.find((f) => f.syncedLyrics && near(f)) ??
    // Of another length, its words still do.
    found.flatMap(({ plainLyrics }) =>
      plainLyrics ? [{ plainLyrics }] : []
    )[0]
  );
}

/**
 * Whether the times go with what plays. A clip has an intro, or a scene in the
 * middle, so against one the words stay still rather than run ahead.
 */
export const fitsTimes = (
  { timed, seconds }: Lyrics,
  playing: number | undefined
) => timed && (!seconds || !playing || Math.abs(seconds - playing) <= NEAR_S);

function made(found: Found | undefined): Lyrics | null {
  const lines = parseLrc(found?.syncedLyrics ?? '');
  if (lines.length) return { lines, timed: true, seconds: found?.duration };
  const plain = found?.plainLyrics?.trim();
  return plain
    ? { lines: plain.split(/\r?\n/).map((text) => ({ text })), timed: false }
    : null;
}

export async function lyricsOf(
  song: MusicItem,
  seconds: number | undefined
): Promise<Lyrics | null> {
  const { name, artist } = songName(song);
  const query = new URLSearchParams({ track_name: name, artist_name: artist });
  const exact = new URLSearchParams(query);
  if (song.album) exact.set('album_name', song.album.name);
  if (seconds) exact.set('duration', String(Math.round(seconds)));
  const got = await lrclib<Found>(`/get?${exact}`).catch(() => undefined);
  if (got?.syncedLyrics) return made(got);
  const found = await lrclib<Found[]>(`/search?${query}`).catch(
    () => undefined
  );
  const best = made(bestOf([...(got ? [got] : []), ...(found ?? [])], seconds));
  if (best) return best;
  const page = lyricsPage(await askMusic('next', { videoId: song.id }));
  if (!page) return null;
  return made({
    plainLyrics: lyricsText(await askMusic('browse', { browseId: page })),
  });
}
