import React from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  GameDetails,
  SportsTable,
  SportsGame,
  SportsLeague,
  SportsTeam,
  GameSide,
} from '@aiostreams/core';
import { holdBack, type Held } from './hold-back';
import { useSportsPrefs } from './prefs';
import { viewerRegion } from './region';
import { askSports } from './relay';
import { useSession } from '@/lib/jellyfin/session';
import { useKey, useLiveTvView } from '@/lib/jellyfin/queries';
import { useFeature } from '@/lib/jellyfin/server-info';
import { kept, union, useKept } from '@/lib/kept';
import type { BaseItemDto } from '@/lib/jellyfin/types';

export type { SportsGame, SportsLeague, SportsTeam, GameSide };

/** A channel of the user's that has a game on, or might. */
export interface GameChannel {
  kind: 'showing' | 'maybe';
  /** Put right by the user. */
  picked?: boolean;
  channel: BaseItemDto;
  programme?: BaseItemDto;
}

/** Games are found on the user's own channels, so without any there is nothing to watch. */
export function useSportsShown(): boolean {
  const offered = useFeature('sports');
  return !!useLiveTvView().data && offered;
}

export interface Follows {
  leagues: string[];
  teams: SportsTeam[];
  hideScores?: boolean;
  /** Players, fighters and events to look for in the guide. */
  names?: string[];
  /** Single games to tell of every score in. */
  alerts?: { id: string; league: string; start: number }[];
}

const NONE: Follows = { leagues: [], teams: [] };
const byId = (item: { id: string }) => item.id;
const stored = kept<Follows>(
  'sports-follows',
  'aiostreams-web-sports',
  (here, there) => ({
    ...here,
    ...there,
    leagues: union(there?.leagues, here.leagues),
    teams: union(there?.teams, here.teams, byId),
    names: union(there?.names, here.names),
    alerts: union(there?.alerts, here.alerts, byId),
  })
);
const followsOf = (userId: string): Follows => ({
  ...NONE,
  ...stored.get(userId),
});

/** With `item` in it or not, whatever another device made of the list since. */
const having = <T>(
  list: T[] = [],
  item: T,
  on: boolean,
  keyOf: (item: T) => unknown = (one) => one
): T[] => [
  ...list.filter((other) => keyOf(other) !== keyOf(item)),
  ...(on ? [item] : []),
];

export function useFollows() {
  const { user } = useSession();
  const userId = user.Id!;
  const follows = useKept(stored, userId, followsOf);
  const change = (edit: (now: Follows) => Partial<Follows>) =>
    stored.change(userId, (was) => {
      const now = { ...NONE, ...was };
      return { ...now, ...edit(now) };
    });
  const followsTeam = (id: string | undefined) =>
    !!id && follows.teams.some((team) => team.id === id);
  return {
    follows,
    followsTeam,
    /** A game of a team they follow. */
    followsGame: (game: SportsGame) =>
      followsTeam(game.home?.id) || followsTeam(game.away?.id),
    toggleTeam(team: SportsTeam) {
      const on = !followsTeam(team.id);
      change((now) => ({ teams: having(now.teams, team, on, byId) }));
    },
    toggleLeague(id: string) {
      const on = !follows.leagues.includes(id);
      change((now) => ({ leagues: having(now.leagues, id, on) }));
    },
    toggleName(name: string) {
      const on = !follows.names?.includes(name);
      change((now) => ({ names: having(now.names, name, on) }));
    },
    /** Alerts for one game, whoever plays in it. */
    toggleAlerts({ id, league, start }: SportsGame) {
      const on = !follows.alerts?.some((a) => a.id === id);
      change((now) => ({
        alerts: having(
          now.alerts?.filter((a) => Date.now() - a.start < 12 * 3_600_000),
          { id, league, start },
          on,
          byId
        ),
      }));
    },
    setHideScores: (hideScores: boolean) => change(() => ({ hideScores })),
  };
}

