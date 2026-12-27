import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiCog, BiHide, BiShow, BiStar } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { LuffyError } from '@aiostreams/ui/shared/luffy-error';
import { BarButton, FilterChip } from '@/components/filter-bar';
import { NothingHere } from '@/components/list-end';
import { PillTabs } from '@/components/pill-tabs';
import { PageBody, PageHeader, PageMessage } from '@/components/shell/page';
import { useSession } from '@/lib/jellyfin/session';
import { deviceId } from '@/lib/jellyfin/client';
import { clockTime } from '@/lib/format';
import { goBackInApp, navigate, to } from '@/lib/paths';
import { toast } from '@/lib/toast';
import {
  rememberChannel,
  dropReminders,
  putReminders,
  useNow,
  useReminders,
  type Reminder,
} from '@/features/live-tv/live-tv';
import { wholeVideo } from '@/features/sports/watch-back';
import { useVersionPicker } from '@/features/versions/version-picker';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import {
  countryOf,
  fromGuide,
  gameTitle,
  gameReminder,
  useFixChannel,
  leaguesOfTeam,
  useFollowedLeagues,
  useFollows,
  useGameChannels,
  useGameDetailsOptions,
  useReplaysOptions,
  useGames,
  useLeagues,
  useSportsShown,
  viewerRegion,
  watchable,
  type SportsGame,
} from '@/features/sports/sports';
import {
  dayAt,
  dayName,
  dayOffset,
  DAYS_AHEAD,
  DAYS_BACK,
} from '@/features/sports/days';
import {
  NEXT,
  useFilled,
  useLaterGames,
  withLater,
} from '@/features/sports/later';
import { upTo } from '@/features/sports/soonest';
import { usePins } from '@/features/sports/pins';
import { useSportsPrefs } from '@/features/sports/prefs';
import { noteWatching } from '@/features/sports/watching';
import { useMediaQuery } from '@aiostreams/ui/hooks/media-query';
import {
  canPreview,
  closePlayback,
  expandPlayback,
  playDocked,
  titleOf,
  usePlayback,
} from '@/lib/playback/session';
import { Preview } from '@/app/live-tv/_components/channel-details';
import { FixDialog } from './_components/fix-dialog';
import { SportsSettings } from './_components/settings-sheet';
import { NetworksView, TablesView, VideosView } from './_components/views';
import { useQueryClient } from '@tanstack/react-query';
import { LeagueLogo } from '@/features/sports/league-logo';
import { GamesRow, type SportsRow } from './_components/games-row';
import { Crest, GameCard } from './_components/game-card';
import { GameSheet } from './_components/game-sheet';
import { bySport, FollowSheet } from './_components/follow-sheet';

const VIEWS = ['mine', 'all', 'tables', 'videos', 'networks'] as const;
type View = (typeof VIEWS)[number];
const EVERY = 'all';
const NO_NAMES: string[] = [];
const GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-4';

