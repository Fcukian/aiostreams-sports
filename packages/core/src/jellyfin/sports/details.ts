import type { SportsGame } from './types.js';

/*
 * A game's page beyond its score, from the feed's summary of it: what happened,
 * the numbers, who plays, how the sides came into it, and its videos. Each part
 * is left out where the feed has nothing for it.
 */

interface GameStat {
  label: string;
  home: string;
  away: string;
  /** For the bars, where the values are numbers. */
  homeValue?: number;
  awayValue?: number;
}

type MomentKind =
  | 'goal'
  | 'yellow'
  | 'red'
  | 'sub'
  | 'half'
  | 'second'
  | 'extra'
  | 'penalties'
  | 'full';

export interface GameMoment {
  kind: MomentKind;
  clock?: string;
  side?: 'home' | 'away';
  who?: string;
  /** Who set it up, or who went off. */
  other?: string;
  note?: string;
  own?: boolean;
  score?: string;
}

export interface GameLineup {
  side: 'home' | 'away';
  formation?: string;
  starters: string[];
  bench: string[];
}

interface GameLeader {
  side: 'home' | 'away';
  category: string;
  name: string;
  value: string;
  photo?: string;
}

export interface GameVideo {
  id: string;
  title: string;
  kind: 'replay' | 'condensed' | 'recap' | 'highlights' | 'clip';
  from: string;
  url: string;
  seconds?: number;
  thumb?: string;
}

export interface GameDetails {
  stats: GameStat[];
  moments: GameMoment[];
  lineups: GameLineup[];
  leaders: GameLeader[];
  /** Results newest last, as W, D or L. */
  form: { side: 'home' | 'away'; results: string[] }[];
  meetings: { date?: string; text: string }[];
  chance?: { home: number; away: number; draw?: number };
  /** The home side's chance through the game, 0 to 1. */
  chances: number[];
  info: {
    venue?: string;
    city?: string;
    referee?: string;
    attendance?: number;
    celsius?: number;
    conditions?: string;
  };
  videos: GameVideo[];
}

/* The feed is anyone's JSON, so every step down it may find nothing. */
type Node = Record<string, unknown>;
export const node = (value: unknown): Node =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Node)
    : {};
export const nodes = (value: unknown): Node[] =>
  Array.isArray(value) ? value.map(node) : [];
export const word = (value: unknown): string | undefined => {
  const text =
    typeof value === 'string' || typeof value === 'number'
      ? String(value).trim()
      : '';
  return text && text !== 'null' ? text : undefined;
};
export const amount = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && !value.trim() ? NaN : Number(value);
  return value == null || !Number.isFinite(n) ? undefined : n;
};

/** `54.2%`, `24:12` or the first of `4-11`, as a length for a bar. */
function barValue(text: string): number | undefined {
  const clock = /^(\d+):(\d{2})$/.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const number = /^-?\d+(?:\.\d+)?/.exec(text);
  return number ? Number(number[0]) : undefined;
}

/** What is worth a line, by sport, in order; the rest fills in to six. */
const STATS: Record<string, string[]> = {
  football:
    'totalYards netPassingYards rushingYards turnovers possessionTime thirdDownEff'.split(
      ' '
    ),
  soccer:
    'possessionPct totalShots shotsOnTarget wonCorners foulsCommitted saves'.split(
      ' '
    ),
  basketball:
    'fieldGoalPct threePointFieldGoalPct totalRebounds assists turnovers steals'.split(
      ' '
    ),
  hockey:
    'shotsTotal powerPlayGoals hits blockedShots takeaways faceoffPercent'.split(
      ' '
    ),
  baseball: 'hits runs errors homeRuns strikeouts walks'.split(' '),
};
const MOST_STATS = 8;

