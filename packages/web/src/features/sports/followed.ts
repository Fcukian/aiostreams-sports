import {
  useFollowedLeagues,
  useFollows,
  useGameChannels,
  useGames,
  useLeagues,
  type SportsGame,
} from './sports';
import { dayAt, DAYS_AHEAD, DAYS_BACK } from './days';
import { NEXT, useFilled, useLaterGames } from './later';
import { useSportsPrefs } from './prefs';
import { soonest } from './soonest';

const HOUR_MS = 3_600_000;
/** Guides are read at most this much at a time. */
const PART_MS = 26 * HOUR_MS;
/** A game that began this long ago can still be on. */
const BEGAN_MS = 4 * HOUR_MS;
const NONE: string[] = [];

/** What the user follows that is on now or to come, the soonest first. */
export function useFollowedGames(shown: boolean, now: number, most = NEXT) {
  const { follows, followsGame: mine } = useFollows();
  const { prefs } = useSportsPrefs();
  const leaguesQuery = useLeagues();
  const leagues = shown ? leaguesQuery.data : undefined;
  const names = (shown && follows.names) || NONE;
  const asked = useFollowedLeagues(leagues);
  // By the hour, so what was read is asked for again no more often.
  const hour = Math.floor(now / HOUR_MS) * HOUR_MS;
  const from = hour - BEGAN_MS;
  const middle = from + PART_MS;
  const end = middle + PART_MS;
  // As My sports asks for it, so either has it ready for the other.
  const week = useGames(asked, dayAt(-DAYS_BACK), dayAt(DAYS_AHEAD), names);
  // Names are only found a day of guides at a time.
  const tomorrow = useGames(NONE, middle, end, names);
  const later = useLaterGames([asked], !!week.data);
  const games = soonest(
    [
      ...(week.data?.games ?? []),
      ...(tomorrow.data?.games ?? []),
      ...later.games,
    ].filter(
      (game) =>
        mine(game) ||
        follows.leagues.includes(game.league) ||
        !leagues?.some((l) => l.id === game.league)
    ),
    now
  );
  // Only the leagues that play, as reading guides is the slow part.
  const playing = (after: number, before: number) => [
    ...new Set(
      games.flatMap((g) =>
        g.start >= after && g.start < before ? [g.league] : []
      )
    ),
  ];
  const near = playing(0, middle);
  const far = playing(middle, end);
  const known = (ids: string[]) =>
    ids.filter((id) => leagues?.some((l) => l.id === id));
  const today = useGameChannels(
    known(near),
    from,
    middle,
    near.length ? names : NONE
  );
  const next = useGameChannels(
    known(far),
    middle,
    end,
    far.length ? names : NONE
  );
  // Beyond those two days no guide is read yet.
  const foundFor = (game: SportsGame) =>
    game.start < middle ? today : game.start < end ? next : undefined;
  const channelsOf = (game: SportsGame) =>
    foundFor(game)?.data?.matches[game.id];
  const looking = (game: SportsGame) => !!foundFor(game)?.isLoading;
  const listed = games.filter(
    (game) =>
      !prefs.onlyOnMine ||
      mine(game) ||
      !foundFor(game) ||
      looking(game) ||
      !!channelsOf(game)
  );
  useFilled([{ leagues: asked, ahead: listed.length }], later, most);
  return {
    games: listed,
    leagues,
    logos: week.data?.logos,
    channelsOf,
    hideScores: !!follows.hideScores,
    loading:
      leaguesQuery.isLoading ||
      week.isLoading ||
      // Nothing this week, but there may be after it.
      (!listed.length && later.busy(asked)),
    loadingMore: listed.length < most && later.busy(asked),
  };
}
