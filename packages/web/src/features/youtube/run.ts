import type { TubeItem } from './parse';

/*
 * The videos played one after another since one was opened, and the playlist
 * they are from, for as long as the app is open.
 */

let listed: TubeItem[] = [];
let played: TubeItem[] = [];

export function begin(item: TubeItem, list: TubeItem[] = []): void {
  listed = list.filter((i) => i.kind === 'video');
  played = [item];
}

/** One opened or moved on to, as its card had it. */
export const known = (id: string) =>
  played.find((i) => i.id === id) ?? listed.find((i) => i.id === id);

/** What follows in the playlist, else the first suggestion not yet played. */
export function after(id: string, suggested: TubeItem[]): TubeItem | undefined {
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
