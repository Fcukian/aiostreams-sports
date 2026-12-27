import { z } from 'zod';
import type { WatchScope } from '../../watch-state/types.js';
import { userDoc } from '../user-doc.js';
import type { SportsGame } from './types.js';

/*
 * Channels the user put right by hand: this one shows a game, a team's games or
 * a league's, or it doesn't show this one.
 */

const Key = z.string().min(1).max(500);
const PicksSchema = z.object({
  games: z
    .record(z.string(), z.object({ channel: Key, start: z.number() }))
    .default({}),
  teams: z.record(z.string(), Key).default({}),
  leagues: z.record(z.string(), Key).default({}),
  /** Channels that aren't showing a game, by game. */
  not: z
    .record(z.string(), z.object({ channels: z.array(Key), start: z.number() }))
    .default({}),
});
export type SportsPicks = z.infer<typeof PicksSchema>;

export const PickEditSchema = z.object({
  /** What it is for: a game's id, a team's or a league's. */
  for: z.enum(['game', 'team', 'league', 'not']),
  id: z.string().min(1).max(200),
  /** `<type>|<id>`, or null to go back to finding it. */
  channel: Key.nullable(),
  start: z.number().default(0),
});
export type PickEdit = z.infer<typeof PickEditSchema>;

/** A game's own picks are of no use once it is long over. */
const KEEP_MS = 14 * 24 * 3_600_000;
const MOST = 300;

const without = <T>(record: Record<string, T>, id: string) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));
const recent = <T extends { start: number }>(
  record: Record<string, T>,
  now: number
) =>
  Object.fromEntries(
    Object.entries(record)
      .filter(([, { start }]) => now - start < KEEP_MS)
      .slice(-MOST)
  );

export function applyPick(
  picks: SportsPicks,
  { for: kind, id, channel, start }: PickEdit,
  now = Date.now()
): SportsPicks {
  const next = {
    ...picks,
    games: recent(picks.games, now),
    not: recent(picks.not, now),
  };
  if (kind === 'game') {
    next.games = without(next.games, id);
    if (channel) next.games[id] = { channel, start };
    // Picked after all.
    if (channel && next.not[id])
      next.not[id] = {
        start,
        channels: next.not[id].channels.filter((c) => c !== channel),
      };
  } else if (kind === 'not') {
    const was = next.not[id]?.channels ?? [];
    next.not = without(next.not, id);
    if (channel)
      next.not[id] = { start, channels: [...new Set([...was, channel])] };
    if (next.games[id]?.channel === channel)
      next.games = without(next.games, id);
  } else {
    const list = kind === 'team' ? 'teams' : 'leagues';
    next[list] = without(next[list], id);
    if (channel) next[list][id] = channel;
  }
  return next;
}

const picksOf = userDoc<SportsPicks>(
  'aiostreams:sports-picks',
  (stored) => PicksSchema.safeParse(stored ?? {}).data ?? PicksSchema.parse({})
);
export const sportsPicks = picksOf.get;

export const editSportsPicks = (scope: WatchScope, edit: PickEdit) =>
  picksOf.edit(scope, (picks) => applyPick(picks, edit));

/** The channels picked for a game, the closest pick first. */
export function pickedFor(picks: SportsPicks, game: SportsGame): string[] {
  return [
    ...new Set(
      [
        picks.games[game.id]?.channel,
        game.home && picks.teams[game.home.id],
        game.away && picks.teams[game.away.id],
        picks.leagues[game.league],
      ].filter((key): key is string => !!key)
    ),
  ];
}