/** The leagues they follow, and those their teams can play in. */
export function useFollowedLeagues(leagues: SportsLeague[] | undefined) {
  const { follows } = useFollows();
  return React.useMemo(
    () =>
      leagues
        ? union(follows.leagues, [
            ...new Set(leaguesOfTeams(follows.teams, leagues)),
          ])
        : [],
    [follows.leagues, follows.teams, leagues]
  );
}

export function useLeagues() {
  const { client } = useSession();
  return useQuery({
    queryKey: [...useKey(), 'sports-leagues'],
    queryFn: async () =>
      (
        await client.get<{ leagues: SportsLeague[] }>(
          '/AIOStreams/Sports/Leagues'
        )
      ).leagues,
    staleTime: 60 * 60_000,
  });
}

export function useTeams(league: string | undefined) {
  const { client } = useSession();
  return useQuery({
    queryKey: [...useKey(), 'sports-teams', league],
    queryFn: async () =>
      (
        await askSports<{ teams: SportsTeam[] }>(
          client,
          '/AIOStreams/Sports/Teams',
          {
            Leagues: league,
          }
        )
      ).teams,
    enabled: !!league,
    staleTime: 60 * 60_000,
  });
}

/** What a followed team can play in: its own country's leagues and cups, and Europe's. */
export function leaguesOfTeam(
  team: SportsTeam,
  leagues: SportsLeague[]
): string[] {
  const own = leagues.find((league) => league.id === team.league);
  if (!own) return [];
  return leagues
    .filter(
      (league) =>
        league.id === own.id ||
        (!!own.region &&
          league.sport === own.sport &&
          !league.women === !own.women &&
          (league.region === own.region ||
            (league.region === 'europe' && !!own.european)))
    )
    .map((league) => league.id);
}

export const leaguesOfTeams = (teams: SportsTeam[], leagues: SportsLeague[]) =>
  teams.flatMap((team) => leaguesOfTeam(team, leagues));

/** What a game's reminder goes by. */
export const gameReminder = (game: SportsGame) => `game:${game.id}`;

export { viewerRegion };

const SCORES_MS = 30_000;
/** Games whose page was opened, which shows at once the first time. */
const detailsSeen = new Set<string>();
const LATER_MS = 5 * 60_000;

/** A game about to begin counts, so its first score isn't minutes late. */
const moving = (games: SportsGame[] | undefined) =>
  !!games?.some(
    (game) =>
      game.state === 'in' ||
      (game.state === 'pre' && game.start < Date.now() + LATER_MS)
  );

const live = (a: SportsGame, b: SportsGame) =>
  a.state === b.state &&
  a.detail === b.detail &&
  a.home?.score === b.home?.score &&
  a.away?.score === b.away?.score;
const heldGames: Held<SportsGame> = new Map();

/** The games with their scores held back by the user's delay. */
function useDelayed(games: SportsGame[] | undefined) {
  const { prefs } = useSportsPrefs();
  const [due, setDue] = React.useState(0);
  const { shown, next } = React.useMemo(() => {
    const now = Date.now();
    let next = Infinity;
    const shown = games?.map((game) => {
      // Only what is near its game can give anything away.
      if (Math.abs(now - game.start) > 12 * 3_600_000) return game;
      const held = holdBack(
        heldGames,
        game.id,
        game,
        live,
        prefs.scoreDelay * 1000,
        now
      );
      next = Math.min(next, held.next ?? Infinity);
      return held.value;
    });
    return { shown, next };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again as the next is due
  }, [games, prefs.scoreDelay, due]);
  React.useEffect(() => {
    if (next === Infinity) return;
    const timer = setTimeout(
      () => setDue((n) => n + 1),
      Math.max(500, next - Date.now())
    );
    return () => clearTimeout(timer);
  }, [next, due]);
  return shown;
}

export const fromGuide = (league: string) => league.startsWith('guide/');

