import { describe, expect, it, vi } from 'vitest';
import type { SportsChannel } from './channels.js';
import { findReplays } from './shows.js';
import type { SportsGame } from './types.js';
import { clipKind } from './videos.js';

vi.mock('../livetv.js', () => ({
  caughtUp: (
    meta: { behaviorHints?: { catchupDays?: number } },
    start: number,
    now: number
  ) => start >= now - (meta.behaviorHints?.catchupDays ?? 0) * 86_400_000,
}));

const HOUR = 3_600_000;
const KO = Date.UTC(2026, 11, 26, 15);
const NOW = KO + 20 * HOUR;
const side = (id: string, name: string) => ({
  id: `soccer:${id}`,
  name,
  shortName: name,
});
const game = (league = 'soccer/eng.1'): SportsGame =>
  ({
    id: `${league}:1`,
    league,
    start: KO,
    state: 'post',
    networks: [],
    home: side('1', 'Aston Villa'),
    away: side('2', 'Leeds United'),
  }) as unknown as SportsGame;
const channel = (
  name: string,
  shows: [string, number, number][],
  days = 7
): SportsChannel =>
  ({
    name,
    listed: {
      number: '1',
      meta: {
        type: 'tv',
        id: name,
        name,
        behaviorHints: { catchupDays: days },
      },
    },
    programmes: shows.map(([title, from, hours]) => ({
      title,
      overview: '',
      start: KO + from * HOUR,
      end: KO + (from + hours) * HOUR,
    })),
  }) as unknown as SportsChannel;
const titles = (list: { programme: { title: string } }[]) =>
  list.map((r) => r.programme.title);

describe('finished games on the user’s channels', () => {
  const bbc = channel('UK: BBC One FHD', [
    ['Match of the Day', -8, 1.5],
    ['Match of the Day', 7.5, 1.5],
    ['Match of the Day Top 10', 9, 0.5],
    ['Match of the Day', 17, 1.5],
  ]);
  it('finds the show after the game, not the one before', () => {
    const { shows } = findReplays(game(), [bbc], NOW);
    expect(shows.map((s) => s.programme.start)).toEqual([
      KO + 7.5 * HOUR,
      KO + 17 * HOUR,
    ]);
  });
  it('needs a channel that keeps it, and leaves other leagues to their own', () => {
    const live = channel('UK: BBC One HD', [['Match of the Day', 7.5, 1.5]], 0);
    expect(findReplays(game(), [live], NOW).shows).toEqual([]);
    const itv = channel('UK: ITV1 HD', [
      ['English Football League Highlights', 8, 1.3],
    ]);
    const both = findReplays(game('soccer/eng.2'), [bbc, itv], NOW);
    expect(titles(both.shows)).toEqual(['English Football League Highlights']);
  });
  it('says when the show is still to come', () => {
    const { shows, next } = findReplays(game(), [bbc], KO + 3 * HOUR);
    expect(shows).toEqual([]);
    expect(next?.programme.start).toBe(KO + 7.5 * HOUR);
  });
  it('finds the whole match, live or shown again', () => {
    const sky = channel('UK: Sky Sports Main Event FHD', [
      ['Live: Aston Villa v Leeds United', -0.5, 3],
      ['Sky Sports News', 3, 1],
    ]);
    const { matches } = findReplays(game(), [sky, bbc], NOW);
    expect(titles(matches)).toEqual(['Live: Aston Villa v Leeds United']);
  });
  it('tells a run through the game from a moment of it', () => {
    expect(clipKind('Aston Villa 2-0 Leeds | Premier League Highlights')).toBe(
      'highlights'
    );
    expect(clipKind('McGinn SCREAMER against Leeds!')).toBe('clip');
  });
});
