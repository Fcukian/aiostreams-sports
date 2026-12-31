import type { TubeItem } from './parse';

/** Posted within the day, as YouTube words it. */
const HOURS = /\b\d+\s*(s|sec|min|h|hr|hour|second|minute)s?\.? ago\b/i;

export const isNew = (item: TubeItem): boolean =>
  item.kind === 'video' &&
  !item.live &&
  !item.watched &&
  item.lines.some((line) => HOURS.test(line));

/** Whose newest nobody here has watched, by the names on their cards. */
export const channelsWithNew = (
  items: TubeItem[],
  seen: (id: string) => boolean
): Set<string> =>
  new Set(
    items
      .filter((item) => isNew(item) && !seen(item.id))
      .map((item) => item.lines[0])
  );
