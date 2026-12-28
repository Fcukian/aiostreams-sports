import type { SportsGame } from '@aiostreams/core';

/** How much of a game with a running minute is behind it. */
export function playedShare({
  state,
  detail,
  league,
}: Pick<SportsGame, 'state' | 'detail' | 'league'>): number | undefined {
  if (state !== 'in' || !detail) return undefined;
  if (/^(ht|half)/i.test(detail)) return 0.5;
  const minute = /^(\d{1,3})(?:'|\u2032|\u2019|\s*\+)/.exec(detail)?.[1];
  if (!minute) return undefined;
  return Math.min(1, Number(minute) / (/rugby/i.test(league) ? 80 : 90));
}
