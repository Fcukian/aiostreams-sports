import type { GameSide, SportsGame } from './types.js';

const DAY_MS = 86_400_000;

export interface FeedTeam {
  id?: string;
  displayName?: string;
  shortDisplayName?: string;
  abbreviation?: string;
  color?: string;
  alternateColor?: string;
  logo?: string;
  logos?: { href?: string }[];
}

interface FeedCompetitor {
  homeAway?: string;
  score?: string | number;
  winner?: boolean;
  team?: FeedTeam;
  athlete?: { displayName?: string };
}

interface FeedStatus {
  type?: {
    name?: string;
    state?: string;
    shortDetail?: string;
    description?: string;
  };
}

interface FeedCompetition {
  id?: string;
  date?: string;
  status?: FeedStatus;
  type?: { text?: string; abbreviation?: string };
  competitors?: FeedCompetitor[];
  venue?: { fullName?: string };
  broadcasts?: { names?: string[] }[];
}

interface FeedEvent {
  id?: string;
  date?: string;
  endDate?: string;
  name?: string;
  status?: FeedStatus;
  competitions?: FeedCompetition[];
}

const OFF = /POSTPONED|CANCELED|CANCELLED|ABANDONED|SUSPENDED|FORFEIT/;
/** Sessions of a race weekend, as the feed shortens them. */
const SESSIONS: Record<string, string> = {
  FP1: 'Practice 1',
  FP2: 'Practice 2',
  FP3: 'Practice 3',
  Qual: 'Qualifying',
  SS: 'Sprint Qualifying',
  SR: 'Sprint',
  Race: 'Race',
};

export function sideOf(
  sport: string,
  c: FeedCompetitor | undefined,
  begun: boolean
) {
  const team = c?.team;
  if (!team?.id || !team.displayName) return undefined;
  const logo = team.logo ?? team.logos?.[0]?.href;
  const side: GameSide = {
    id: `${sport}:${team.id}`,
    name: team.displayName,
    shortName: team.shortDisplayName || team.displayName,
    ...(team.abbreviation && { abbreviation: team.abbreviation }),
    ...(logo && { logo }),
    ...(/^[0-9a-f]{6}$/i.test(team.color ?? '') && {
      color: `#${team.color}`,
    }),
    ...(/^[0-9a-f]{6}$/i.test(team.alternateColor ?? '') && {
      altColor: `#${team.alternateColor}`,
    }),
    // Before kick-off the feed says 0, which reads as a score.
    ...(begun && c?.score != null && { score: String(c.score) }),
    ...(c?.winner && { winner: true }),
  };
  return side;
}

const stateOf = (status: FeedStatus | undefined) => {
  const state = status?.type?.state;
  return state === 'in' || state === 'post' ? state : 'pre';
};

export function parseGames(league: string, body: unknown): SportsGame[] {
  const sport = league.split('/')[0];
  const events = (body as { events?: FeedEvent[] } | null)?.events;
  if (!Array.isArray(events)) return [];
  const out: SportsGame[] = [];
  for (const event of events) {
    const parts = event.competitions?.length ? event.competitions : [{}];
    // A race weekend lists its sessions; a fight card its bouts, which run as one.
    const sessions = sport === 'racing' ? parts : parts.slice(0, 1);
    for (const part of sessions) {
      const status =
        sport === 'mma' ? event.status : (part.status ?? event.status);
      const start = Date.parse(
        (sport === 'mma' ? event.date : part.date) ?? event.date ?? ''
      );
      if (!event.id || !Number.isFinite(start)) continue;
      const ends = Date.parse(event.endDate ?? '');
      const off = OFF.test(status?.type?.name ?? '');
      const state = off ? 'post' : stateOf(status);
      const begun = !off && state !== 'pre';
      const side = (which: string) =>
        sideOf(
          sport,
          part.competitors?.find((c) => c.homeAway === which),
          begun
        );
      const home = side('home');
      const away = side('away');
      const session = part.type?.abbreviation;
      const title =
        sport === 'racing' && session
          ? `${event.name}: ${SESSIONS[session] ?? part.type?.text ?? session}`
          : event.name;
      const detail = off
        ? status?.type?.description
        : begun
          ? status?.type?.shortDetail
          : undefined;
      out.push({
        id: `${league}:${event.id}${sessions.length > 1 ? `:${part.id}` : ''}`,
        league,
        start,
        ...(ends - start > DAY_MS && sessions.length === 1 && { end: ends }),
        state,
        ...(detail && { detail }),
        ...(off && { off }),
        ...(home && away ? { home, away } : { title: title ?? '' }),
        ...(part.venue?.fullName && { venue: part.venue.fullName }),
        networks: [
          ...new Set((part.broadcasts ?? []).flatMap((b) => b.names ?? [])),
        ],
      });
    }
  }
  return out;
}

const EASTERN = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** The feed's days are those of the US east coast. */
const feedDay = (at: number) => EASTERN.format(at).replaceAll('-', '');

/** Few enough days to ask for each. */
const MOST_DAYS = 3;

/**
 * What to ask the feed for a window: it takes a day or a month, and turns down a
 * range. The days around now, where scores move, are asked for alone, and those
 * of a longer window beyond them by the month.
 */
export function feedDates(
  from: number,
  to: number,
  now = Date.now()
): string[] {
  const days: string[] = [];
  // Half days, as one an hour short would otherwise be stepped over.
  for (let at = from; at < to; at += DAY_MS / 2) days.push(feedDay(at));
  days.push(feedDay(Math.max(from, to - 1)));
  const all = [...new Set(days)];
  if (all.length <= MOST_DAYS) return all;
  const near = new Set([-1, 0, 1].map((n) => feedDay(now + n * DAY_MS)));
  return [
    ...all.filter((day) => near.has(day)),
    ...new Set(
      all.filter((day) => !near.has(day)).map((day) => day.slice(0, 6))
    ),
  ];
}

/** The logo a league's own scoreboard gives it, the one for dark pages first. */
export function parseLogo(league: string, body: unknown): string | undefined {
  // Most rugby competitions are given one and the same ball.
  if (league.startsWith('rugby/')) return undefined;
  const [found] =
    (body as { leagues?: { logos?: { href?: string; rel?: string[] }[] }[] })
      ?.leagues ?? [];
  const logos = Array.isArray(found?.logos) ? found.logos : [];
  const pick = logos.find((l) => l.rel?.includes('dark')) ?? logos[0];
  const href = pick?.href?.replace(/^http:/, 'https:');
  return href?.startsWith('https://') && !href.includes('default-team-logo')
    ? href
    : undefined;
}
