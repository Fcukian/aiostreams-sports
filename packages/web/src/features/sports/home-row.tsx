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
import { GameTile } from '@/app/sports/_components/game-card';
import { useLiveTvView } from '@/lib/jellyfin/queries';
import { navigate, to } from '@/lib/paths';
import { dayName, dayOffset } from './days';
import { useFollowedGames } from './followed';
import { NEXT } from './later';
import { useSportsPrefs } from './prefs';
import {
  gameReminder,
  useFollows,
  useSportsShown,
  watchable,
  type SportsGame,
} from './sports';
import { noteWatching } from './watching';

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

function FollowedGames() {
  const shown = useSportsShown();
  // Its place is kept from the start, or a remote would land on the row under it.
  const deciding = useLiveTvView().isLoading;
  const picker = useVersionPicker();
  const reminders = useReminders();
  const now = useNow();
  const { prefs } = useSportsPrefs();
  const { games, leagues, logos, channelsOf, hideScores, ...found } =
    useFollowedGames(shown, now);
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
      loading={deciding || found.loading}
      loadingMore={found.loadingMore}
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
      {games.slice(0, NEXT).map((game) => (
        <GameTile
          key={game.id}
          game={game}
          league={leagues?.find((l) => l.id === game.league)}
          leagueLogo={logos?.[game.league]}
          day={dayName(dayOffset(game.start))}
          channels={channelsOf(game)}
          hideScores={hideScores}
          reminded={reminders.has(gameReminder(game))}
          onOpen={() => press(game)}
          onHold={() => open(game)}
        />
      ))}
    </MediaRow>
  );
}
