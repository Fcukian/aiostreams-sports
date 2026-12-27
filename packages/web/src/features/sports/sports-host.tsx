import { t } from '@lingui/core/macro';
import React from 'react';
import { cn } from '@aiostreams/ui/core/styling';
import { useSession } from '@/lib/jellyfin/session';
import { putReminders, remindersOf, useNow } from '@/features/live-tv/live-tv';
import { kept, union } from '@/lib/kept';
import {
  gameTitle,
  gameReminder,
  leaguesOfTeams,
  useFollows,
  useGames,
  useLeagues,
  useSportsShown,
  type SportsGame,
} from './sports';
import { useSportsPrefs } from './prefs';
import { scored, type ScoreAlert, type Scores } from './scoring';
import { useWatchedGame } from './watching';

const HOUR_MS = 3_600_000;
const SHOWN_MS = 7_000;
const NONE: SportsGame[] = [];

/** Team games a reminder was set for, so one taken off stays off. */
const offered = kept<string[]>(
  'sports-offered',
  'aiostreams-web-sports-offered',
  (here, there) => union(there, here).slice(-200)
);

/** Watches the scores of followed games while the app is open, for alerts and reminders. */
export function SportsHost() {
  const shown = useSportsShown();
  return shown ? <ScoreWatch /> : null;
}

function ScoreWatch() {
  const { user } = useSession();
  const userId = user.Id!;
  const { follows, followsGame: mine } = useFollows();
  const { prefs } = useSportsPrefs();
  const watched = useWatchedGame();
  // Reminders need telling of a game hours before it, scores only while it is on.
  const hour = Math.floor(useNow(60_000) / HOUR_MS) * HOUR_MS;
  const single = (follows.alerts ?? []).filter(
    (a) => hour - a.start < 12 * HOUR_MS
  );
  const teams =
    follows.teams.length > 0 && (prefs.goalAlerts || prefs.teamReminders);
  const leagues = useLeagues().data;
  const asked = [
    ...new Set([
      ...single.map((a) => a.league),
      ...(teams && leagues ? leaguesOfTeams(follows.teams, leagues) : []),
    ]),
  ];
  const games =
    useGames(asked, hour - 5 * HOUR_MS, hour + 24 * HOUR_MS).data?.games ??
    NONE;

  const [queue, setQueue] = React.useState<ScoreAlert[]>([]);
  const [seen] = React.useState<Scores>(() => new Map());
  const wanted = React.useRef<(game: SportsGame) => boolean>(() => false);
  wanted.current = (game) =>
    !follows.hideScores &&
    game.id !== watched?.id &&
    ((prefs.goalAlerts && mine(game)) || single.some((a) => a.id === game.id));
  React.useEffect(() => {
    // Each is noted whether it is told of or not, so an alert turned on later starts from now.
    const fresh = scored(seen, games).filter((a) => wanted.current(a.game));
    if (fresh.length) setQueue((old) => [...old, ...fresh].slice(0, 8));
  }, [games, seen]);
  const [alert] = queue;
  React.useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => setQueue((old) => old.slice(1)), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [alert]);

  const mineRef = React.useRef(mine);
  mineRef.current = mine;
  const { teamReminders } = prefs;
  React.useEffect(() => {
    if (!teamReminders) return;
    const now = Date.now();
    const known = offered.get(userId) ?? [];
    const next = games.filter(
      (game) =>
        game.state === 'pre' &&
        game.start > now &&
        mineRef.current(game) &&
        !known.includes(game.id)
    );
    if (!next.length) return;
    const ids = next.map((g) => g.id);
    offered.change(userId, (now) => union(now, ids).slice(-200));
    const current = remindersOf(userId);
    putReminders(
      userId,
      next
        .filter((game) => !current.some((r) => r.id === gameReminder(game)))
        .map((game) => ({
          id: gameReminder(game),
          title: gameTitle(game),
          start: game.start,
          channelId: '',
          channelName: '',
          game: { id: game.id, league: game.league },
        }))
    );
  }, [games, teamReminders, userId]);

  return alert ? <AlertCard key={alert.game.id} alert={alert} /> : null;
}

function AlertCard({ alert: { game, kind, side } }: { alert: ScoreAlert }) {
  const { home, away } = game;
  if (!home || !away) return null;
  const who = (side && game[side]?.shortName) ?? '';
  return (
    <div
      role="status"
      data-ui="score-alert"
      className="pointer-events-none fixed end-[max(1.5rem,env(safe-area-inset-right))] top-[max(1.5rem,env(safe-area-inset-top))] z-[90] w-72 overflow-hidden rounded-xl border border-white/15 bg-gray-950/95 text-white shadow-2xl animate-in fade-in slide-in-from-right"
    >
      <p className="flex justify-between gap-3 px-3 py-2 text-sm font-bold">
        <span className="truncate">
          {kind === 'end' ? t`Full time` : t`${who} score!`}
        </span>
        {kind === 'score' && (
          <span className="flex-none font-medium tabular-nums text-gray-300">
            {game.detail}
          </span>
        )}
      </p>
      {([home, away] as const).map((team, i) => (
        <p
          key={team.id}
          className={cn(
            'flex justify-between px-3 py-1.5 font-semibold',
            side && (side === 'home') !== (i === 0) && 'opacity-70'
          )}
          style={{
            backgroundColor: `color-mix(in srgb, ${team.color ?? 'transparent'} 55%, black)`,
          }}
        >
          <span className="truncate">{team.name}</span>
          <span className="tabular-nums">{team.score}</span>
        </p>
      ))}
    </div>
  );
}