function useGamesOf(
  leagues: string[],
  followed: string[],
  from: number,
  to: number
) {
  const { client } = useSession();
  const ids = [...leagues].sort().join();
  const names = [...followed].sort().join();
  return useQuery({
    queryKey: [...useKey(), 'sports-games', ids, names, from, to],
    queryFn: ({ signal }) =>
      askSports<{
        games: SportsGame[];
        failed: string[];
        logos?: Record<string, string>;
      }>(
        client,
        '/AIOStreams/Sports/Games',
        {
          Leagues: ids,
          Names: names || undefined,
          From: new Date(from).toISOString(),
          To: new Date(to).toISOString(),
        },
        signal
      ),
    enabled: !!ids || !!names,
    staleTime: 20_000,
    // With nothing to ask for, what was asked for before isn't an answer.
    placeholderData: ids || names ? keepPreviousData : undefined,
    refetchInterval: (query) =>
      !fromGuide(ids) && moving(query.state.data?.games) ? SCORES_MS : LATER_MS,
  });
}

const NO_NAMES: string[] = [];

/** The feed's games, and apart from them the slower ones found in the guide. */
export function useGames(
  leagues: string[],
  from: number,
  to: number,
  names = NO_NAMES
) {
  const feed = useGamesOf(
    leagues.filter((id) => !fromGuide(id)),
    NO_NAMES,
    from,
    to
  );
  const guide = useGamesOf(leagues.filter(fromGuide), names, from, to);
  const [fed, found] = [feed.data, guide.data];
  const all = React.useMemo(
    () =>
      fed || found
        ? [...(fed?.games ?? []), ...(found?.games ?? [])].sort(
            (a, b) => a.start - b.start
          )
        : undefined,
    [fed, found]
  );
  const games = useDelayed(all);
  const data = React.useMemo(
    () =>
      games && {
        games,
        failed: fed?.failed ?? [],
        logos: fed?.logos ?? {},
      },
    [games, fed]
  );
  return {
    data,
    isLoading: feed.isLoading || (guide.isLoading && !data?.games.length),
    /** Still showing what was asked for before. */
    changing: feed.isPlaceholderData || guide.isPlaceholderData,
    isError: feed.isError,
    refetch: () => Promise.all([feed.refetch(), guide.refetch()]),
  };
}

/** How often the channels are asked for again while the server reads the rest. */
const READING_MS = 4_000;
/** In a row, should the server never finish. */
const MOST_ASKS = 15;

export function useGameChannels(
  leagues: string[],
  from: number,
  to: number,
  followed = NO_NAMES
) {
  const { client } = useSession();
  const { prefs } = useSportsPrefs();
  const own = [...followed].sort().join();
  const names = [...leagues].sort().join();
  return useQuery({
    queryKey: [
      ...useKey(),
      'sports-channels',
      names,
      own,
      prefs.region,
      from,
      to,
    ],
    queryFn: ({ signal }) =>
      askSports<{
        matches: Record<string, GameChannel[]>;
        searched: number;
        /** Channels are still being read, so more may be found. */
        reading?: boolean;
      }>(
        client,
        '/AIOStreams/Sports/Channels',
        {
          Leagues: names,
          Names: own || undefined,
          Region: prefs.region || undefined,
          From: new Date(from).toISOString(),
          To: new Date(to).toISOString(),
        },
        signal
      ),
    enabled: !!names || !!own,
    staleTime: 5 * 60_000,
    refetchInterval: ({ state }) =>
      state.data?.reading && state.dataUpdateCount % MOST_ASKS
        ? READING_MS
        : false,
  });
}

/** The country a channel's name begins with, as `UK: BBC One`. */
export const countryOf = (channel: BaseItemDto) =>
  /^\s*[[(|]?([A-Z]{2,3})[\])|]?\s*[:|-]/.exec(channel.Name ?? '')?.[1];

/** How a game's page is asked for. */
export function useGameDetailsOptions() {
  const { client } = useSession();
  const { scoreDelay } = useSportsPrefs().prefs;
  const key = useKey();
  return (game: SportsGame) => ({
    queryKey: [...key, 'sports-details', game.id, game.state],
    queryFn: async () => {
      // Held back with the score, so neither tells of a goal before it is seen.
      if (game.state === 'in' && scoreDelay && detailsSeen.has(game.id))
        await new Promise((done) => setTimeout(done, scoreDelay * 1000));
      const details = await askSports<GameDetails>(
        client,
        '/AIOStreams/Sports/Details',
        {
          Leagues: game.league,
          Game: game.id,
          Start: new Date(game.start).toISOString(),
        }
      );
      detailsSeen.add(game.id);
      return details;
    },
    retry: false,
    staleTime: 30_000,
  });
}