function readStats(root: Node, sport: string, homeId?: string): GameStat[] {
  const teams = nodes(node(root.boxscore).teams);
  if (teams.length !== 2) return [];
  const isHome = (t: Node) =>
    word(t.homeAway) === 'home' ||
    (!!homeId && word(node(t.team).id) === homeId);
  const home = teams.find(isHome) ?? teams[1];
  const away = teams.find((t) => t !== home)!;
  // Some sports group theirs, as baseball does batting and pitching.
  const flat = (team: Node) => {
    const out = new Map<string, { label: string; value: string }>();
    const add = (stat: Node) => {
      const name = word(stat.name);
      const value = word(stat.displayValue);
      if (name && value && !out.has(name))
        out.set(name, {
          label: word(stat.label) ?? word(stat.displayName) ?? name,
          value,
        });
    };
    for (const stat of nodes(team.statistics))
      if (Array.isArray(stat.stats)) nodes(stat.stats).forEach(add);
      else add(stat);
    return out;
  };
  const ours = flat(home);
  const theirs = flat(away);
  const both = [...ours.keys()].filter((name) => theirs.has(name));
  const first = (STATS[sport] ?? []).filter((name) => both.includes(name));
  return [...new Set([...first, ...(first.length < 4 ? both : [])])]
    .slice(0, MOST_STATS)
    .map((name) => {
      const { label, value } = ours.get(name)!;
      const other = theirs.get(name)!.value;
      return {
        label: label.toLowerCase().replace(/^./, (c) => c.toUpperCase()),
        home: value,
        away: other,
        homeValue: barValue(value),
        awayValue: barValue(other),
      };
    });
}

const MISSED = /miss|saved|disallow|cancel|no goal|attempt/;

function pauseOf(slug: string, words: string): MomentKind | undefined {
  if (/^(halftime|end-1st-half)$/.test(slug) || /half ?time/.test(words))
    return 'half';
  if (slug.startsWith('start-2nd')) return 'second';
  if (/^start-(1st-)?extra/.test(slug)) return 'extra';
  if (/^start.*shootout/.test(slug)) return 'penalties';
  if (
    /^end(-regular-time|-extra-time|-game)?$/.test(slug) ||
    /full[ -]time/.test(words)
  )
    return 'full';
  return undefined;
}

function momentOf(raw: Node, homeId?: string): GameMoment | undefined {
  const type = node(raw.type);
  const slug = (word(type.type) ?? '').toLowerCase();
  const label = word(type.text) ?? '';
  const words = `${slug} ${label}`.toLowerCase();
  if (words.includes('delay')) return undefined;
  const pause = pauseOf(slug, words);
  const clock = word(node(raw.clock).displayValue);
  if (pause) return { kind: pause, ...(clock && { clock }) };
  const kind: MomentKind | undefined = words.includes('substitution')
    ? 'sub'
    : /red[ -]card/.test(words)
      ? 'red'
      : /yellow[ -]card/.test(words)
        ? 'yellow'
        : (raw.scoringPlay === true || /goal|try|touchdown/.test(words)) &&
            !MISSED.test(words)
          ? 'goal'
          : undefined;
  if (!kind) return undefined;
  const team = word(node(raw.team).id);
  const side =
    word(raw.homeAway) ??
    (team && homeId ? (team === homeId ? 'home' : 'away') : undefined);
  const people = nodes(raw.participants ?? raw.athletesInvolved).flatMap(
    (p) => {
      const athlete = p.athlete ? node(p.athlete) : p;
      return word(athlete.displayName) ?? word(athlete.shortName) ?? [];
    }
  );
  const own = /own[ -]goal/.test(words);
  const text = word(raw.shortText) ?? word(raw.text);
  const swap = /\.\s*(.+?) replaces (.+?)\.?$/.exec(word(raw.text) ?? '');
  const who = people[0] ?? (kind === 'sub' ? swap?.[1] : undefined) ?? text;
  const other = people[1] ?? (kind === 'sub' ? swap?.[2] : undefined);
  const how = label.includes(' - ') ? label.split(' - ')[1] : undefined;
  const [homeScore, awayScore] = [word(raw.homeScore), word(raw.awayScore)];
  return {
    kind,
    ...(clock && { clock }),
    ...((side === 'home' || side === 'away') && { side }),
    ...(who && { who }),
    ...(other && !own && { other }),
    ...(how && { note: how }),
    ...(own && { own }),
    ...(kind === 'goal' &&
      homeScore &&
      awayScore && { score: `${homeScore}–${awayScore}` }),
  };
}

