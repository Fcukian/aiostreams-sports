import type { SportsGame } from '@aiostreams/core';

/** What is on, then everything still to come, the soonest first. */
export function soonest(games: SportsGame[], now: number): SportsGame[] {
  const seen = new Set<string>();
  return games
    .filter(
      (g) =>
        !g.off &&
        // One whose start just passed is about to be told as on.
        (g.state === 'in' ||
          (g.state === 'pre' && g.start > now - 3_600_000)) &&
        !seen.has(g.id) &&
        !!seen.add(g.id)
    )
    .sort(
      (a, b) =>
        Number(b.state === 'in') - Number(a.state === 'in') || a.start - b.start
    );
}

/** Up to so many that are on or to come, with those already over before them. */
export function upTo(games: SportsGame[], most: number): SportsGame[] {
  let ahead = 0;
  return games.filter((g) => g.state === 'post' || (!g.off && ahead++ < most));
}
