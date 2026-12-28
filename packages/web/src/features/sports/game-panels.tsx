import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiFootball,
  BiPlay,
  BiSolidRectangle,
  BiTime,
  BiTransferAlt,
} from 'react-icons/bi';
import type {
  GameDetails,
  GameLineup,
  GameMoment,
  GameVideo,
  SportsTable,
  TableGroup,
} from '@aiostreams/core';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { cn } from '@aiostreams/ui/core/styling';
import { CachedImage } from '@/components/cached-image';
import { PillTabs } from '@/components/pill-tabs';
import { navigate, to } from '@/lib/paths';
import { useGameDetails, useTable, type SportsGame } from './sports';

const HOME = '#e5484d';
const AWAY = '#5b8def';
/** A side's colour, lightened as many are near black. */
const colorOf = (game: SportsGame, side: 'home' | 'away') =>
  `color-mix(in srgb, ${game[side]?.color ?? (side === 'home' ? HOME : AWAY)} 75%, white)`;

function Stats({ game, details }: { game: SportsGame; details: GameDetails }) {
  return (
    <div className="space-y-3">
      {details.stats.map((stat) => {
        const total = (stat.homeValue ?? 0) + (stat.awayValue ?? 0);
        const share = total ? ((stat.homeValue ?? 0) / total) * 100 : 50;
        return (
          <div key={stat.label} data-ui="game-stat">
            <div className="flex justify-between text-sm">
              <span className="font-bold tabular-nums">{stat.home}</span>
              <span className="text-[--muted]">{stat.label}</span>
              <span className="font-bold tabular-nums">{stat.away}</span>
            </div>
            <div className="mt-1 flex h-1.5 gap-1" aria-hidden>
              <span
                className="rounded-full"
                style={{
                  width: `${Math.min(97, Math.max(3, share))}%`,
                  backgroundColor: colorOf(game, 'home'),
                }}
              />
              <span
                className="flex-1 rounded-full"
                style={{ backgroundColor: colorOf(game, 'away') }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function pauseName(kind: GameMoment['kind']): string | undefined {
  switch (kind) {
    case 'half':
      return t`Half time`;
    case 'second':
      return t`Second half`;
    case 'extra':
      return t`Extra time`;
    case 'penalties':
      return t`Penalties`;
    case 'full':
      return t`Full time`;
    default:
      return undefined;
  }
}

function MomentIcon({ kind }: { kind: GameMoment['kind'] }) {
  switch (kind) {
    case 'goal':
      return <BiFootball className="size-5" aria-label={t`Score`} />;
    case 'yellow':
      return (
        <BiSolidRectangle
          className="size-5 rotate-90 text-yellow-300"
          aria-label={t`Yellow card`}
        />
      );
    case 'red':
      return (
        <BiSolidRectangle
          className="size-5 rotate-90 text-red-500"
          aria-label={t`Red card`}
        />
      );
    case 'sub':
      return (
        <BiTransferAlt
          className="size-5 text-[--muted]"
          aria-label={t`Substitution`}
        />
      );
    default:
      return <BiTime className="size-5" aria-hidden />;
  }
}

function Moments({ moments }: { moments: GameMoment[] }) {
  return (
    <ol className="space-y-1">
      {/* The latest is what someone opening this wants. */}
      {[...moments].reverse().map((moment, i) => {
        const pause = pauseName(moment.kind);
        const { other } = moment;
        if (pause)
          return (
            <li
              key={i}
              className="py-1 text-center text-xs font-semibold text-[--muted]"
            >
              {pause}
            </li>
          );
        const away = moment.side === 'away';
        return (
          <li
            key={i}
            data-ui="game-moment"
            data-kind={moment.kind}
            className={cn(
              'flex items-center gap-3 text-sm',
              away && 'flex-row-reverse text-end'
            )}
          >
            <span className="w-12 flex-none text-center tabular-nums text-[--muted]">
              {moment.clock}
            </span>
            <MomentIcon kind={moment.kind} />
            <span className="min-w-0">
              <span className={cn(moment.kind === 'goal' && 'font-bold')}>
                {moment.who}
                {moment.own && ` (${t`own goal`})`}
                {moment.score && (
                  <span className="mx-2 tabular-nums">{moment.score}</span>
                )}
              </span>
              {(other || moment.note) && (
                <span className="block text-xs text-[--muted]">
                  {[
                    moment.note,
                    other &&
                      (moment.kind === 'sub'
                        ? t`for ${other}`
                        : t`from ${other}`),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Lineups({
  game,
  lineups,
}: {
  game: SportsGame;
  lineups: GameLineup[];
}) {
  return (
    <div className="grid grid-cols-2 gap-6">
      {(['home', 'away'] as const).map((side) => {
        const lineup = lineups.find((l) => l.side === side);
        return (
          <div key={side} className="min-w-0 text-sm">
            <h4 className="font-bold">
              {[game[side]?.shortName, lineup?.formation]
                .filter(Boolean)
                .join(' · ')}
            </h4>
            {lineup ? (
              <>
                <ul className="mt-1">
                  {lineup.starters.map((name) => (
                    <li key={name} className="truncate leading-6">
                      {name}
                    </li>
                  ))}
                </ul>
                {lineup.bench.length > 0 && (
                  <>
                    <h5 className="mt-2 text-xs font-semibold text-[--muted]">
                      <Trans>Bench</Trans>
                    </h5>
                    <ul className="text-[--muted]">
                      {lineup.bench.map((name) => (
                        <li key={name} className="truncate leading-6">
                          {name}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            ) : (
              <p className="text-[--muted]">
                <Trans>Not out yet</Trans>
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Leaders({
  game,
  details,
}: {
  game: SportsGame;
  details: GameDetails;
}) {
  return (
    <div className="grid grid-cols-2 gap-6">
      {(['home', 'away'] as const).map((side) => (
        <div key={side} className="min-w-0 space-y-2">
          <h4 className="text-sm font-bold">{game[side]?.shortName}</h4>
          {details.leaders
            .filter((leader) => leader.side === side)
            .map((leader) => (
              <div
                key={leader.category}
                className="flex items-center gap-3 text-sm"
              >
                <span className="size-10 flex-none overflow-hidden rounded-full bg-white/10">
                  {leader.photo && (
                    <CachedImage
                      src={leader.photo}
                      alt=""
                      className="size-full object-cover"
                    />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {leader.name}
                  </span>
                  <span className="block truncate text-xs text-[--muted]">
                    {leader.category} · {leader.value}
                  </span>
                </span>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

function Chance({ game, details }: { game: SportsGame; details: GameDetails }) {
  const { chance, chances } = details;
  if (!chance) return null;
  const parts = [
    {
      name: game.home?.shortName,
      share: chance.home,
      color: colorOf(game, 'home'),
    },
    ...(chance.draw
      ? [{ name: t`Draw`, share: chance.draw, color: '#6b7280' }]
      : []),
    {
      name: game.away?.shortName,
      share: chance.away,
      color: colorOf(game, 'away'),
    },
  ];
  const line = chances
    .map(
      (home, i) =>
        `${i ? 'L' : 'M'}${(i / Math.max(1, chances.length - 1)) * 100},${(1 - home) * 40}`
    )
    .join('');
  return (
    <div className="space-y-4">
      <div className="flex h-3 gap-1" aria-hidden>
        {parts.map((part) => (
          <span
            key={part.name}
            className="rounded-full"
            style={{ width: `${part.share}%`, backgroundColor: part.color }}
          />
        ))}
      </div>
      <dl className="flex justify-between text-sm">
        {parts.map((part) => (
          <div key={part.name}>
            <dt className="text-[--muted]">{part.name}</dt>
            <dd className="text-lg font-bold tabular-nums">
              {Math.round(part.share)}%
            </dd>
          </div>
        ))}
      </dl>
      {chances.length > 1 && (
        <figure>
          <svg
            viewBox="0 0 100 40"
            preserveAspectRatio="none"
            className="h-24 w-full"
            aria-hidden
          >
            <path
              d="M0,20L100,20"
              stroke="rgb(255 255 255 / .2)"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={line}
              fill="none"
              stroke="white"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <figcaption className="text-xs text-[--muted]">
            <Trans>Up is home, down is away, from the start until now.</Trans>
          </figcaption>
        </figure>
      )}
    </div>
  );
}

const RESULT: Record<string, string> = {
  W: 'bg-green-700',
  L: 'bg-red-800',
};

function Form({ game, details }: { game: SportsGame; details: GameDetails }) {
  return (
    <div className="space-y-5">
      {details.form.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-[--muted]">
            <Trans>Last five, latest on the right</Trans>
          </h4>
          {details.form.map(({ side, results }) => (
            <div key={side} className="flex items-center gap-2 text-sm">
              <span className="w-32 truncate font-medium">
                {game[side]?.shortName}
              </span>
              {results.map((result, i) => (
                <span
                  key={i}
                  className={cn(
                    'flex size-6 items-center justify-center rounded text-xs font-bold',
                    RESULT[result] ?? 'bg-white/20'
                  )}
                >
                  {result}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
      {details.meetings.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-[--muted]">
            <Trans>When they last met</Trans>
          </h4>
          {details.meetings.map((meeting, i) => (
            <p key={i} className="flex gap-4 text-sm">
              <span className="w-24 flex-none text-[--muted]">
                {meeting.date &&
                  new Date(meeting.date).toLocaleDateString(undefined, {
                    month: 'short',
                    year: 'numeric',
                  })}
              </span>
              {meeting.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Info({ info }: { info: GameDetails['info'] }) {
  const { celsius } = info;
  const rows: [string, string | undefined][] = [
    [t`Ground`, [info.venue, info.city].filter(Boolean).join(', ')],
    [t`Referee`, info.referee],
    [t`Attendance`, info.attendance?.toLocaleString()],
    [
      t`Weather`,
      [info.conditions, celsius !== undefined && `${celsius}°C`]
        .filter(Boolean)
        .join(', '),
    ],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(
        ([name, value]) =>
          value && (
            <React.Fragment key={name}>
              <dt className="text-[--muted]">{name}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          )
      )}
    </dl>
  );
}

const kindName = (kind: GameVideo['kind']): string =>
  ({
    replay: t`Full replay`,
    condensed: t`Condensed game`,
    recap: t`Recap`,
    highlights: t`Highlights`,
    clip: t`Clip`,
  })[kind];

const lengthOf = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function VideoCard({
  video,
  hideTitle = false,
}: {
  video: GameVideo;
  /** Its title and picture can give the result away. */
  hideTitle?: boolean;
}) {
  const kind = kindName(video.kind);
  return (
    <button
      type="button"
      data-ui="game-video"
      onClick={() => navigate(to.link(video.url, { name: video.title }))}
      className="flex min-w-0 flex-col gap-2 rounded-xl p-2 text-start hover:bg-white/10 focus-visible:bg-white/10"
    >
      <span className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-gray-800">
        {video.thumb && !hideTitle && (
          <CachedImage
            src={video.thumb}
            alt=""
            loading="lazy"
            className="absolute inset-0 size-full object-cover"
          />
        )}
        <span className="relative flex size-10 items-center justify-center rounded-full bg-black/60 text-2xl">
          <BiPlay className="ms-0.5" aria-hidden />
        </span>
        {video.seconds && (
          <span className="absolute bottom-1 end-1 rounded bg-black/70 px-1 text-xs tabular-nums">
            {lengthOf(video.seconds)}
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-sm font-medium">
        {hideTitle ? kind : video.title}
      </span>
      <span className="text-xs text-[--muted]">
        {[!hideTitle && kind, video.from].filter(Boolean).join(' · ')}
      </span>
    </button>
  );
}

export const VIDEO_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-2';

function Rows({
  group,
  columns,
  mine,
  onRow,
}: {
  group: TableGroup;
  columns: SportsTable['columns'];
  mine(id: string): boolean;
  onRow?: (row: TableGroup['rows'][number]) => void;
}) {
  return (
    // Rows of boxes, as not every TV draws a table whose names are cut to fit.
    <div role="table" data-ui="sports-table" className="text-sm tabular-nums">
      <div
        role="row"
        className="flex items-center py-1 text-xs font-medium text-[--muted]"
      >
        <span role="columnheader" className="w-10 flex-none">
          <span className="sr-only">{t`Place`}</span>
        </span>
        <span role="columnheader" className="min-w-0 flex-1 truncate">
          {group.name}
        </span>
        {columns.map((c) => (
          <span
            key={c.key}
            role="columnheader"
            className="w-12 flex-none text-end"
          >
            {c.label}
          </span>
        ))}
      </div>
      <div role="rowgroup">
        {group.rows.map((row) => (
          <div
            key={row.id}
            role="row"
            data-mine={mine(row.id) || undefined}
            tabIndex={onRow ? 0 : undefined}
            onClick={onRow && (() => onRow(row))}
            onKeyDown={
              onRow &&
              ((e) => {
                if (e.key === 'Enter') onRow(row);
              })
            }
            title={row.zone?.label}
            className={cn(
              'flex h-9 items-center border-t border-white/5',
              mine(row.id) && 'bg-white/10 font-bold',
              onRow && 'cursor-pointer hover:bg-white/5'
            )}
          >
            <span
              role="cell"
              className="flex w-10 flex-none items-center gap-2"
            >
              <span
                className="h-6 w-1 rounded-full"
                style={{ backgroundColor: row.zone?.color }}
                aria-hidden
              />
              {row.place}
            </span>
            <span
              role="cell"
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              {row.logo && (
                <CachedImage
                  src={row.logo}
                  alt=""
                  loading="lazy"
                  className="size-5 flex-none object-contain"
                />
              )}
              <span className="min-w-0 truncate">{row.name}</span>
              {!!row.change && (
                <span
                  className={cn(
                    'flex-none text-xs',
                    row.change > 0 ? 'text-green-400' : 'text-red-400'
                  )}
                >
                  {row.change > 0 ? '▲' : '▼'}
                  {Math.abs(row.change)}
                </span>
              )}
            </span>
            {columns.map((c) => (
              <span key={c.key} role="cell" className="w-12 flex-none text-end">
                {row.values[c.key] ?? ''}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LeagueTable({
  league,
  mine,
  only = false,
  onRow,
}: {
  league: string;
  mine(id: string): boolean;
  /** Just the groups the marked teams are in. */
  only?: boolean;
  onRow?: (row: TableGroup['rows'][number]) => void;
}) {
  const table = useTable(league);
  if (table.isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (!table.data)
    return (
      <p className="text-[--muted]">
        <Trans>This league has no table.</Trans>
      </p>
    );
  const { groups, columns } = table.data;
  const ours = groups.filter((g) => g.rows.some((r) => mine(r.id)));
  const shown = only && ours.length ? ours : groups;
  const zones = [
    ...new Map(
      shown
        .flatMap((g) => g.rows)
        .flatMap((r) => (r.zone ? [[r.zone.label, r.zone.color] as const] : []))
    ),
  ];
  return (
    <div className="space-y-5">
      {shown.map((group) => (
        <Rows
          key={`${group.parent}|${group.name}`}
          group={group}
          columns={columns}
          mine={mine}
          onRow={onRow}
        />
      ))}
      {zones.length > 0 && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[--muted]">
          {zones.map(([label, color]) => (
            <li key={label} className="flex items-center gap-2">
              <span
                className="h-3 w-1 rounded-full"
                style={{ backgroundColor: color }}
                aria-hidden
              />
              {label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Panel =
  | 'channels'
  | 'videos'
  | 'moments'
  | 'stats'
  | 'lineups'
  | 'leaders'
  | 'table'
  | 'chance'
  | 'form'
  | 'info';

/** A game's parts as tabs, only those there is something for. */
export function GamePanels({
  game,
  hideScores,
  hasTable,
  channels,
}: {
  game: SportsGame;
  hideScores: boolean;
  /** Its league keeps one. */
  hasTable: boolean;
  /** Where to watch it, first while there is something to watch. */
  channels?: React.ReactNode;
}) {
  const query = useGameDetails(game);
  const details = query.data;
  const over = game.state === 'post';
  const begun = game.state !== 'pre';
  const tabs = React.useMemo(() => {
    const list: [Panel, string, boolean][] = [
      ['channels', t`Channels`, !!channels && !over],
      ['videos', t`Videos`, !!details?.videos.length],
      ['moments', t`Events`, !hideScores && !!details?.moments.length],
      ['stats', t`Stats`, !hideScores && begun && !!details?.stats.length],
      ['lineups', t`Line-ups`, !!details?.lineups.length],
      ['leaders', t`Top players`, !hideScores && !!details?.leaders.length],
      ['table', t`Table`, !hideScores && hasTable],
      ['chance', t`Win chance`, !hideScores && !!details?.chance],
      [
        'form',
        t`Form`,
        !hideScores && !!(details?.form.length || details?.meetings.length),
      ],
      ['info', t`Info`, !!details && Object.keys(details.info).length > 0],
    ];
    return list.flatMap(([value, label, any]) =>
      any ? [{ value, label }] : []
    );
  }, [channels, over, begun, details, hideScores, hasTable]);
  const [picked, setPicked] = React.useState<Panel>();
  const shown = tabs.find((tab) => tab.value === picked) ?? tabs[0];
  const mine = (id: string) => id === game.home?.id || id === game.away?.id;
  if (!shown)
    return query.isLoading ? (
      <Skeleton className="h-40 w-full rounded-xl" />
    ) : (
      <p className="text-[--muted]">
        {over ? (
          <Trans>This game is over.</Trans>
        ) : (
          <Trans>Nothing more on this game yet.</Trans>
        )}
      </p>
    );
  return (
    <div data-ui="game-panels" className="space-y-4">
      {tabs.length > 1 && (
        <PillTabs
          name="game"
          pick="press"
          options={tabs}
          value={shown.value}
          onChange={setPicked}
        />
      )}
      <div
        key={shown.value}
        data-ui="game-panel"
        data-name={shown.value}
        // Arrow keys scroll a panel that has nothing to press.
        {...(!/channels|videos/.test(shown.value) && {
          tabIndex: 0,
          'data-nav-scrolls': true,
        })}
        className="max-h-[42dvh] overflow-y-auto pe-1"
      >
        {shown.value === 'channels' ? (
          channels
        ) : shown.value === 'table' ? (
          <LeagueTable league={game.league} mine={mine} only />
        ) : (
          details && (
            <>
              {shown.value === 'videos' && (
                <div className={VIDEO_GRID}>
                  {details.videos.map((video) => (
                    <VideoCard
                      key={video.id}
                      video={video}
                      hideTitle={hideScores}
                    />
                  ))}
                </div>
              )}
              {shown.value === 'moments' && (
                <Moments moments={details.moments} />
              )}
              {shown.value === 'stats' && (
                <Stats game={game} details={details} />
              )}
              {shown.value === 'lineups' && (
                <Lineups game={game} lineups={details.lineups} />
              )}
              {shown.value === 'leaders' && (
                <Leaders game={game} details={details} />
              )}
              {shown.value === 'chance' && (
                <Chance game={game} details={details} />
              )}
              {shown.value === 'form' && <Form game={game} details={details} />}
              {shown.value === 'info' && <Info info={details.info} />}
            </>
          )
        )}
      </div>
    </div>
  );
}
