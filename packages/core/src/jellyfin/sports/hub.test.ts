import { describe, expect, it, vi } from 'vitest';
import { parseDetails } from './details.js';
import { cleanTitle, guideGames } from './guide-games.js';
import { parseLogo } from './parse.js';
import { parseTable } from './tables.js';
import { bestVideos, clipFits, parseNews, parseUploads } from './videos.js';
import type { SportsGame } from './types.js';

vi.mock('../../utils/cache.js', () => ({ Cache: {} }));
vi.mock('../../db/repositories/jellyfin.js', () => ({
  JellyfinRepository: {},
}));

const KO = Date.parse('2026-12-26T15:00:00Z');
const H = 3_600_000;
const game: SportsGame = {
  id: 'soccer/eng.1:1',
  league: 'soccer/eng.1',
  start: KO,
  state: 'post',
  home: { id: 'soccer:359', name: 'Arsenal', shortName: 'Arsenal' },
  away: { id: 'soccer:363', name: 'Chelsea', shortName: 'Chelsea' },
  networks: [],
};
const stat = (name: string, displayValue: string) => ({ name, displayValue });

describe("a game's page", () => {
  const details = parseDetails(game, {
    boxscore: {
      teams: [
        {
          homeAway: 'away',
          team: { id: '363' },
          statistics: [
            stat('possessionPct', '41.2'),
            stat('totalShots', '7'),
            stat('wonCorners', '2'),
            stat('saves', '5'),
          ],
        },
        {
          homeAway: 'home',
          team: { id: '359' },
          statistics: [
            stat('possessionPct', '58.8'),
            stat('totalShots', '15'),
            stat('wonCorners', '8'),
            stat('saves', '1'),
          ],
        },
      ],
      form: [
        {
          team: { id: '359' },
          events: [
            { gameResult: 'W' },
            { gameResult: 'D' },
            { gameResult: 'L' },
          ],
        },
      ],
    },
    keyEvents: [
      {
        type: { type: 'goal---header', text: 'Goal - Header' },
        clock: { displayValue: "12'" },
        team: { id: '359' },
        scoringPlay: true,
        participants: [
          { athlete: { displayName: 'Saka' } },
          { athlete: { displayName: 'Rice' } },
        ],
      },
      {
        type: { type: 'halftime', text: 'Halftime' },
        clock: { displayValue: "45'" },
      },
      {
        type: { type: 'substitution', text: 'Substitution' },
        team: { id: '363' },
        text: 'Substitution, Chelsea. Palmer replaces Enzo.',
      },
      {
        type: { type: 'penalty---saved', text: 'Penalty - Saved' },
        team: { id: '363' },
      },
      {
        type: { type: 'red-card', text: 'Red Card' },
        team: { id: '363' },
        participants: [{ athlete: { displayName: 'James' } }],
      },
    ],
    headToHeadGames: [
      {
        team: { id: '359' },
        events: [
          {
            homeTeamId: '363',
            homeTeamScore: '1',
            awayTeamScore: '3',
            opponent: { id: '363' },
            gameDate: '2026-03-01T15:00Z',
          },
        ],
      },
    ],
    rosters: [
      {
        homeAway: 'home',
        formation: '4-3-3',
        roster: Array.from({ length: 12 }, (_, i) => ({
          starter: i < 11,
          jersey: `${i + 1}`,
          athlete: { displayName: `P${i + 1}` },
        })),
      },
    ],
    winprobability: [
      { homeWinPercentage: 0.4, tiePercentage: 0.3 },
      { homeWinPercentage: 0.7, tiePercentage: 0.2 },
    ],
    gameInfo: {
      venue: { fullName: 'Emirates Stadium', address: { city: 'London' } },
      attendance: 60_000,
      weather: { temperature: 50 },
    },
  });
  it('puts the home side first whatever the order it comes in', () => {
    expect(details.stats[0]).toMatchObject({
      label: 'Possessionpct',
      home: '58.8',
      away: '41.2',
      homeValue: 58.8,
    });
    expect(details.form).toEqual([{ side: 'home', results: ['L', 'D', 'W'] }]);
    expect(details.meetings[0].text).toBe('Chelsea 1–3 Arsenal');
    expect(details.lineups[0]).toMatchObject({
      side: 'home',
      formation: '4-3-3',
    });
    expect(details.lineups[0].starters).toHaveLength(11);
  });
  it('tells what happened', () => {
    expect(details.moments).toEqual([
      {
        kind: 'goal',
        clock: "12'",
        side: 'home',
        who: 'Saka',
        other: 'Rice',
        note: 'Header',
      },
      { kind: 'half', clock: "45'" },
      { kind: 'sub', side: 'away', who: 'Palmer', other: 'Enzo' },
      { kind: 'red', side: 'away', who: 'James' },
    ]);
    expect(details.chance!.home).toBeCloseTo(70);
    expect(details.chance!.away).toBeCloseTo(10);
    expect(details.info).toMatchObject({
      venue: 'Emirates Stadium',
      celsius: 10,
      attendance: 60_000,
    });
  });
  it('is empty, not broken, on anything else', () => {
    for (const body of [
      null,
      'x',
      [],
      { keyEvents: 3, boxscore: [], rosters: {} },
    ])
      expect(parseDetails(game, body)).toMatchObject({
        stats: [],
        moments: [],
        lineups: [],
        videos: [],
      });
  });
});

