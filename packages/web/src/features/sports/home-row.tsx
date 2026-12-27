import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiFootball } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { MediaRow } from '@/components/media/media-row';
import {
  rememberChannel,
  useNow,
  useReminders,
} from '@/features/live-tv/live-tv';
import { useVersionPicker } from '@/features/versions/version-picker';
import { GameCard } from '@/app/sports/_components/game-card';
import { useLiveTvView } from '@/lib/jellyfin/queries';
import { navigate, to } from '@/lib/paths';
import { dayAt, dayName, dayOffset, DAYS_AHEAD, DAYS_BACK } from './days';
import { NEXT, useFilled, useLaterGames } from './later';
import { usePins } from './pins';
import { useSportsPrefs } from './prefs';
import { soonest } from './soonest';
import {
  gameReminder,
  useFollowedLeagues,
  useFollows,
  useGameChannels,
  useGames,
  useLeagues,
  useSportsShown,
  watchable,
  type SportsGame,
} from './sports';
import { noteWatching } from './watching';

const HOUR_MS = 3_600_000;
/** Guides are read at most this much at a time. */
const PART_MS = 26 * HOUR_MS;
/** A game that began this long ago can still be on. */
const BEGAN_MS = 4 * HOUR_MS;

/** Home's row of what the user follows that is on now or soon. */
export function HomeSportsRow() {
  const { follows } = useFollows();
  const { prefs } = useSportsPrefs();
  const any =
    follows.teams.length +
    follows.leagues.length +
    (follows.names?.length ?? 0);
  return any && prefs.homeHours ? <FollowedGames /> : null;
}

const NONE: string[] = [];

function FollowedGames() {
  const shown = useSportsShown();
  // Its place is kept from the start, or a remote would land on the row under it.
  const deciding = useLiveTvView().isLoading;
  const { follows, followsTeam, followsGame: mine } = useFollows();
  const { prefs } = useSportsPrefs();
  const picker = useVersionPicker();
  const reminders = useReminders();
  const pins = usePins();
  const now = useNow();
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
  useFilled([{ leagues: asked, ahead: listed.length }], later);
  const open = (game: SportsGame) =>
    navigate(to.sports('mine', { game: game.id }));
  const press = (game: SportsGame) => {
    const [best] = channelsOf(game) ?? [];
    if (!prefs.autoplay || !watchable(game, now) || best?.kind !== 'showing')
      return open(game);
    noteWatching(game, best.channel.Id!);
    rememberChannel(best.channel.Id);
    picker.play(best.channel);
  };
  if (!shown && !deciding) return null;
  return (
    <MediaRow
      id="sports"
      title={t`Your games`}
      shape="wide"
      itemClass="basis-[min(22rem,86vw)]"
      loading={
        deciding ||
        leaguesQuery.isLoading ||
        week.isLoading ||
        // Nothing this week, but there may be after it.
        (!listed.length && later.busy(asked))
      }
      loadingMore={listed.length < NEXT && later.busy(asked)}
      action={
        <Button
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          leftIcon={<BiFootball />}
          onClick={() => navigate(to.sports('mine'))}
        >
          <Trans>Sports</Trans>
        </Button>
      }
    >
      {listed.slice(0, NEXT).map((game) => (
        <GameCard
          key={game.id}
          game={game}
          league={leagues?.find((l) => l.id === game.league)}
          leagueLogo={week.data?.logos[game.league]}
          day={dayName(dayOffset(game.start))}
          channels={channelsOf(game)}
          looking={looking(game)}
          followsTeam={followsTeam}
          hideScores={!!follows.hideScores}
          reminded={reminders.has(gameReminder(game))}
          pinned={pins.pinned(game.id)}
          onOpen={() => press(game)}
          onHold={() => open(game)}
        />
      ))}
    </MediaRow>
  );
}
