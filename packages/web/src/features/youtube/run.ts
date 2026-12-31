import { createLive, useLive } from '../../lib/live-value';
import type { TubeItem } from './parse';

/*
 * The videos played one after another since one was opened, and the playlist
 * they are from, for as long as the app is open.
 */

let listed: TubeItem[] = [];
let played: TubeItem[] = [];
/** Asked to play before anything else does. */
const queued = createLive<TubeItem[]>([]);
export const useQueued = () => useLive(queued);

export function lineUp(item: TubeItem, where: 'next' | 'last'): void {
  const rest = queued.get().filter((i) => i.id !== item.id);
  queued.set(where === 'next' ? [item, ...rest] : [...rest, item]);
}

export const unqueue = (id: string): void =>
  queued.set(queued.get().filter((i) => i.id !== id));

export function begin(item: TubeItem, list: TubeItem[] = []): void {
  listed = list.filter((i) => i.kind === 'video');
  played = [item];
  unqueue(item.id);
}

/** The rest of the playlist one was opened from, once all of it is known. */
export function grow(from: string, list: TubeItem[]): void {
  if (played[0]?.id === from && listed.length < list.length) listed = list;
}

/** One opened or moved on to, as its card had it. */
export const known = (id: string) =>
  played.find((i) => i.id === id) ?? listed.find((i) => i.id === id);

/** The rest of the playlist one was opened from. */
export const restOf = (id: string): TubeItem[] => {
  const place = listed.findIndex((i) => i.id === id);
  return place < 0 ? [] : listed.slice(place + 1);
};

/** What was queued, then the playlist, else the first suggestion not yet played. */
export function after(id: string, suggested: TubeItem[]): TubeItem | undefined {
  const first = queued.get().find((i) => i.id !== id);
  if (first) return first;
  const place = listed.findIndex((i) => i.id === id);
  if (place >= 0 && listed[place + 1]) return listed[place + 1];
  // Gone back to an earlier one, what followed it then follows it now.
  const was = played.findIndex((i) => i.id === id);
  if (was >= 0 && played[was + 1]) return played[was + 1];
  return suggested.find(
    (i) => i.id !== id && !played.some((p) => p.id === i.id)
  );
}

export function before(id: string): TubeItem | undefined {
  const place = listed.findIndex((i) => i.id === id);
  if (place > 0) return listed[place - 1];
  const was = played.findIndex((i) => i.id === id);
  return was > 0 ? played[was - 1] : undefined;
}

export function moveTo(item: TubeItem, from: string): void {
  unqueue(item.id);
  if (played.some((p) => p.id === item.id)) return;
  const at = played.findIndex((p) => p.id === from);
  // From a playlist's start back is before all that played.
  if (listed.findIndex((i) => i.id === item.id) >= 0 && at === 0) {
    const [now, then] = [item.id, from].map((id) =>
      listed.findIndex((i) => i.id === id)
    );
    if (now < then) return void played.unshift(item);
  }
  played.push(item);
}
