import { feedVideos, node, nodes, type GameVideo } from './details.js';
import { namesOf, plain } from './match.js';
import type { SportsGame } from './types.js';

export type LeagueClip = GameVideo & { at?: number };

const unescape = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

export function clipKind(title: string): GameVideo['kind'] | undefined {
  const text = plain(title);
  if (
    / (press conference|presser|trailer|preview|promo|countdown|teaser) /.test(
      text
    )
  )
    return undefined;
  if (
    / (full (fight|match|race|game|replay)) /.test(text) &&
    !/ highlights? /.test(text)
  )
    return 'replay';
  if (/ condensed /.test(text)) return 'condensed';
  if (/ (recap|review|summary) /.test(text)) return 'recap';
  // Else a goal, a save or a word with the manager, which isn't the game.
  return / (highlights?|all (the )?goals|every goal|best moments) /.test(text)
    ? 'highlights'
    : 'clip';
}

/** An official channel's latest uploads, from the feed YouTube gives of them. */
export function parseUploads(xml: string, from: string): LeagueClip[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(
    ([, entry]) => {
      const tag = (name: string) =>
        new RegExp(`<${name}>([^<]*)</${name}>`).exec(entry)?.[1].trim();
      const id = tag('yt:videoId');
      const title = unescape(tag('title') ?? '');
      const kind = clipKind(title);
      if (!id || !/^[\w-]{11}$/.test(id) || !title || !kind) return [];
      // A tall clip is a snippet rather than the game's highlights.
      if (/youtube\.com\/shorts\//.test(entry) || /#shorts/i.test(title))
        return [];
      const at = Date.parse(tag('published') ?? '');
      return [
        {
          id: `yt:${id}`,
          title,
          kind,
          from,
          url: `https://www.youtube.com/watch?v=${id}`,
          thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          ...(Number.isFinite(at) && { at }),
        },
      ];
    }
  );
}

/** The videos in a league's news, its own and its articles'. */
export function parseNews(body: unknown): LeagueClip[] {
  const root = node(body);
  return feedVideos([
    ...nodes(root.videos),
    ...nodes(root.articles).flatMap((a) => [
      ...nodes(a.videos),
      ...(a.video ? [node(a.video)] : []),
    ]),
  ]);
}

const HOUR_MS = 3_600_000;
const FOR_MS = 4 * 24 * HOUR_MS;

/** Named for both sides, or for the event, and out within days of it. */
export function clipFits(game: SportsGame, clip: LeagueClip): boolean {
  if (!clip.at || clip.at < game.start - HOUR_MS) return false;
  if (clip.at > (game.end ?? game.start) + FOR_MS) return false;
  const title = plain(clip.title);
  // Last season's meeting, put up again.
  const year = /\b(?:19|20)\d{2}\b/.exec(clip.title)?.[0];
  if (
    year &&
    Math.abs(Number(year) - new Date(game.start).getUTCFullYear()) > 1
  )
    return false;
  if (game.home && game.away)
    return [game.home, game.away].every((side) =>
      namesOf(side).some((name) => title.includes(` ${name} `))
    );
  const words = plain(game.title ?? '')
    .split(' ')
    .filter(
      (w) =>
        w.length > 2 &&
        !/^(the|and|grand|prix|race|practice|qualifying|sprint|\d{4}|presented)$/.test(
          w
        )
    );
  return words.length > 0 && words.every((w) => title.includes(` ${w} `));
}

const KINDS = ['replay', 'condensed', 'recap', 'highlights', 'clip'];

/** Whole games first, single plays last and only the first of them. */
export function bestVideos(videos: GameVideo[]): GameVideo[] {
  const seen = new Set<string>();
  const once = videos.filter((v) => !seen.has(v.url) && !!seen.add(v.url));
  // The league's or broadcaster's own run longer than the feed's.
  const own = (v: GameVideo) => Number(v.from !== 'ESPN');
  once.sort(
    (a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || own(b) - own(a)
  );
  return [
    ...once.filter((v) => v.kind !== 'clip'),
    ...once.filter((v) => v.kind === 'clip').slice(0, 12),
  ];
}
