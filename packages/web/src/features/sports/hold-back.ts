/*
 * An IPTV stream runs behind the scores, so a goal could show here before it is
 * seen. What is live waits this long, so the two come together.
 */

interface Snap<T> {
  at: number;
  value: T;
}
export type Held<T> = Map<string, Snap<T>[]>;

/** The newest `value` seen at least `delayMs` ago, and when the one after it is due. The first shows at once. */
export function holdBack<T>(
  store: Held<T>,
  key: string,
  value: T,
  same: (a: T, b: T) => boolean,
  delayMs: number,
  now: number
): { value: T; next?: number } {
  if (delayMs <= 0) {
    store.delete(key);
    return { value };
  }
  let snaps = store.get(key) ?? [];
  const last = snaps.at(-1);
  if (!last) snaps = [{ at: now, value }];
  else if (!same(last.value, value)) snaps = [...snaps, { at: now, value }];
  while (snaps.length > 1 && snaps[1].at <= now - delayMs)
    snaps = snaps.slice(1);
  store.set(key, snaps);
  return {
    // Nothing waiting: the newest object, whose other parts may have moved on.
    value: snaps.length === 1 ? value : snaps[0].value,
    ...(snaps.length > 1 && { next: snaps[1].at + delayMs }),
  };
}
