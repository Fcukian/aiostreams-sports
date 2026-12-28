/* eslint-disable lingui/no-unlocalized-strings -- names and scores to read */
import { describe, expect, it } from 'vitest';
import { holdBack, type Held } from './hold-back';
import { playedShare } from './played';
import { soonest, upTo } from './soonest';
import { scored, type Scores } from './scoring';
import type { SportsGame } from '@aiostreams/core';

const same = (a: string, b: string) => a === b;
describe('holding scores back', () => {
  it('shows each change once it is old enough, and in order', () => {
    const store: Held<string> = new Map();
    const at = (now: number, value: string) =>
      holdBack(store, 'g', value, same, 30, now);
    expect(at(0, '0-0').value).toBe('0-0');
    expect(at(10, '1-0')).toEqual({ value: '0-0', next: 40 });
    expect(at(20, '1-1').value).toBe('0-0');
    expect(at(41, '1-1')).toEqual({ value: '1-0', next: 50 });
    expect(at(60, '1-1')).toEqual({ value: '1-1' });
  });
  it('is off at none', () => {
    expect(holdBack(new Map(), 'g', 'x', same, 0, 5)).toEqual({ value: 'x' });
  });
});

const game = (home: string, away: string, state: SportsGame['state'] = 'in') =>
  ({
    id: 'g',
    league: 'soccer/eng.1',
    start: 0,
    state,
    networks: [],
    home: { id: 'soccer:1', name: 'A', shortName: 'A', score: home },
    away: { id: 'soccer:2', name: 'B', shortName: 'B', score: away },
  }) as SportsGame;
describe('scoring', () => {
  it('tells of a score and the end once, and of nothing on opening', () => {
    const seen: Scores = new Map();
    const next = (g: SportsGame) =>
      scored(seen, [g]).map((a) => `${a.kind}:${a.side ?? ''}`);
    expect(next(game('1', '0'))).toEqual([]);
    expect(next(game('2', '0'))).toEqual(['score:home']);
    expect(next(game('2', '0'))).toEqual([]);
    // One taken back isn't a goal.
    expect(next(game('1', '0'))).toEqual([]);
    expect(next(game('1', '1', 'post'))).toEqual(['end:']);
    expect(next(game('1', '1', 'post'))).toEqual([]);
  });
});

describe("home's games", () => {
  const H = 3_600_000;
  const at = (id: string, hours: number, state = 'pre') =>
    ({ ...game('0', '0'), id, state, start: hours * H }) as SportsGame;
  const ids = (games: SportsGame[]) => soonest(games, 0).map((g) => g.id);
  it('has what is on first, then all that is to come, and nothing over or off', () => {
    expect(
      ids([
        at('late', 40),
        at('soon', 2),
        at('on', -1, 'in'),
        at('over', -3, 'post'),
        at('far', 60),
        at('soon', 2),
        { ...at('off', 3), off: true },
      ])
    ).toEqual(['on', 'soon', 'late', 'far']);
  });
});

describe("a league's row", () => {
  it('has so many to come, and what is over without counting it', () => {
    const list = ['post', 'post', 'in', 'pre', 'pre', 'pre'].map(
      (state, i) => ({ id: String(i), state, off: i === 3 }) as SportsGame
    );
    expect(upTo(list, 2).map((g) => g.id)).toEqual(['0', '1', '2', '4']);
  });
});

describe('how far a game is', () => {
  const share = (detail: string, league = 'eng.1') =>
    playedShare({ state: 'in', detail, league });
  it('goes by its minute, where the feed has one', () => {
    expect(share("45'")).toBe(0.5);
    expect(share("90'+4'")).toBe(1);
    expect(share("40'", 'rugby-1')).toBe(0.5);
    expect(share('HT')).toBe(0.5);
    expect(share('Q3 4:12')).toBeUndefined();
  });
});