export function useGameDetails(game: SportsGame) {
  const options = useGameDetailsOptions();
  return useQuery({
    ...options(game),
    enabled: !fromGuide(game.league),
    refetchInterval: game.state === 'in' ? 60_000 : false,
  });
}

/** A programme of the user's that shows a finished game, kept by its channel. */
export interface GameReplay {
  channel: BaseItemDto;
  programme: BaseItemDto;
}

export interface GameReplays {
  /** Highlights shows it is in, as Match of the Day. */
  shows: GameReplay[];
  matches: GameReplay[];
  /** Its first show, where it hasn't been on yet. */
  next?: GameReplay;
}

/** How a finished game's replays on the user's channels are asked for. */
export function useReplaysOptions() {
  const { client } = useSession();
  const { region } = useSportsPrefs().prefs;
  const key = useKey();
  return (game: SportsGame) => ({
    queryKey: [...key, 'sports-replays', game.id, game.state, region],
    queryFn: () =>
      askSports<GameReplays>(client, '/AIOStreams/Sports/Replays', {
        Leagues: game.league,
        Game: game.id,
        Start: new Date(game.start).toISOString(),
        Region: region || undefined,
      }),
    enabled: game.state === 'post' && !fromGuide(game.league),
    retry: false,
    staleTime: 10 * 60_000,
  });
}

export function useTable(league: string | undefined) {
  const { client } = useSession();
  return useQuery({
    queryKey: [...useKey(), 'sports-table', league],
    queryFn: () =>
      askSports<SportsTable>(client, '/AIOStreams/Sports/Table', {
        Leagues: league,
      }),
    enabled: !!league && !fromGuide(league),
    retry: false,
    staleTime: 15 * 60_000,
  });
}

/** Puts right by hand which channel shows a game, a team or a league. */
export function useFixChannel() {
  const { client } = useSession();
  const queries = useQueryClient();
  const key = useKey();
  return async (edit: {
    for: 'game' | 'team' | 'league' | 'not';
    id: string;
    channel: string | null;
    start?: number;
  }) => {
    await client.post('/AIOStreams/Sports/Fix', edit);
    await queries.invalidateQueries({ queryKey: [...key, 'sports-channels'] });
  };
}

/** A game as it stands now and the channels it is on, best first; undefined where the server can't say. */
export function useGameLookup() {
  const { client } = useSession();
  const { region } = useSportsPrefs().prefs;
  return React.useCallback(
    async (
      wanted: { id: string; league: string },
      start: number
    ): Promise<{ game: SportsGame; channels: GameChannel[] } | undefined> => {
      const query = {
        Leagues: wanted.league,
        Region: region || undefined,
        From: new Date(start - 2 * 3_600_000).toISOString(),
        To: new Date(start + 22 * 3_600_000).toISOString(),
      };
      const [listed, found] = await Promise.all([
        askSports<{ games: SportsGame[] }>(
          client,
          '/AIOStreams/Sports/Games',
          query
        ),
        askSports<{ matches: Record<string, GameChannel[]> }>(
          client,
          '/AIOStreams/Sports/Channels',
          query
        ),
      ]);
      const game = listed.games.find((g) => g.id === wanted.id);
      return (
        game && {
          game,
          channels: found.matches[wanted.id] ?? [],
        }
      );
    },
    [client, region]
  );
}

export const gameTitle = (game: SportsGame) =>
  game.home && game.away
    ? `${game.home.name} v ${game.away.name}`
    : (game.title ?? '');

/** On now, or near enough to start for its channel to be worth opening. */
export const watchable = (game: SportsGame, now: number) =>
  !game.off &&
  (game.state === 'in' ||
    (game.state === 'pre' && game.start - 15 * 60_000 <= now));
