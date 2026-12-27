import type { SportsGame } from '@aiostreams/core';

export interface ScoreAlert {
  game: SportsGame;
  kind: 'score' | 'end';
  /** Who scored. */
  side?: 'home' | 'away';
}
export type Scores = Map<
  string,
  { home: number; away: number; state: SportsGame['state'] }
>;

/** What changed in the games since they were last seen, which is noted for next time. */
export function scored(seen: Scores, games: SportsGame[]): ScoreAlert[] {
  return games.flatMap((game): ScoreAlert[] => {
    if (!game.home || !game.away || game.off) return [];
    const now = {
      home: Number(game.home.score ?? 0) || 0,
      away: Number(game.away.score ?? 0) || 0,
      state: game.state,
    };
    const was = seen.get(game.id);
    seen.set(game.id, now);
    if (!was || was.state === 'post') return [];
    if (now.state === 'post') return [{ game, kind: 'end' }];
    if (now.state !== 'in') return [];
    return (['home', 'away'] as const)
      .filter((side) => now[side] > was[side])
      .map((side) => ({ game, kind: 'score', side }));
  });
}
