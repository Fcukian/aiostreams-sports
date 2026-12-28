/* eslint-disable lingui/no-unlocalized-strings -- names and scores to read */
import { describe, expect, it } from 'vitest';
import { isShowing } from './on-programme';

const HOUR = 3_600_000;
const start = Date.parse('2026-12-28T15:00:00Z');
const side = (name: string, shortName = name) => ({
  id: name,
  name,
  shortName,
});
const game = {
  start,
  home: side('Arsenal'),
  away: side('Manchester United', 'Man United'),
};
const programme = (Name: string, from: number, to: number) => ({
  Id: 'p',
  Name,
  StartDate: new Date(from).toISOString(),
  EndDate: new Date(to).toISOString(),
});
const now = start + HOUR / 2;
const on = (name: string, from = start - HOUR / 2, to = start + 2 * HOUR) =>
  isShowing(game, 'c', programme(name, from, to), undefined, now);

describe('isShowing', () => {
  it('goes by the channel found for the game', () => {
    const shown = programme('Super Sunday', start - HOUR, start + 2 * HOUR);
    const at = (kind: 'showing' | 'maybe', id: string) =>
      isShowing(game, 'c', shown, [{ kind, channel: { Id: id } }], now);
    expect(at('showing', 'c')).toBe(true);
    expect(at('maybe', 'c')).toBe(false);
    expect(at('showing', 'other')).toBe(false);
  });

  it('goes by both names in the title', () => {
    expect(on('Live: Arsenal v Man United')).toBe(true);
    expect(on('Premier League: Arsenal v Manchester United')).toBe(true);
    expect(on('Arsenal v Chelsea')).toBe(false);
  });

  it('leaves out what is not on now or began long before', () => {
    expect(on('Arsenal v Man United', start + HOUR)).toBe(false);
    expect(on('Arsenal v Man United', start - 5 * HOUR)).toBe(false);
  });
});
