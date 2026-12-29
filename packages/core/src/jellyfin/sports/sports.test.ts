import { couldBeGame, likeliest } from './likeliest.js';
import type { ListedChannel } from '../livetv.js';
import { describe, expect, it } from 'vitest';
import { feedDates, parseGames } from './parse.js';
import { matchGame, networkName } from './match.js';
import type { SportsGame } from './types.js';

const KO = Date.parse('2026-12-26T15:00:00Z');
const H = 3_600_000;
const team = (id: string, name: string, short = name) => ({
  id: `soccer:${id}`,
  name,
  shortName: short,
});
const game = (over: Partial<SportsGame> = {}): SportsGame => ({
  id: 'g',
  league: 'soccer/eng.1',
  start: KO,
  state: 'pre',
  home: team('360', 'Manchester United', 'Man United'),
  away: team('361', 'Newcastle United', 'Newcastle'),
  networks: [],
  ...over,
});
const channel = (name: string, title?: string, overview?: string, at = KO) => ({
  name,
  programmes: title
    ? [{ title, overview, start: at - H / 2, end: at + 2 * H }]
    : [],
});
const kinds = (g: SportsGame, ...channels: ReturnType<typeof channel>[]) =>
  matchGame(g, channels).map((m) => `${m.channel.name}:${m.kind}`);

describe('matching games to channels', () => {
  it('finds a game by its usual spellings', () => {
    for (const title of [
      'Live: Man Utd v Newcastle',
      'Premier League: Manchester United vs Newcastle United',
      'Man United - Newcastle Utd'.replace('Utd', ''),
    ])
      expect(kinds(game(), channel('Sky', title))).toEqual(['Sky:showing']);
  });
  it('reads sides from the description', () => {
    expect(
      kinds(
        game(),
        channel(
          'TNT',
          'Live Premier League',
          'Manchester United host Newcastle.'
        )
      )
    ).toEqual(['TNT:showing']);
  });
  it('is unsure of a league alone, and drops it once a channel names the game', () => {
    const vague = channel('A', 'Live Premier League Football');
    expect(kinds(game(), vague)).toEqual(['A:maybe']);
    expect(kinds(game(), vague, channel('B', 'Man Utd v Newcastle'))).toEqual([
      'B:showing',
    ]);
  });
  it('leaves out highlights, women, youth and other times', () => {
    expect(
      kinds(
        game(),
        channel('A', 'Man Utd v Newcastle Highlights'),
        channel('B', 'WSL: Man Utd Women v Newcastle Women'),
        channel('C', 'U21: Man Utd v Newcastle'),
        channel('D', 'Man Utd v Newcastle', undefined, KO + 6 * H),
        channel('E', 'Man Utd v Newcastle', undefined, KO - 6 * H)
      )
    ).toEqual([]);
  });
  it('takes no shared word for a club', () => {
    expect(
      kinds(game(), channel('A', 'Leeds United v Sheffield United'))
    ).toEqual([]);
    const inter = game({
      league: 'soccer/ita.1',
      home: team('110', 'Internazionale'),
      away: team('103', 'AC Milan', 'Milan'),
    });
    expect(kinds(inter, channel('A', 'MLS: Inter Miami v Atlanta'))).toEqual(
      []
    );
    expect(kinds(inter, channel('A', 'Inter v Milan'))).toEqual(['A:showing']);
    const milan = game({
      league: 'soccer/ita.1',
      home: team('103', 'AC Milan', 'Milan'),
      away: team('104', 'AS Roma', 'Roma'),
    });
    expect(kinds(milan, channel('A', 'Inter Milan v Roma'))).not.toEqual([
      'A:showing',
    ]);
  });
  it('reads event channels by name', () => {
    expect(
      kinds(
        game(),
        channel('EPL 03: Man Utd vs Newcastle SD'),
        channel('EPL 03: Man Utd vs Newcastle 4K')
      )
    ).toEqual([
      'EPL 03: Man Utd vs Newcastle SD:showing',
      'EPL 03: Man Utd vs Newcastle 4K:showing',
    ]);
  });
  it('tells a race from its other sessions', () => {
    const race = game({
      league: 'racing/f1',
      home: undefined,
      away: undefined,
      title: 'British Grand Prix: Race',
    });
    expect(kinds(race, channel('F1', 'Live: British GP - Race'))).toEqual([
      'F1:showing',
    ]);
    expect(kinds(race, channel('F1', 'Live F1: Qualifying'))).toEqual([
      'F1:maybe',
    ]);
  });
  it('strips country and quality from a channel name', () => {
    expect(networkName('UK: TNT Sports 1 FHD')).toBe('tnt sports 1');
  });
});

