import { NUVIO_SPORTS } from './nuvio-data.js';
import { clipChannels } from './clip-channels.js';
import { hasShow } from './show-list.js';
import type { SportsLeague } from './types.js';

/** Competitions clubs of many countries play in. */
const EUROPE =
  /^soccer\/uefa\.(champions|europa|europa\.conf|super_cup|wchampions|w\.europa)$/;
const EUROPEAN =
  /^soccer\/(eng|sco|wal|nir|irl|esp|ger|ita|fra|ned|por|bel|tur|gre|aut|den|swe|nor|sui|rus|ukr|cze|pol|cro|srb|rou)\./;

/** Whose games ESPN itself puts highlights out of. */
const FEED_CLIPS = /^(football|basketball|hockey|baseball)\//;

function regionOf(id: string, national?: boolean): string | undefined {
  if (national) return 'nations';
  if (EUROPE.test(id)) return 'europe';
  // A country's leagues and cups share the start of their names.
  return /^soccer\/([a-z]{3})\./.exec(id)?.[1];
}

export const SPORTS_LEAGUES: SportsLeague[] = NUVIO_SPORTS.leagues.map(
  ({ id, name, sport, regions, women, national, event, guide, short }) => {
    const region = regionOf(id, national);
    return {
      id,
      name,
      sport,
      regions,
      ...(region && { region }),
      ...(EUROPEAN.test(id) && { european: true }),
      ...(women && { women }),
      ...(event && { event }),
      ...(guide && { guide }),
      ...(short && { short }),
      ...((hasShow(id) ||
        clipChannels(id).length > 0 ||
        FEED_CLIPS.test(id)) && {
        highlights: true,
      }),
      ...(NUVIO_SPORTS.logos[id] && { look: NUVIO_SPORTS.logos[id] }),
    };
  }
);

const byId = new Map(NUVIO_SPORTS.leagues.map((l) => [l.id, l]));

export const sportsLeague = (id: string) => byId.get(id);
