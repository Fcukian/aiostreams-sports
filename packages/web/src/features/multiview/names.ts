import { gameTitle, type SportsGame } from '@/features/sports/sports';

/** Short enough for a small screen's width. */
export const shortTitle = (game: SportsGame): string =>
  game.home && game.away
    ? `${game.home.shortName} v ${game.away.shortName}`
    : gameTitle(game);