function readMoments(root: Node, homeId?: string): GameMoment[] {
  const key = nodes(root.keyEvents);
  // Sports without key events list their scores apart, and by quarter or period.
  const raw = key.length
    ? key
    : nodes(root.scoringPlays).map((play) => {
        const period = amount(node(play.period).number);
        const clock = word(node(play.clock).displayValue);
        return {
          ...play,
          scoringPlay: true,
          clock: {
            displayValue: [period && `P${period}`, clock]
              .filter(Boolean)
              .join(' '),
          },
          participants: undefined,
        };
      });
  return raw.flatMap((moment) => momentOf(moment, homeId) ?? []);
}

function readLineups(
  root: Node,
  sideOf: (team: Node) => 'home' | 'away' | undefined
): GameLineup[] {
  return nodes(root.rosters).flatMap((roster) => {
    const side =
      (word(roster.homeAway) as 'home' | 'away' | undefined) ??
      sideOf(node(roster.team));
    const named = (starter: boolean) =>
      nodes(roster.roster)
        .filter((p) => (p.starter === true) === starter)
        .flatMap((p) => {
          const athlete = node(p.athlete);
          const name = word(athlete.displayName) ?? word(athlete.shortName);
          return name ? [[word(p.jersey), name].filter(Boolean).join(' ')] : [];
        });
    const starters = named(true);
    if (!side || starters.length < 5) return [];
    const formation = word(roster.formation);
    return [
      {
        side,
        ...(formation && { formation }),
        starters,
        bench: named(false).slice(0, 15),
      },
    ];
  });
}

function readLeaders(
  root: Node,
  sideOf: (team: Node) => 'home' | 'away' | undefined
): GameLeader[] {
  return nodes(root.leaders).flatMap((team) => {
    const side = sideOf(node(team.team));
    if (!side) return [];
    return nodes(team.leaders)
      .slice(0, 5)
      .flatMap((category) => {
        const [top] = nodes(category.leaders);
        const athlete = node(top?.athlete);
        const name = word(athlete.displayName) ?? word(athlete.shortName);
        const label =
          word(category.shortDisplayName) ??
          word(category.displayName) ??
          word(category.name);
        if (!name || !label) return [];
        const photo = word(node(athlete.headshot).href);
        return [
          {
            side,
            category: label,
            name,
            value: word(top.displayValue) ?? '',
            ...(photo?.startsWith('https://') && { photo }),
          },
        ];
      });
  });
}

function readChance(root: Node): Pick<GameDetails, 'chance' | 'chances'> {
  const through = nodes(root.winprobability);
  const all = through.flatMap((p) => amount(p.homeWinPercentage) ?? []);
  const chances =
    all.length <= 60
      ? all
      : Array.from(
          { length: 60 },
          (_, i) => all[Math.round((i * (all.length - 1)) / 59)]
        );
  const last = through.at(-1);
  const predictor = node(root.predictor);
  let home = amount(node(predictor.homeTeam).gameProjection);
  let away = amount(node(predictor.awayTeam).gameProjection);
  let draw =
    amount(predictor.tieProjection) ??
    amount(node(predictor.homeTeam).tieProjection);
  // While it is on, what it says now goes before what it said ahead of it.
  const now = amount(last?.homeWinPercentage);
  if (now !== undefined) {
    home = now * 100;
    draw = (amount(last?.tiePercentage) ?? 0) * 100;
    away = Math.max(0, 100 - home - draw);
  }
  if (home === undefined || away === undefined) return { chances };
  const left = draw ?? 100 - home - away;
  return {
    chances,
    chance: { home, away, ...(left > 0.5 && { draw: left }) },
  };
}

