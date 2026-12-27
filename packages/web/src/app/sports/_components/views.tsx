import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BiStar } from 'react-icons/bi';
import type { GameVideo } from '@aiostreams/core';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { FilterChip } from '@/components/filter-bar';
import { CachedImage } from '@/components/cached-image';
import { posterUrl } from '@/lib/artwork/urls';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import {
  LeagueTable,
  VIDEO_GRID,
  VideoCard,
} from '@/features/sports/game-panels';
import {
  fromGuide,
  type SportsLeague,
  type SportsTeam,
} from '@/features/sports/sports';
import { useSportsPrefs } from '@/features/sports/prefs';
import { askSports } from '@/features/sports/relay';
import { bySport } from './follow-sheet';

function LeagueChip({
  leagues,
  mine,
  value,
  onChange,
}: {
  leagues: SportsLeague[];
  mine: string[];
  value: string;
  onChange(id: string): void;
}) {
  const own = leagues.filter((l) => mine.includes(l.id));
  return (
    <FilterChip
      name="league"
      label={t`League`}
      bare
      sections={[
        ...(own.length ? [[t`Yours`, own] as const] : []),
        ...bySport(leagues),
      ].map(([title, list]) => ({
        title,
        options: list.map((l) => ({ value: l.id, label: l.name })),
      }))}
      value={value}
      onChange={onChange}
    />
  );
}

/** Any league's table, the user's own first. */
export function TablesView({
  opensOn,
  leagues,
  mine,
  followsTeam,
  onToggleTeam,
  hideScores,
}: {
  opensOn?: string;
  leagues: SportsLeague[];
  mine: string[];
  followsTeam(id: string): boolean;
  onToggleTeam(team: SportsTeam): void;
  hideScores: boolean;
}) {
  const kept = leagues.filter(
    (l) => !fromGuide(l.id) && (!l.event || l.id.startsWith('racing/'))
  );
  const [picked, setPicked] = React.useState<string>();
  const league =
    picked ??
    opensOn ??
    kept.find((l) => mine.includes(l.id))?.id ??
    'soccer/eng.1';
  if (hideScores)
    return (
      <p className="text-[--muted]">
        <Trans>Tables give results away, so they wait for Show scores.</Trans>
      </p>
    );
  const teams = !kept.find((l) => l.id === league)?.event;
  return (
    <div className="max-w-3xl space-y-4">
      <LeagueChip
        leagues={kept}
        mine={mine}
        value={league}
        onChange={setPicked}
      />
      {teams && (
        <p className="flex items-center gap-2 text-sm text-[--muted]">
          <BiStar aria-hidden />
          <Trans>Press a team to follow it.</Trans>
        </p>
      )}
      <LeagueTable
        league={league}
        mine={followsTeam}
        onRow={
          teams
            ? ({ id, name, logo }) =>
                onToggleTeam({ id, name, shortName: name, logo, league })
            : undefined
        }
      />
    </div>
  );
}

/** Leagues' latest highlights. */
export function VideosView({
  leagues,
  mine,
  hideScores,
}: {
  leagues: SportsLeague[];
  mine: string[];
  hideScores: boolean;
}) {
  const { client } = useSession();
  const kept = leagues.filter((l) => !fromGuide(l.id));
  const [picked, setPicked] = React.useState<string>();
  const own = kept.filter((l) => mine.includes(l.id)).map((l) => l.id);
  const asked = picked
    ? [picked]
    : own.length
      ? own.slice(0, 8)
      : ['soccer/eng.1'];
  const clips = useQuery({
    queryKey: [...useKey(), 'sports-clips', asked.join()],
    queryFn: () =>
      askSports<{ clips: GameVideo[] }>(client, '/AIOStreams/Sports/Clips', {
        Leagues: asked.join(),
      }),
    staleTime: 10 * 60_000,
  });
  return (
    <div className="space-y-4">
      <LeagueChip
        leagues={kept}
        mine={mine}
        value={picked ?? asked[0]}
        onChange={setPicked}
      />
      {clips.isLoading ? (
        <div className={VIDEO_GRID}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-video rounded-lg" />
          ))}
        </div>
      ) : clips.data?.clips.length ? (
        <div className={VIDEO_GRID}>
          {clips.data.clips.slice(0, 48).map((video) => (
            <VideoCard key={video.id} video={video} hideTitle={hideScores} />
          ))}
        </div>
      ) : (
        <p className="text-[--muted]">
          <Trans>No videos from this league right now.</Trans>
        </p>
      )}
    </div>
  );
}

/** Leagues' own TV channels, those the user has. */
export function NetworksView({
  onWatch,
}: {
  onWatch(channel: BaseItemDto): void;
}) {
  const { client } = useSession();
  const { region } = useSportsPrefs().prefs;
  const networks = useQuery({
    queryKey: [...useKey(), 'live-channels', 'networks', region],
    queryFn: async () =>
      (
        await client.get<{
          networks: { name: string; channel: BaseItemDto }[];
        }>('/AIOStreams/Sports/Networks', { Region: region || undefined })
      ).networks,
    staleTime: 5 * 60_000,
  });
  if (networks.isLoading)
    return <Skeleton className="h-40 w-full rounded-xl" />;
  if (!networks.data?.length)
    return (
      <p className="text-[--muted]">
        <Trans>
          None of your channels belong to a league, as NFL Network or LaLiga TV
          do.
        </Trans>
      </p>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {networks.data.map(({ name, channel }) => {
        const logo = posterUrl(client, channel, { maxWidth: 160 });
        return (
          <button
            key={name}
            type="button"
            data-ui="league-network"
            onClick={() => onWatch(channel)}
            className="flex items-center gap-4 rounded-xl bg-gray-900 p-4 text-start hover:brightness-125"
          >
            <span className="flex h-12 w-20 flex-none items-center justify-center rounded-lg bg-white/5 p-1">
              {logo && (
                <CachedImage
                  src={logo}
                  alt=""
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 font-semibold">
                <span className="truncate">{name}</span>
                <ChannelMarks channel={channel} />
              </span>
              <span className="block truncate text-sm text-[--muted]">
                {channel.CurrentProgram?.Name ?? channel.Name}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