describe('the feed', () => {
  const event = (state: string, name = 'STATUS') => ({
    events: [
      {
        id: '1',
        date: '2026-12-26T15:00Z',
        name: 'Newcastle United at Manchester United',
        competitions: [
          {
            status: {
              type: {
                state,
                name,
                shortDetail: "67'",
                description: 'Postponed',
              },
            },
            competitors: [
              {
                homeAway: 'home',
                score: '2',
                team: {
                  id: '360',
                  displayName: 'Manchester United',
                  color: 'da020e',
                },
              },
              {
                homeAway: 'away',
                score: '1',
                team: { id: '361', displayName: 'Newcastle United' },
              },
            ],
          },
        ],
      },
    ],
  });
  it('gives scores only once begun', () => {
    const [live] = parseGames('soccer/eng.1', event('in'));
    expect(live).toMatchObject({
      state: 'in',
      detail: "67'",
      start: KO,
      home: { score: '2', color: '#da020e' },
    });
    const [later] = parseGames('soccer/eng.1', event('pre'));
    expect(later.home?.score).toBeUndefined();
  });
  it('marks a postponed game off', () => {
    const [off] = parseGames('soccer/eng.1', event('post', 'STATUS_POSTPONED'));
    expect(off).toMatchObject({ off: true, detail: 'Postponed' });
    expect(off.home?.score).toBeUndefined();
  });
  it('survives an answer it does not know', () => {
    expect(parseGames('soccer/eng.1', null)).toEqual([]);
    expect(parseGames('soccer/eng.1', { events: [{}] })).toEqual([]);
  });
  it('reads a day either side', () => {
    expect(feedDates(KO, KO + 1, KO)).toEqual(['20261226']);
    // A day here begins in the evening of the one before there.
    const midnight = Date.parse('2026-12-26T00:00:00Z');
    expect(feedDates(midnight, midnight + 24 * H, KO)).toEqual([
      '20261225',
      '20261226',
    ]);
    // A week crosses into the next month, and is never asked for as a range.
    expect(feedDates(midnight - 24 * H, midnight + 7 * 24 * H, KO)).toEqual([
      '20261225',
      '20261226',
      '20261227',
      '202612',
      '202701',
    ]);
  });
});

describe('choosing the channels to read', () => {
  const listed = (name: string) =>
    ({ meta: { type: 'tv', id: name, name } }) as ListedChannel;
  it('keeps what could be a game, whatever its title says', () => {
    const of = (title: string, minutes: number) =>
      couldBeGame({ start: 0, end: minutes * 60_000, title });
    expect(of('Premier League', 150)).toBe(true);
    expect(of('Everton vs Man City', 30)).toBe(true);
    expect(of('News', 30)).toBe(false);
  });
  it('takes a sports brand whose name alone says nothing', () => {
    const all = ['UK: Dave', 'MY: Astro', 'MY: Astro Football', 'CA: Kids'].map(
      listed
    );
    expect(
      likeliest(all, [listed('CA: Kids')], 3).map((c) => c.meta.name)
    ).toEqual(['MY: Astro Football', 'MY: Astro', 'CA: Kids']);
  });
});