export function SportsPage({
  view: requested,
  league: requestedLeague,
  game: requestedGame,
}: {
  view?: string;
  /** The league whose table it opens on. */
  league?: string;
  /** The game whose page it opens on. */
  game?: string;
}) {
  const shown = useSportsShown();
  const { user } = useSession();
  const {
    follows,
    followsTeam,
    followsGame: mine,
    toggleTeam,
    toggleLeague,
    toggleName,
    toggleAlerts,
    setHideScores,
  } = useFollows();
  const { prefs } = useSportsPrefs();
  const fix = useFixChannel();
  const queryClient = useQueryClient();
  const detailsOf = useGameDetailsOptions();
  const replaysOf = useReplaysOptions();
  const names = follows.names ?? NO_NAMES;
  const leaguesQuery = useLeagues();
  const leagues = React.useMemo(
    () => leaguesQuery.data ?? [],
    [leaguesQuery.data]
  );
  const any =
    follows.teams.length > 0 || follows.leagues.length > 0 || names.length > 0;
  // Settled on opening, so following a first team doesn't swap the page.
  const [opensOn] = React.useState<View>(any ? 'mine' : 'all');
  const view: View = VIEWS.find((v) => v === requested) ?? opensOn;
  const [day, setDay] = React.useState(0);
  const [sport, setSport] = React.useState(EVERY);
  const [adjusting, setAdjusting] = React.useState(false);
  const [fixing, setFixing] = React.useState<SportsGame>();
  const [following, setFollowing] = React.useState(false);
  const [openId, setOpenId] = React.useState(requestedGame);
  React.useEffect(() => setOpenId(requestedGame), [requestedGame]);
  const now = useNow();
  const picker = useVersionPicker();
  const reminders = useReminders();
  const pins = usePins();
  const [region] = React.useState(viewerRegion);
  const hideScores = !!follows.hideScores;

  const ownLeagues = useFollowedLeagues(leagues);
  const asked = React.useMemo(() => {
    if (view === 'all')
      return leagues
        .filter((l) =>
          // Every league there is would bury the ones watched here; a sport's own list has them all.
          sport === EVERY
            ? l.regions.includes(region) || follows.leagues.includes(l.id)
            : l.sport === sport
        )
        .map((l) => l.id);
    return view === 'mine' ? ownLeagues : [];
  }, [view, sport, region, leagues, follows.leagues, ownLeagues]);
  const askedNames = view === 'mine' ? names : NO_NAMES;

  // My sports is all of each team and league, a week to begin with; the rest goes by the day.
  const weekly = view === 'mine';
  const from = dayAt(weekly ? 0 : day);
  const until = dayAt(weekly ? 1 : day + 1);
  const games = useGames(
    asked,
    weekly ? dayAt(-DAYS_BACK) : from,
    weekly ? dayAt(DAYS_AHEAD) : until,
    askedNames
  );
  const rowLeagues = React.useMemo(
    () => [
      ...follows.teams.map((team) => ({
        id: team.id,
        leagues: leaguesOfTeam(team, leagues),
        has: (g: SportsGame) =>
          g.home?.id === team.id || g.away?.id === team.id,
      })),
      ...follows.leagues.map((id) => ({
        id,
        leagues: [id],
        has: (g: SportsGame) => g.league === id,
      })),
    ],
    [follows.teams, follows.leagues, leagues]
  );
  const later = useLaterGames(
    weekly ? rowLeagues.map((row) => row.leagues) : [],
    weekly && !!games.data && !games.changing
  );
  const known = React.useMemo(
    () => withLater(games.data?.games ?? [], weekly ? later.games : []),
    [games.data, later.games, weekly]
  );
  const past = !weekly && day < 0;
  // Yesterday's games are over, so there is nothing to look for.
  const found = useGameChannels(
    past ? [] : asked,
    from,
    until,
    past ? NO_NAMES : askedNames
  );
  const inDay = (game: SportsGame) => game.start >= from && game.start < until;
  const open = known.find((g) => g.id === openId);
  // Another day's guides are read once a game of it is opened.
  const elsewhere =
    open && !inDay(open) && open.state === 'pre' ? open : undefined;
  const openDay = elsewhere
    ? new Date(elsewhere.start).setHours(0, 0, 0, 0)
    : 0;
  const otherDay = useGameChannels(
    elsewhere ? [elsewhere.league] : [],
    openDay,
    openDay + 86_400_000
  );
  const matches = found.data?.matches;
  const looking = !past && found.isLoading;
  const byId = new Map(leagues.map((l) => [l.id, l]));
  const nameOf = (league: string) =>
    byId.get(league)?.name ?? t`From your guide`;

  const listed = known.filter(
    (game) =>
      (view === 'all' ||
        follows.leagues.includes(game.league) ||
        !byId.has(game.league) ||
        mine(game)) &&
      // Kept while the channels are still looked through.
      (!prefs.onlyOnMine ||
        past ||
        !matches ||
        !inDay(game) ||
        !!matches[game.id] ||
        mine(game))
  );
  const filling = rowLeagues.map(({ id, leagues, has }) => ({
    id,
    leagues,
    ahead: weekly
      ? listed.filter((g) => g.state !== 'post' && !g.off && has(g)).length
      : 0,
  }));
  useFilled(filling, later);
  // Opened from home on one that is months off, which has yet to be read.
  React.useEffect(() => {
    if (!openId || open || !weekly) return;
    const league = openId.split(':')[0];
    const row = rowLeagues.find((r) => r.leagues.includes(league));
    if (row) later.further(row.leagues);
  });
  const ordered = [
    ...listed.filter(mine),
    ...listed.filter((game) => !mine(game)),
  ];
  const sections = [
    {
      id: 'live',
      title: t`On now`,
      games: ordered.filter((g) => g.state === 'in'),
    },
    {
      id: 'next',
      title: t`Coming up`,
      games: ordered.filter((g) => g.state === 'pre'),
    },
    {
      id: 'done',
      title: t`Finished`,
      games: ordered.filter((g) => g.state === 'post'),
    },
  ].filter((section) => section.games.length);

  const opening = (channel: BaseItemDto, game?: SportsGame) => {
    setOpenId(undefined);
    if (game) noteWatching(game, channel.Id!);
    rememberChannel(channel.Id);
  };
  const watch = (channel: BaseItemDto, game?: SportsGame) => {
    opening(channel, game);
    picker.play(channel);
  };
  const playback = usePlayback();
  const docked = !!playback?.mini && !!titleOf(playback);
  const wide = useMediaQuery('(min-width: 1024px)');
  const watchHere = (channel: BaseItemDto, game: SportsGame) => {
    opening(channel, game);
    playDocked({ itemId: channel.Id!, sourceId: '', startMs: 0 });
  };
  const bestOf = (game: SportsGame) => {
    const [best] = matches?.[game.id] ?? [];
    return watchable(game, now) && best?.kind === 'showing'
      ? best.channel
      : undefined;
  };
  const press = (game: SportsGame) => {
    const channel = prefs.autoplay && bestOf(game);
    if (channel) watch(channel, game);
    else setOpenId(game.id);
  };
  // Beside the games a video window fits; pressing plays already, holding opens the page.
  const hold = (game: SportsGame) => {
    const channel = bestOf(game);
    if (channel && wide && canPreview() && !prefs.autoplay)
      watchHere(channel, game);
    else setOpenId(game.id);
  };
  const countries = [
    ...new Set(
      Object.values(matches ?? {})
        .flat()
        .flatMap((c) => countryOf(c.channel) ?? [])
    ),
  ].sort();
  const notShowing = async (game: SportsGame, channel: BaseItemDto) => {
    const name = channel.Name ?? '';
    const undo = () =>
      void fix({ for: 'not', id: game.id, channel: null, start: game.start });
    try {
      await fix({
        for: 'not',
        id: game.id,
        channel: channel.Id!,
        start: game.start,
      });
      toast(t`${name} was taken off this game`, {
        action: { label: t`Undo`, onClick: undo },
      });
    } catch {
      toast.error(t`Could not save that`);
    }
  };

  const reminderOf = (game: SportsGame | undefined) =>
    game && reminders.list.find((r) => r.id === gameReminder(game));
  const saveReminder = (
    game: SportsGame,
    edit: Partial<Pick<Reminder, 'channelId' | 'channelName' | 'switches'>>
  ) => {
    const { told: _told, ...was } = reminderOf(game) ?? {};
    putReminders(user.Id!, [
      {
        channelId: '',
        channelName: '',
        switches: prefs.autoSwitch,
        ...was,
        ...edit,
        // Only this TV changes its channel for it.
        device: deviceId(),
        id: gameReminder(game),
        title: gameTitle(game),
        start: game.start,
        game: { id: game.id, league: game.league },
      },
    ]);
  };
  const remind = (game: SportsGame, channel?: BaseItemDto) => {
    const current = reminderOf(game);
    // The same again takes it off; another channel moves it there.
    if (current && (!channel || current.channelId === channel.Id)) {
      dropReminders(user.Id!, [current.id]);
      toast(t`Reminder removed`);
      return;
    }
    saveReminder(
      game,
      channel ? { channelId: channel.Id!, channelName: channel.Name ?? '' } : {}
    );
    const time = clockTime(game.start);
    toast.success(t`You'll be reminded at ${time}`);
  };
  const setSwitches = (game: SportsGame, switches: boolean) => {
    saveReminder(game, { switches });
    const time = clockTime(game.start);
    if (switches) toast.success(t`The TV will switch to it at ${time}`);
  };
  const pin = (game: SportsGame) =>
    toast(
      pins.toggle(game)
        ? t`Its score will stay on screen while you watch`
        : t`Score unpinned`
    );

  if (!shown)
    return (
      <PageMessage>
        <LuffyError title={t`No sports here`} className="mt-0">
          <p className="text-sm text-[--muted]">
            <Trans>
              Games are found on your own channels, so add an M3U or Xtream
              addon first.
            </Trans>
          </p>
        </LuffyError>
      </PageMessage>
    );

  const playVideo = (game: SportsGame, video: { url: string; title: string }) =>
    navigate(
      to.link(video.url, { name: hideScores ? gameTitle(game) : video.title })
    );
  /** The game's own highlights, else the show it is in; never a single moment of it. */
  const playHighlights = async (game: SportsGame) => {
    const [details, replays] = await Promise.all([
      queryClient.fetchQuery(detailsOf(game)).catch(() => undefined),
      queryClient.fetchQuery(replaysOf(game)).catch(() => undefined),
    ]);
    const video = wholeVideo(details?.videos);
    if (video) return playVideo(game, video);
    const [show] = replays?.shows ?? [];
    if (show) return picker.play(show.programme);
    if (!replays?.next && !replays?.matches.length)
      toast(t`No highlights of this game yet`);
    setOpenId(game.id);
  };
  const card = (game: SportsGame, dated = false) => (
    <GameCard
      key={game.id}
      game={game}
      league={byId.get(game.league)}
      leagueLogo={games.data?.logos[game.league]}
      day={dated ? dayName(dayOffset(game.start)) : undefined}
      channels={matches?.[game.id]}
      looking={looking && inDay(game)}
      followsTeam={followsTeam}
      hideScores={hideScores}
      reminded={!!reminderOf(game)}
      pinned={pins.pinned(game.id)}
      onOpen={() => press(game)}
      onHold={() => hold(game)}
      onHighlights={
        byId.get(game.league)?.highlights
          ? () => void playHighlights(game)
          : undefined
      }
    />
  );
  // The user's teams, then leagues, then what the guide has of names they follow.
  const rows: SportsRow[] = !weekly
    ? []
    : [
        ...follows.teams.map((team) => ({
          id: team.id,
          title: team.name,
          note: t`Team you follow`,
          logo: <Crest side={team} className="size-11" />,
          league: team.league,
          games: listed.filter(
            (g) => g.home?.id === team.id || g.away?.id === team.id
          ),
        })),
        ...follows.leagues.map((id) => ({
          id,
          title: nameOf(id),
          note: t`League you follow`,
          logo: (
            <LeagueLogo
              league={byId.get(id)}
              fallback={games.data?.logos[id]}
              className="size-11 rounded-lg"
            />
          ),
          league:
            byId.get(id)?.event && !id.startsWith('racing/') ? undefined : id,
          games: listed.filter((g) => g.league === id),
        })),
        {
          id: 'names',
          title: t`Names you follow`,
          note: names.join(', '),
          league: undefined,
          games: listed.filter((g) => !byId.has(g.league)),
        },
      ]
        .map((row) => ({ ...row, games: upTo(row.games, NEXT) }))
        .filter((row) => row.games.length);

  const loading =
    leaguesQuery.isLoading ||
    games.isLoading ||
    // A row opens on what is on now, so it waits for its own games.
    (weekly && games.changing) ||
    // Nothing this week, but there may be after it.
    (weekly && !rows.length && rowLeagues.some((r) => later.busy(r.leagues)));
  const failed =
    leaguesQuery.isError ||
    games.isError ||
    (!!games.data && !listed.length && games.data.failed.length > 0);
  return (
    <PageBody>
      <PageHeader
        title={t`Sports`}
        bar={
          <>
            <PillTabs
              name="sports-view"
              pick="press"
              options={[
                { value: 'mine' as View, label: t`My sports` },
                { value: 'all' as View, label: t`All games` },
                { value: 'tables' as View, label: t`Tables` },
                { value: 'videos' as View, label: t`Highlights` },
                { value: 'networks' as View, label: t`Networks` },
              ]}
              value={view}
              onChange={(next) => navigate(to.sports(next), { replace: true })}
            />
            {view === 'all' && (
              <FilterChip
                name="day"
                label={t`Day`}
                bare
                sections={[
                  {
                    options: Array.from(
                      { length: DAYS_BACK + DAYS_AHEAD + 1 },
                      (_, i) => i - DAYS_BACK
                    ).map((value) => ({ value, label: dayName(value) })),
                  },
                ]}
                value={day}
                onChange={setDay}
              />
            )}
            {view === 'all' && (
              <FilterChip
                name="sport"
                label={t`Sport`}
                bare
                sections={[
                  {
                    options: [
                      { value: EVERY, label: t`Every sport` },
                      ...bySport(leagues).map(([name]) => ({
                        value: name,
                        label: name,
                      })),
                    ],
                  },
                ]}
                value={sport}
                onChange={setSport}
              />
            )}
            <BarButton icon={<BiStar />} onClick={() => setFollowing(true)}>
              <Trans>Follow</Trans>
            </BarButton>
            <BarButton
              icon={hideScores ? <BiShow /> : <BiHide />}
              onClick={() => setHideScores(!hideScores)}
            >
              {hideScores ? t`Show scores` : t`Hide scores`}
            </BarButton>
            <BarButton icon={<BiCog />} onClick={() => setAdjusting(true)}>
              <Trans>Settings</Trans>
            </BarButton>
          </>
        }
      />
      <div className="flex items-start gap-8">
        <div className="min-w-0 flex-1 space-y-8">
          {view === 'tables' ? (
            <TablesView
              key={requestedLeague}
              opensOn={requestedLeague}
              leagues={leagues}
              mine={ownLeagues}
              followsTeam={followsTeam}
              onToggleTeam={toggleTeam}
              hideScores={hideScores}
            />
          ) : view === 'videos' ? (
            <VideosView
              leagues={leagues}
              mine={ownLeagues}
              hideScores={hideScores}
            />
          ) : view === 'networks' ? (
            <NetworksView onWatch={(channel) => watch(channel)} />
          ) : view === 'mine' && !any ? (
            <div className="space-y-4">
              <p className="text-[--muted]">
                <Trans>Follow teams or leagues to see their games here.</Trans>
              </p>
              <Button
                intent="white"
                className="rounded-full"
                onClick={() => setFollowing(true)}
              >
                <Trans>Pick teams</Trans>
              </Button>
            </div>
          ) : loading ? (
            <div className={GRID}>
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-[11.5rem] w-full rounded-xl" />
              ))}
            </div>
          ) : failed ? (
            <NothingHere
              text={<Trans>The scores service isn't answering.</Trans>}
              onRetry={() => {
                void leaguesQuery.refetch();
                void games.refetch();
              }}
            />
          ) : weekly && rows.length ? (
            rows.map((row) => (
              <GamesRow
                key={row.id}
                row={row}
                hideTable={hideScores}
                loadingMore={filling.some(
                  ({ id, leagues, ahead }) =>
                    id === row.id && ahead < NEXT && later.busy(leagues)
                )}
              >
                {row.games.map((game) => card(game, true))}
              </GamesRow>
            ))
          ) : !weekly && sections.length ? (
            sections.map((section, i) => (
              <section
                key={section.id}
                data-ui="game-section"
                data-name={section.id}
                data-nav-start={i === 0 || undefined}
                className="space-y-3"
              >
                <h2 className="text-xl font-semibold">{section.title}</h2>
                <div className={GRID}>
                  {section.games.map((game) => card(game))}
                </div>
              </section>
            ))
          ) : (
            <p className="text-[--muted]">
              {weekly ? (
                <Trans>None of what you follow has a game coming up.</Trans>
              ) : (
                <Trans>No games on this day.</Trans>
              )}
            </p>
          )}
        </div>
        {docked && wide && (
          <aside
            data-ui="sports-window"
            className="sticky top-[--top-bar] w-[min(34%,30rem)] flex-none space-y-3"
          >
            <Preview playing onPress={expandPlayback} />
            <Button
              size="sm"
              intent="gray-subtle"
              className="rounded-full"
              onClick={closePlayback}
            >
              <Trans>Close</Trans>
            </Button>
          </aside>
        )}
      </div>
      <GameSheet
        game={open}
        league={open ? nameOf(open.league) : ''}
        channels={
          open && (elsewhere ? otherDay.data?.matches : matches)?.[open.id]
        }
        looking={elsewhere ? otherDay.isLoading : looking}
        now={now}
        hideScores={hideScores}
        followsTeam={followsTeam}
        onToggleTeam={toggleTeam}
        reminder={reminderOf(open)}
        onRemind={(channel) => open && remind(open, channel)}
        onSwitches={(on) => open && setSwitches(open, on)}
        pinned={pins.pinned(open?.id)}
        onPin={() => open && pin(open)}
        alerting={
          !!open &&
          ((prefs.goalAlerts && mine(open)) ||
            !!follows.alerts?.some((a) => a.id === open.id))
        }
        onAlerts={() => open && toggleAlerts(open)}
        hasTable={!leagues.find((l) => l.id === open?.league)?.event}
        onFix={() => {
          setFixing(open);
          setOpenId(undefined);
        }}
        onNot={(channel) => open && void notShowing(open, channel)}
        onWatchHere={
          wide && canPreview()
            ? (channel) => open && watchHere(channel, open)
            : undefined
        }
        onWatch={(channel) => watch(channel, open)}
        // Closed first, as with a channel, or it stays over the player.
        onVideo={(video) => {
          setOpenId(undefined);
          if (open) playVideo(open, video);
        }}
        onProgramme={(programme) => {
          setOpenId(undefined);
          picker.play(programme);
        }}
        onClose={() => {
          // Opened from home for this game alone, so it goes back there, and
          // closing it first would take the focus home puts back.
          if (requestedGame) goBackInApp(to.sports(view));
          else setOpenId(undefined);
        }}
      />
      <FollowSheet
        open={following}
        onClose={() => setFollowing(false)}
        leagues={leagues}
        follows={follows}
        onToggleTeam={toggleTeam}
        onToggleLeague={toggleLeague}
        onToggleName={toggleName}
      />
      <FixDialog
        game={fixing}
        league={fixing ? nameOf(fixing.league) : ''}
        onClose={() => {
          // Back on the game it was opened from.
          setOpenId(fixing?.id);
          setFixing(undefined);
        }}
      />
      <SportsSettings
        open={adjusting}
        onClose={() => setAdjusting(false)}
        countries={countries}
      />
    </PageBody>
  );
}