describe('tables', () => {
  const entry = (
    id: string,
    name: string,
    rank: number,
    points: string,
    note?: object
  ) => ({
    team: { id, displayName: name },
    note,
    stats: [
      { name: 'rank', value: rank, displayValue: `${rank}` },
      { name: 'gamesPlayed', displayValue: '18' },
      { name: 'wins', displayValue: '9' },
      { name: 'ties', displayValue: '1' },
      { name: 'losses', displayValue: '8' },
      { name: 'pointDifferential', displayValue: '+4' },
      { name: 'points', displayValue: points },
    ],
  });
  it("reads a league's in order, with what its places lead to", () => {
    const table = parseTable('soccer/eng.1', {
      children: [
        {
          name: 'Premier League',
          standings: {
            seasonDisplayName: '2026-27',
            entries: [
              entry('363', 'Chelsea', 2, '30'),
              entry('359', 'Arsenal', 1, '40', {
                description: 'Champions League',
                color: '#81D6AC',
              }),
            ],
          },
        },
      ],
    })!;
    expect(table.columns.map((c) => c.label)).toEqual([
      'P',
      'W',
      'D',
      'L',
      'GD',
      'Pts',
    ]);
    expect(
      table.groups[0].rows.map((r) => [r.place, r.name, r.values.points])
    ).toEqual([
      [1, 'Arsenal', '40'],
      [2, 'Chelsea', '30'],
    ]);
    expect(table.groups[0].rows[0]).toMatchObject({
      id: 'soccer:359',
      zone: { label: 'Champions League', color: '#81D6AC' },
    });
  });
  it('keeps divisions under their conference, and drivers alone', () => {
    const team = (id: string, seed: number) => ({
      team: { id, displayName: id },
      stats: [
        { name: 'playoffSeed', value: seed, displayValue: `${seed}` },
        { name: 'wins', displayValue: '9' },
        { name: 'losses', displayValue: '4' },
        { name: 'winPercent', displayValue: '.692' },
      ],
    });
    const nfl = parseTable('football/nfl', {
      children: [
        {
          name: 'AFC',
          children: [
            {
              name: 'AFC West',
              standings: { entries: [team('b', 5), team('a', 1)] },
            },
          ],
        },
      ],
    })!;
    expect(nfl.groups[0]).toMatchObject({ name: 'AFC West', parent: 'AFC' });
    expect(nfl.groups[0].rows.map((r) => [r.place, r.name])).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    const driver = {
      athlete: { id: '1', displayName: 'Norris' },
      stats: [
        { name: 'rank', value: 1, displayValue: '1' },
        { name: 'championshipPts', displayValue: '400' },
      ],
    };
    const f1 = parseTable('racing/f1', {
      children: [
        { name: 'Drivers', standings: { entries: [driver] } },
        { name: 'Makers', standings: { entries: [team('m', 1)] } },
      ],
    })!;
    expect(f1.groups).toHaveLength(1);
    expect(f1.groups[0].rows[0].values).toEqual({ points: '400' });
    expect(parseTable('soccer/eng.1', {})).toBeUndefined();
  });
});

describe('videos', () => {
  const upload = (id: string, title: string, link = 'watch?v=') =>
    `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><link rel="alternate" href="https://www.youtube.com/${link}${id}"/><published>2026-12-26T20:00:00+00:00</published></entry>`;
  const uploads = parseUploads(
    upload('aaaaaaaaaaa', 'Arsenal 2-1 Chelsea | Highlights &amp; goals') +
      upload('bbbbbbbbbbb', 'Arsenal v Chelsea', 'shorts/') +
      upload('ccccccccccc', 'Arsenal v Chelsea preview') +
      upload('ddddddddddd', 'Leeds v Everton | Highlights'),
    'Premier League'
  );
  it('takes an official channel’s highlights of the game alone', () => {
    expect(uploads.map((u) => u.id)).toEqual([
      'yt:aaaaaaaaaaa',
      'yt:ddddddddddd',
    ]);
    expect(uploads[0].title).toBe('Arsenal 2-1 Chelsea | Highlights & goals');
    expect(uploads.filter((u) => clipFits(game, u)).map((u) => u.id)).toEqual([
      'yt:aaaaaaaaaaa',
    ]);
    expect(clipFits({ ...game, start: KO - 30 * 24 * H }, uploads[0])).toBe(
      false
    );
  });
  it('orders whole games before single plays', () => {
    const video = (headline: string, coverageType = '') => ({
      id: headline,
      headline,
      tracking: { coverageType },
      links: { source: { href: `https://x/${headline}.mp4` } },
    });
    const news = parseNews({
      articles: [
        { video: video('Goal by Saka') },
        { videos: [video('A', 'Game Highlights'), video('Condensed game')] },
      ],
    });
    expect(bestVideos(news).map((v) => v.kind)).toEqual([
      'condensed',
      'highlights',
      'clip',
    ]);
  });
});

