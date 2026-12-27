import { sportsLeague } from './leagues.js';
import { NUVIO_SPORTS } from './nuvio-data.js';
import type { GameSide, SportsGame } from './types.js';

/** `showing` names the game; `maybe` only its league, or one of its sides. */
type MatchKind = 'showing' | 'maybe';

export interface GuideEntry {
  start: number;
  end: number;
  title: string;
  overview?: string;
}

export interface GuideChannel {
  name: string;
  programmes: GuideEntry[];
}

export interface ChannelMatch<C extends GuideChannel> {
  channel: C;
  kind: MatchKind;
  score: number;
  programme?: C['programmes'][number];
}

/** Lower case words alone, so spellings that differ by accents or dots agree. */
export function plain(text: string): string {
  return ` ${text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;
}

/** What guides call a club beyond Nuvio's list, where it isn't in its name. */
const NICKNAMES: Record<string, string[]> = {
  'manchester united': ['manchester utd'],
  'nottingham forest': ['notts forest', 'nott forest'],
  'sheffield wednesday': ['sheff weds'],
  'bayern munich': ['bayern munchen'],
  'borussia monchengladbach': ['gladbach', 'monchengladbach'],
  internazionale: ['inter'],
  'ac milan': ['milan'],
  'atletico madrid': ['atl madrid'],
  'athletic club': ['athletic bilbao'],
};
const nicknamesOf = (name: string) => [
  ...(NICKNAMES[name] ?? []),
  ...(NUVIO_SPORTS.aliases[name] ?? []),
];

/** Words many clubs share, which name none alone. */
const SHARED = new Set(
  'united city town county rovers wanderers athletic albion rangers real sporting inter milan club state'.split(
    ' '
  )
);
const SUFFIX = /\b(a?fc|cf|sc|ac|ssc|rc|cd|ud)\b/g;

export function namesOf(side: GameSide): string[] {
  const full = plain(side.name).trim();
  const bare = full.replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
  const names = new Set([full, bare, plain(side.shortName).trim()]);
  const nicks = [full, bare].flatMap(nicknamesOf);
  const alone = [...names].filter(
    (name) => name.length > 2 && (name === full || !SHARED.has(name))
  );
  // Ours are known to be read as the club, a shared word or not.
  return [...new Set([...alone, ...nicks])];
}

const has = (text: string, name: string) => text.includes(` ${name} `);

function mentions(text: string, names: string[]): boolean {
  return names.some((name) => has(text, name));
}

/** Other clubs whose names hold one of ours. */
const DECOYS = [
  'inter miami',
  'inter milan',
  'dundee united',
  'real madrid castilla',
  'ac milan futuro',
  'rangers women',
  'new york rangers',
  'texas rangers',
  'queens park rangers',
];

function withoutDecoys(text: string, ours: string[]): string {
  let out = text;
  for (const decoy of DECOYS)
    if (!ours.some((name) => name.includes(decoy)))
      out = out.replaceAll(` ${decoy} `, ' ');
  return out;
}

const WOMEN = /\b(women|womens|ladies|wsl|frauen|femenino|feminin)\b/;
const YOUTH =
  /\b(u ?1[5-9]|u ?2[0-3]|under ?(1[5-9]|2[0-3])|youth|reserves?|academy|pl2)\b/;
/** On air during the game, but not the game. */
const NOT_LIVE =
  /\b(highlights?|replay|repeat|classics?|preview|review|rewind|re run|full match|season review|build up|countdown|press conference|magazine|goals of|best of|years)\b/;
/** The same by Nuvio's words, which grow with what guides are found to write. */
const NOT_LIVE_WORDS = NUVIO_SPORTS.notLive.map((word) => plain(word));
export const notLive = (text: string) =>
  NOT_LIVE.test(text) || NOT_LIVE_WORDS.some((word) => text.includes(word));
const LIVE = /\b(live|kick ?off|ko)\b/;

/** Late enough into the game, or near enough its start, to be showing it. */
const LEAD_MS = 45 * 60_000;
const INTO_MS = 20 * 60_000;

function eventWords(game: SportsGame): string[] {
  const [name, session] = (game.title ?? '').split(': ');
  const words = plain(name)
    .replace(
      /\b(the|of|grand prix|gp|at|vs?|and|presented|by|19\d\d|20\d\d)\b/g,
      ' '
    )
    .split(/\s+/)
    .filter((w) => w.length > 2);
  return [...words, ...plain(session ?? '').split(/\s+/)].filter(Boolean);
}

interface GameNames {
  game: SportsGame;
  home: string[];
  away: string[];
  league: string[];
  event: string[];
  women: boolean;
}

export function gameNames(game: SportsGame): GameNames {
  const league = sportsLeague(game.league);
  return {
    game,
    home: game.home ? namesOf(game.home) : [],
    away: game.away ? namesOf(game.away) : [],
    league: (league?.words ?? []).map((word) => plain(word).trim()),
    event: game.home ? [] : eventWords(game),
    women: !!league?.women || /wnba/.test(game.league),
  };
}

/** How well a text names the game: 0 for not at all, 100 for both its sides. */
export function scoreText(names: GameNames, title: string, overview = '') {
  const ours = [...names.home, ...names.away];
  const head = withoutDecoys(plain(title), ours);
  if (notLive(head)) return 0;
  const all = withoutDecoys(plain(`${title} ${overview}`), ours);
  if (YOUTH.test(head)) return 0;
  if (!names.women && WOMEN.test(all)) return 0;
  const live = LIVE.test(head) ? 5 : 0;
  if (names.game.home) {
    const inTitle =
      Number(mentions(head, names.home)) + Number(mentions(head, names.away));
    if (inTitle === 2) return 95 + live;
    const inAll =
      Number(mentions(all, names.home)) + Number(mentions(all, names.away));
    if (inAll === 2) return 80 + live;
    const league = mentions(all, names.league);
    if (inTitle === 1) return (league ? 45 : 25) + live;
    return league && mentions(head, names.league) ? 30 + live : 0;
  }
  if (names.event.length && names.event.every((w) => has(all, w)))
    return 90 + live;
  const league = mentions(head, names.league);
  return league ? 35 + live : 0;
}

const SHOWING = 80;

/** A programme of the game's: on as it starts, or as it goes on. */
const covers = (game: SportsGame, p: GuideEntry) =>
  game.end
    ? p.end > game.start && p.start < game.end
    : p.start <= game.start + INTO_MS &&
      p.start >= game.start - 4 * LEAD_MS &&
      p.end > game.start + INTO_MS;

/** An event channel names its game itself, and often has no guide. */
const EVENT_CHANNEL = 85;

export function matchGame<C extends GuideChannel>(
  game: SportsGame,
  channels: C[],
  limit = 30
): ChannelMatch<C>[] {
  const names = gameNames(game);
  const networks = new Set(game.networks.map((n) => plain(n).trim()));
  const out: ChannelMatch<C>[] = [];
  for (const channel of channels) {
    let best: ChannelMatch<C> | undefined;
    for (const programme of channel.programmes) {
      if (!covers(game, programme)) continue;
      const score = scoreText(names, programme.title, programme.overview);
      if (score && score > (best?.score ?? 0))
        best = { channel, programme, score, kind: 'maybe' };
    }
    const named = game.home ? scoreText(names, channel.name) : 0;
    if (named >= SHOWING && EVENT_CHANNEL > (best?.score ?? 0))
      best = {
        channel,
        score: EVENT_CHANNEL,
        kind: 'maybe',
        programme: best?.programme,
      };
    if (!best && networks.size && networks.has(networkName(channel.name)))
      best = { channel, score: 20, kind: 'maybe' };
    if (best)
      out.push({ ...best, kind: best.score >= SHOWING ? 'showing' : 'maybe' });
  }
  out.sort((a, b) => b.score - a.score);
  // Once some name the game, those that only might be showing it are noise.
  const sure = out.filter((m) => m.kind === 'showing');
  return (
    sure.length
      ? [...sure, ...out.filter((m) => m.kind === 'maybe' && m.score >= 45)]
      : out
  ).slice(0, limit);
}

/** A channel's name without its country and quality. */
export const networkName = (name: string) =>
  plain(name.replace(/^\s*[\p{L}]{2,3}\s*[:|-]\s*/u, ''))
    .replace(
      /\b(uhd|4k|fhd|hd|sd|hevc|h265|raw|50fps|60fps|1080p|720p)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