function readInfo(root: Node): GameDetails['info'] {
  const info = node(root.gameInfo);
  const venue = node(info.venue);
  const address = node(venue.address);
  const weather = node(info.weather);
  const officials = nodes(info.officials);
  const referee =
    officials.find((o) =>
      /^referee$/i.test(word(node(o.position).name) ?? '')
    ) ?? officials[0];
  const name = word(venue.fullName);
  const city = [
    word(address.city),
    word(address.state) ?? word(address.country),
  ]
    .filter(Boolean)
    .join(', ');
  const ref = word(referee?.displayName) ?? word(referee?.fullName);
  const crowd = amount(info.attendance);
  const fahrenheit = amount(weather.temperature);
  const conditions = word(weather.displayValue);
  return {
    ...(name && { venue: name }),
    ...(city && { city }),
    ...(ref && { referee: ref }),
    ...(crowd && { attendance: crowd }),
    ...(fahrenheit !== undefined && {
      celsius: Math.round((fahrenheit - 32) / 1.8),
    }),
    ...(conditions && { conditions }),
  };
}

/** The feed's own videos, which sit in the same shape in a game and a league's news. */
export function feedVideos(list: unknown): (GameVideo & { at?: number })[] {
  return nodes(list).flatMap((video) => {
    const title = word(video.headline);
    const source = node(node(video.links).source);
    const url = [
      word(node(source.HLS).href),
      word(node(source.HD).href),
      word(source.href),
    ].find((href) => href?.startsWith('https://'));
    if (!title || !url) return [];
    const coverage = word(node(video.tracking).coverageType) ?? '';
    const kind = /condensed/i.test(title)
      ? 'condensed'
      : /recap/i.test(title)
        ? 'recap'
        : /game highlight/i.test(`${coverage} ${title}`)
          ? 'highlights'
          : 'clip';
    const thumb = word(video.thumbnail);
    const at = Date.parse(
      word(video.originalPublishDate) ?? word(video.lastModified) ?? ''
    );
    return [
      {
        id: `espn:${word(video.id) ?? url}`,
        title,
        kind,
        from: 'ESPN',
        url,
        ...(amount(video.duration) && { seconds: amount(video.duration) }),
        ...(thumb?.startsWith('https://') && { thumb }),
        ...(Number.isFinite(at) && { at }),
      } as const,
    ];
  });
}

export function parseDetails(game: SportsGame, body: unknown): GameDetails {
  const root = node(body);
  const homeId = game.home?.id.split(':')[1];
  const awayId = game.away?.id.split(':')[1];
  const sideOf = (team: Node) => {
    const id = word(team.id);
    return id && id === homeId
      ? 'home'
      : id && id === awayId
        ? 'away'
        : undefined;
  };
  const nameOf = (id: string | undefined, fallback: unknown) =>
    (id && id === homeId && game.home?.shortName) ||
    (id && id === awayId && game.away?.shortName) ||
    word(fallback) ||
    '';
  const recent = nodes(root.lastFiveGames).length
    ? nodes(root.lastFiveGames)
    : nodes(node(root.boxscore).form);
  const [met] = nodes(root.headToHeadGames);
  const metId = word(node(met?.team).id);
  return {
    stats: readStats(root, game.league.split('/')[0], homeId),
    moments: readMoments(root, homeId),
    lineups: readLineups(root, sideOf),
    leaders: readLeaders(root, sideOf),
    form: recent.flatMap((team) => {
      const side = sideOf(node(team.team));
      const results = nodes(team.events).flatMap(
        (e) => word(e.gameResult)?.slice(0, 1).toUpperCase() ?? []
      );
      return side && results.length
        ? [{ side, results: results.slice(0, 5).reverse() }]
        : [];
    }),
    meetings: nodes(met?.events)
      .slice(0, 8)
      .flatMap((e) => {
        const [home, away] = [word(e.homeTeamScore), word(e.awayTeamScore)];
        if (!home || !away) return [];
        const us = nameOf(metId, node(met?.team).displayName);
        const opponent = node(e.opponent);
        const them = nameOf(
          word(opponent.id),
          opponent.displayName ?? opponent.abbreviation
        );
        const date = word(e.gameDate);
        return [
          {
            text:
              word(e.homeTeamId) === metId
                ? `${us} ${home}–${away} ${them}`
                : `${them} ${home}–${away} ${us}`,
            ...(date && { date }),
          },
        ];
      }),
    ...readChance(root),
    info: readInfo(root),
    videos: feedVideos(root.videos).map(({ at: _at, ...video }) => video),
  };
}
