/*
 * Which film or show a guide's programme is. Guides write names their own way,
 * so a title is cleaned of what isn't its name, and what else the programme
 * says decides between titles of the same name.
 */

interface GuideProgramme {
  title: string;
  overview?: string;
  season?: number;
  episode?: number;
  /** The guide itself says which it is. */
  movie?: boolean;
  minutes?: number;
}

export interface Wanted {
  name: string;
  /** Other readings, tried when the first finds nothing: without a subtitle or a leading word. */
  others: string[];
  year?: number;
  season?: number;
  episode?: number;
  movie: boolean | undefined;
  /** As long as films are, where nothing says which it is. */
  long?: boolean;
}

export interface Candidate {
  id: string;
  name: string;
  movie: boolean;
  year?: number;
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** For comparing: lower case letters and digits, without accents or a leading article. */
export const fold = (text: string) =>
  squash(
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’`.]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
  ).replace(/^(the|a|an) (?=.)/, '');

/** Small raised letters some guides mark new and live shows with. */
const RAISED = /[\u1d00-\u1dbf\u02b0-\u02ff\u2070-\u209c]+/gu;
const TAGS =
  /[[(](?:new|live|hd|uhd|4k|r|s|ad|sl|subtitles?|repeat|premiere|\d{1,2}\+?|pg|u|tv-?\w+)[\])]/gi;
const LEAD =
  /^(?:new|live|brand new|premiere|season premiere|series premiere|season finale|series finale|film|movie|feature film)\s*[:\-–]\s*/i;
const TRAIL = /\s+(?:hd|uhd|4k|\*?new\*?|premiere)$/i;

const SEASON_EPISODE = [
  /\bs(?:eason|eries)?\s*\.?\s*(\d{1,3})\s*[,.:x\- ]*\s*(?:e|ep|eps|episode)\s*\.?\s*(\d{1,4})\b/i,
  /\b(\d{1,2})x(\d{1,3})\b/,
];
const EPISODE = /\b(?:ep|episode)\s*\.?\s*(\d{1,4})\b/i;
const YEAR = /[([]((?:19|20)\d\d)[)\]]/;
/** Overviews of films often begin with the year: "1994 drama starring…". */
const YEAR_FIRST = /^\W*((?:19|20)\d\d)\b/;
/** A film this short is rare, as is an episode this long. */
const FILM_MINUTES = 80;

export function wantedOf(programme: GuideProgramme): Wanted {
  const { overview = '' } = programme;
  let title = squash(programme.title.replace(RAISED, ' ').replace(TAGS, ' '));
  const both = `${title} ${overview}`;
  const marks = SEASON_EPISODE.map((re) => re.exec(both)).find(Boolean);
  const season = programme.season ?? (marks ? Number(marks[1]) : undefined);
  const episode = programme.episode ?? (marks ? Number(marks[2]) : undefined);
  const labelled = /^(?:film|movie|feature film)\s*[:\-–]/i.test(title);
  const year = Number(
    (YEAR.exec(title) ?? YEAR.exec(overview) ?? YEAR_FIRST.exec(overview))?.[1]
  );
  for (const re of [...SEASON_EPISODE, YEAR]) title = title.replace(re, ' ');
  for (let was = ''; was !== title;) {
    was = title;
    title = squash(title.replace(LEAD, '').replace(TRAIL, ''));
  }
  title = title.replace(/[\s:,\-–]+$/, '');
  const cut = /^(.{3,}?)\s*(?::| [-–] )\s*\S/.exec(title)?.[1];
  const possessive = /^\S+(?: \S+)?['’]s (.{4,})$/.exec(title)?.[1];
  const episodic =
    season !== undefined || episode !== undefined || EPISODE.test(both);
  const minutes = programme.minutes ?? 0;
  return {
    name: title,
    others: [cut, possessive].filter((x): x is string => !!x),
    ...(year && { year }),
    ...(season !== undefined && { season }),
    ...(episode !== undefined && { episode }),
    movie: episodic
      ? false
      : programme.movie || labelled
        ? true
        : minutes && minutes < 60
          ? false
          : minutes >= FILM_MINUTES && year
            ? true
            : undefined,
    long: minutes >= FILM_MINUTES,
  };
}

/**
 * The title a programme's picture is taken from: one of exactly its name, the
 * best known where several have it, as sources list the same show under ids of
 * their own.
 */
export function namedTitle<C extends Candidate>(
  wanted: Wanted,
  found: C[],
  name = wanted.name
): C | undefined {
  const want = fold(name);
  if (!want) return undefined;
  const fits = found.filter(
    (c) =>
      fold(c.name.replace(YEAR, ' ')) === want &&
      (wanted.movie === undefined || wanted.movie === c.movie) &&
      // Another year is another film; a show's is only when it began.
      !(c.movie && wanted.year && c.year && Math.abs(wanted.year - c.year) > 1)
  );
  return (
    fits.find((c) => c.movie === (wanted.movie ?? !!wanted.long)) ?? fits[0]
  );
}

/** How sure a candidate is the one, by its name first; 0 for another title. */
function scoreOf(
  wanted: Wanted,
  candidate: Candidate,
  name = wanted.name
): number {
  const want = fold(name);
  const have = fold(candidate.name.replace(YEAR, ' '));
  if (!want || !have) return 0;
  let score = 0;
  if (want === have) score = 100;
  // "Doctor Who" for "Doctor Who (2005)", or a subtitle only one of them has.
  else if (have.startsWith(`${want} `) || want.startsWith(`${have} `))
    score =
      (Math.min(want.length, have.length) /
        Math.max(want.length, have.length)) *
      70;
  if (score < 35) return 0;
  if (wanted.movie !== undefined)
    score += wanted.movie === candidate.movie ? 20 : -40;
  if (wanted.year && candidate.year && (wanted.movie ?? candidate.movie)) {
    const apart = Math.abs(wanted.year - candidate.year);
    score += apart === 0 ? 30 : apart === 1 ? 15 : -35;
  }
  return Math.max(0, score);
}

/** Sure enough to open without asking, and far enough ahead of the next. */
const SURE = 95;
const AHEAD = 12;

/**
 * The one title it is, or those it may be, best first. Search answers come in
 * order of how well known they are, which settles nothing on its own.
 */
export function pickTitle<C extends Candidate>(
  wanted: Wanted,
  found: C[],
  name = wanted.name
): { sure?: C; maybe: C[] } {
  const seen = new Set<string>();
  const scored = found
    .filter((c) => !seen.has(c.id) && !!seen.add(c.id))
    .map((c) => ({ c, score: scoreOf(wanted, c, name) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  const sure =
    best && best.score >= SURE && (!next || best.score - next.score >= AHEAD);
  return {
    ...(sure && { sure: best.c }),
    maybe: scored.slice(0, 8).map(({ c }) => c),
  };
}

/** An episode by its numbers, else by its name where the overview says it. */
export function pickEpisode<
  E extends {
    ParentIndexNumber?: number | null;
    IndexNumber?: number | null;
    Name?: string | null;
  },
>(wanted: Wanted, overview: string | undefined, episodes: E[]): E | undefined {
  const { season, episode } = wanted;
  if (season !== undefined && episode !== undefined) {
    const numbered = episodes.find(
      (e) => e.ParentIndexNumber === season && e.IndexNumber === episode
    );
    if (numbered) return numbered;
  }
  const text = ` ${fold(overview ?? '')} `;
  const named = episodes.filter((e) => {
    const name = fold(e.Name ?? '');
    // "Episode 4" and short names are in too many overviews to go by.
    return (
      name.length >= 6 &&
      !/^episode \d+$/.test(name) &&
      text.includes(` ${name} `)
    );
  });
  return named.length === 1 ? named[0] : undefined;
}
