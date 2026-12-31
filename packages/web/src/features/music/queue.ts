import { closePlayback, playSong } from '@/lib/playback/session';
import { createLive, useLive } from '@/lib/live-value';
import type { MusicItem } from './parse';
import { radioOf } from './songs';

/** The songs lined up, and which of them plays. */
export interface Queue {
  /** One for each time something was played afresh. */
  id: number;
  songs: MusicItem[];
  at: number;
  /** The order they came in, while they play in another. */
  unshuffled?: MusicItem[];
}
export type Repeat = 'off' | 'all' | 'one';

const queue = createLive<Queue | null>(null);
const repeat = createLive<Repeat>('off');
let queues = 0;
/** Songs in a row that didn't start; past this it is the connection, not the songs. */
const MOST_FAILED = 4;
let failed = 0;

export const useQueue = () => useLive(queue);
export const queueNow = () => queue.get();
/** Whether a listed song is the one that plays, which may have been swapped. */
export function useIsPlaying(): (song: MusicItem) => boolean {
  const now = useQueue();
  const playing = now?.songs[now.at];
  return ({ id }) => !!playing && (playing.id === id || playing.from === id);
}
export const useRepeat = () => useLive(repeat);

const same = (now: Queue | null, id: number): now is Queue => now?.id === id;

/** More like the last of them, so the music goes on. */
function followOn({ id, songs, at }: Queue) {
  if (at + 1 < songs.length || repeat.get() !== 'off') return;
  radioOf(songs[at])
    .then((more) => addSongs(id, more))
    .catch((error) => console.warn('youtube music radio', error));
}

function play(next: Queue) {
  queue.set(next);
  const song = next.songs[next.at];
  playSong(`https://www.youtube.com/watch?v=${song.id}`, song.title);
  followOn(next);
}