describe('sports found in the guide', () => {
  const channel = (name: string, title: string, overview = '', start = KO) => ({
    name,
    programmes: [{ title, overview, start, end: start + 3 * H }],
  });
  const find = (
    channels: ReturnType<typeof channel>[],
    leagues = ['guide/darts', 'guide/snooker', 'guide/rugby-league'],
    names: string[] = []
  ) => guideGames(channels, leagues, names, KO - 12 * H, KO + 12 * H, KO + H);
  it('lists a live session once, with each channel it is on', () => {
    const found = find([
      channel('UK: Sky Sports Darts', 'Live: World Darts Championship'),
      channel(
        'UK: Sky Sports Main Event',
        'Live World Darts Championship',
        '',
        KO + 60_000
      ),
      channel('UK: Sky Sports Mix', 'World Darts Championship Highlights'),
      channel(
        'UK: ITV4',
        'Darts: The Story of the 90s',
        'Live action from the past'
      ),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0].game).toMatchObject({
      league: 'guide/darts',
      title: 'World Darts Championship',
      state: 'in',
    });
    expect(found[0].hits).toHaveLength(2);
  });
  it('needs the guide to say it is live, and the right sport', () => {
    expect(find([channel('Dave', 'Snooker')])).toEqual([]);
    expect(
      find([channel('Fox', 'Live: Australian Volleyball Super League')])
    ).toEqual([]);
  });
  it('joins a session channels start at different times, and knows the two rugbys', () => {
    const cricket = guideGames(
      [
        channel('Sky Cricket', "Live: Women's 1st T20 - SA v IND"),
        channel('Sky Main', "Live: Women's 1st T20 - SA v IND", '', KO + H),
      ],
      ['guide/cricket'],
      [],
      KO - 12 * H,
      KO + 12 * H,
      KO + 9 * H
    );
    expect(cricket).toHaveLength(1);
    expect(cricket[0].hits).toHaveLength(2);
    expect(cricket[0].game).toMatchObject({ state: 'post', end: KO + 4 * H });
    const [cup] = find([
      channel('Premier', 'Live: European Rugby Challenge Cup'),
    ]);
    expect(cup.game.league).toBe('guide/rugby-union');
  });
  it('follows a name', () => {
    const [found] = find(
      [
        channel(
          'Sky',
          'Live: World Championship',
          'Luke Littler plays Michael van Gerwen'
        ),
      ],
      [],
      ['Luke Littler']
    );
    expect(found.game).toMatchObject({
      league: 'guide/names',
      title: 'World Championship',
    });
  });
  it('drops the marks guides put on titles', () => {
    expect(cleanTitle('LIVE: New: AEW Collision')).toBe('AEW Collision');
    expect(cleanTitle('AEW Collision (New)')).toBe('AEW Collision');
    expect(cleanTitle('New York Knicks')).toBe('New York Knicks');
    expect(cleanTitle('Live')).toBe('Live');
  });
});

describe('channels put right by hand', () => {
  it('puts the closest pick first and forgets old games', async () => {
    const { applyPick, pickedFor } = await import('./picks.js');
    let picks = {
      games: { old: { channel: 'tv|9', start: 0 } },
      teams: {},
      leagues: {},
      not: {},
    } as Parameters<typeof applyPick>[0];
    picks = applyPick(
      picks,
      { for: 'league', id: 'soccer/eng.1', channel: 'tv|1', start: 0 },
      KO
    );
    picks = applyPick(
      picks,
      { for: 'team', id: 'soccer:363', channel: 'tv|2', start: 0 },
      KO
    );
    picks = applyPick(
      picks,
      { for: 'game', id: game.id, channel: 'tv|3', start: KO },
      KO
    );
    expect(pickedFor(picks, game)).toEqual(['tv|3', 'tv|2', 'tv|1']);
    expect(picks.games.old).toBeUndefined();
    picks = applyPick(
      picks,
      { for: 'not', id: game.id, channel: 'tv|3', start: KO },
      KO
    );
    expect(pickedFor(picks, game)).toEqual(['tv|2', 'tv|1']);
    expect(picks.not[game.id].channels).toEqual(['tv|3']);
  });
});

describe('league logos', () => {
  it("takes the scoreboard's, for a dark page where it has one", () => {
    const body = (...logos: object[]) => ({ leagues: [{ logos }] });
    const light = { href: 'http://x/a.png', rel: ['default'] };
    expect(
      parseLogo(
        'soccer/eng.1',
        body(light, { href: 'https://x/dark.png', rel: ['dark'] })
      )
    ).toBe('https://x/dark.png');
    expect(parseLogo('soccer/eng.1', body(light))).toBe('https://x/a.png');
    expect(parseLogo('rugby/1', body(light))).toBeUndefined();
    expect(parseLogo('soccer/eng.1', null)).toBeUndefined();
  });
});
