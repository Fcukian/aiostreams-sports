import { sha1 } from './hash.js';
import { NUVIO_SPORTS } from './nuvio-data.js';
import { notLive, plain, type GuideChannel, type GuideEntry } from './match.js';
import type { SportsGame } from './types.js';

/*
 * Sports no feed covers (darts, snooker, boxing) and names the user follows,
 * found in their own guide: each live programme is an event of its own, with
 * every channel that shows it.
 */

export interface GuideGame<C extends GuideChannel> {
  game: SportsGame;
  hits: { channel: C; programme: C['programmes'][number] }[];
}

/** What the page lists a followed name's programmes under. */
export const NAMES = 'guide/names';

const LIVE = / live /;
const LIVE_ABOUT = /^ live |live (coverage|action)| coverage of /;
/** Looking back at the sport rather than showing it. */
const ABOUT =
  / (documentary|story of|greatest|moments|top \d+|legends|behind the|inside the|interview|podcast|phone in|preview) /;
/** Channels that run old shows all day. */
const LOOP = / (24 7|replay|classics?|vault) /;
const QUARTER_MS = 15 * 60_000;

/** A title without the marks guides put on a live or a first showing. */
export const cleanTitle = (title: string): string =>
  title
    .replace(/^\s*(?:\(?(?:live|new)\)?\s*[:\-–|]\s*|live\s+)+/i, '')
    .replace(
      /\s*(?:\((?:live|new)\)|\[(?:live|new)\]|[-–|]\s*(?:live|new))\s*$/i,
      ''
    )
    .trim() || title;

/** Which other sports a title names, as "Australian Volleyball Super League" does. */
const SPORTS =
  'football soccer rugby cricket tennis golf basketball volleyball handball netball hockey darts snooker boxing cycling'.split(
    ' '
  );

export function guideGames<C extends GuideChannel>(
  channels: C[],
  leagues: string[],
  names: string[],
  from: number,
  to: number,
  now = Date.now()
): GuideGame<C>[] {
  const wanted = new Set(leagues);
  const words = NUVIO_SPORTS.leagues
    .filter((l) => l.guide && wanted.has(l.id))
    .flatMap((l) =>
      l.words.map((w) => ({
        word: plain(w),
        league: l.id,
        sport: l.sport,
        own: l.words,
        airsLive: !!l.airsLive,
      }))
    );
  const followed = names.map((name) => plain(name)).filter((n) => n.length > 4);
  const listed: Listing<C>[] = [];
  for (const channel of channels) {
    const named = plain(channel.name);
    if (LOOP.test(named)) continue;
    for (const p of channel.programmes) {
      if (p.end <= from || p.start >= to) continue;
      const head = plain(p.title);
      const about = plain(p.overview ?? '');
      if (notLive(head) || ABOUT.test(head)) continue;
      const found = words.find(
        ({ word, own }) =>
          head.includes(word) &&
          !SPORTS.some(
            (s) =>
              head.includes(` ${s} `) &&
              !own.some((o) => plain(o).includes(` ${s} `))
          )
      );
      const name = followed.find((n) => head.includes(n) || about.includes(n));
      if (!found && !name) continue;
      const saysLive = LIVE.test(head) || LIVE_ABOUT.test(about);
      // Weekly wrestling is live unsaid, but not on the channel named after it.
      const airsLive =
        !!found?.airsLive &&
        plain(cleanTitle(p.title)).startsWith(found.word) &&
        !named.includes(found.word);
      if (!saysLive && !airsLive) continue;
      const title = cleanTitle(p.title);
      // Europe's Challenge Cup is rugby union's, and the other one league's.
      const league =
        found?.league === 'guide/rugby-league' && EUROPEAN_RUGBY.test(head)
          ? 'guide/rugby-union'
          : (found?.league ?? NAMES);
      listed.push({ league, title, p, channel });
    }
  }
  return sessions(listed, now);
}

const EUROPEAN_RUGBY = / (european|epcr|investec|rugby union) /;

interface Listing<C extends GuideChannel> {
  league: string;
  title: string;
  p: GuideEntry;
  channel: C;
}

/** The same title on at the same time is one event, though channels round its start differently. */
function sessions<C extends GuideChannel>(
  listed: Listing<C>[],
  now: number
): GuideGame<C>[] {
  const open = new Map<string, GuideGame<C>>();
  const all: GuideGame<C>[] = [];
  for (const { league, title, p, channel } of [...listed].sort(
    (a, b) => a.p.start - b.p.start
  )) {
    const name = `${league}|${plain(title)}`;
    const hit = { channel, programme: p as C['programmes'][number] };
    const current = open.get(name);
    if (current && p.start < current.game.end!) {
      current.game.end = Math.max(current.game.end!, p.end);
      if (!current.hits.some((h) => h.channel === channel))
        current.hits.push(hit);
      continue;
    }
    const session: GuideGame<C> = {
      game: {
        id: `${league}:${sha1(`${name}|${Math.round(p.start / QUARTER_MS)}`).slice(0, 12)}`,
        league,
        start: p.start,
        end: p.end,
        state: 'pre',
        title,
        networks: [],
      },
      hits: [hit],
    };
    open.set(name, session);
    all.push(session);
  }
  for (const { game } of all)
    game.state = now >= game.end! ? 'post' : now >= game.start ? 'in' : 'pre';
  return all;
}