function shuffled<T>(items: T[]): T[] {
  const all = [...items];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

/** Plays `songs` from one of them on, or in any order. Its id lines up more. */
export function playSongs(
  songs: MusicItem[],
  at: number | 'shuffle' = 0
): number | undefined {
  const only = songs.filter((song) => song.kind === 'song');
  if (!only.length) return undefined;
  failed = 0;
  const id = ++queues;
  if (at === 'shuffle')
    play({ id, songs: shuffled(only), at: 0, unshuffled: only });
  else play({ id, songs: only, at: Math.max(0, only.indexOf(songs[at])) });
  return id;
}

/** Lines more up behind those of `id`, unless something else took over. */
export function addSongs(id: number, more: MusicItem[]): boolean {
  const now = queue.get();
  if (!same(now, id)) return false;
  const known = new Set(now.songs.flatMap((song) => [song.id, song.from]));
  const fresh = more.filter(
    (song) => song.kind === 'song' && !known.has(song.id) && known.add(song.id)
  );
  if (!fresh.length) return true;
  const { unshuffled } = now;
  queue.set({
    ...now,
    songs: [...now.songs, ...(unshuffled ? shuffled(fresh) : fresh)],
    unshuffled: unshuffled && [...unshuffled, ...fresh],
  });
  return true;
}

/** Puts the song itself in the place of the clip, or name, it was listed as. */
export function swapSong(id: string, song: MusicItem): void {
  const now = queue.get();
  const playing = now?.songs[now.at];
  if (!now || !playing) return;
  const current = playing.id === id ? song : playing;
  const put = (songs: MusicItem[]) => {
    const all = songs.map((other) => (other.id === id ? song : other));
    // Listed both as a clip and as itself, it plays once.
    const kept = all.find((other) => other === current && other.id === song.id);
    return all.filter(
      (other, i) =>
        other.id !== song.id ||
        (kept
          ? other === kept
          : all.findIndex(({ id }) => id === song.id) === i)
    );
  };
  const songs = put(now.songs);
  queue.set({
    ...now,
    songs,
    at: Math.max(0, songs.indexOf(current)),
    unshuffled: now.unshuffled && put(now.unshuffled),
  });
}

/** Puts a song after the one that plays, or behind them all. */
export function lineUp(song: MusicItem, where: 'next' | 'last'): void {
  const now = queue.get();
  if (!now) return void playSongs([song]);
  const playing = now.songs[now.at];
  if (song.id === playing.id) return;
  const songs = now.songs.filter((other) => other.id !== song.id);
  const at = songs.indexOf(playing);
  songs.splice(where === 'next' ? at + 1 : songs.length, 0, song);
  queue.set({
    ...now,
    songs,
    at,
    unshuffled: now.unshuffled && [
      ...now.unshuffled.filter((other) => other.id !== song.id),
      song,
    ],
  });
}

/** Lines up several, in their order. */
export function lineUpAll(songs: MusicItem[], where: 'next' | 'last'): void {
  const only = songs.filter((song) => song.kind === 'song');
  if (!queue.get()) return void playSongs(only);
  for (const song of where === 'next' ? [...only].reverse() : only)
    lineUp(song, where);
}

export function dropSong(id: string): void {
  const now = queue.get();
  const playing = now?.songs[now.at];
  if (!now || !playing || playing.id === id) return;
  const without = (songs: MusicItem[]) => songs.filter((s) => s.id !== id);
  const songs = without(now.songs);
  queue.set({
    ...now,
    songs,
    at: songs.indexOf(playing),
    unshuffled: now.unshuffled && without(now.unshuffled),
  });
}

/** Moves a song among those still to come. */
export function shiftSong(id: string, by: 1 | -1): void {
  const now = queue.get();
  const from = now?.songs.findIndex((song) => song.id === id) ?? -1;
  if (!now || from <= now.at || from + by <= now.at) return;
  const songs = [...now.songs];
  const [song] = songs.splice(from, 1);
  songs.splice(from + by, 0, song);
  queue.set({ ...now, songs });
}

/** Stops once the song that plays is over. */
const lastSong = createLive(false);
export const useLastSong = () => useLive(lastSong);
export const setLastSong = (on: boolean) => lastSong.set(on);

export function toggleShuffle(): void {
  const now = queue.get();
  if (!now) return;
  const playing = now.songs[now.at];
  if (now.unshuffled) {
    const songs = now.unshuffled;
    queue.set({ id: now.id, songs, at: songs.indexOf(playing) });
    return;
  }
  const rest = now.songs.filter((song) => song !== playing);
  queue.set({
    id: now.id,
    songs: [playing, ...shuffled(rest)],
    at: 0,
    unshuffled: now.songs,
  });
}

export function nextRepeat(): void {
  const order: Repeat[] = ['off', 'all', 'one'];
  repeat.set(order[(order.indexOf(repeat.get()) + 1) % order.length]);
}

export function moveTo(at: number): void {
  const now = queue.get();
  if (now?.songs[at]) play({ ...now, at });
}

/** Where a press of next goes: round again where that is asked for. */
export function step(by: 1 | -1): void {
  const now = queue.get();
  if (!now) return;
  const at = now.at + by;
  if (now.songs[at]) moveTo(at);
  else if (repeat.get() !== 'off') moveTo(by === 1 ? 0 : now.songs.length - 1);
}

export function stopMusic(): void {
  lastSong.set(false);
  queue.set(null);
  closePlayback();
}

/** What a song that ended, or never started, does. */
export function songOver(didFail: boolean): void {
  const now = queue.get();
  failed = didFail ? failed + 1 : 0;
  if (!now || failed >= MOST_FAILED || (lastSong.get() && !didFail))
    return stopMusic();
  if (!didFail && repeat.get() === 'one') return moveTo(now.at);
  if (now.at + 1 < now.songs.length) return moveTo(now.at + 1);
  if (repeat.get() === 'all') return moveTo(0);
  stopMusic();
}
