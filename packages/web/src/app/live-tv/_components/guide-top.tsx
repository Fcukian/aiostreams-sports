import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiBell, BiExpand, BiPlay, BiReset, BiSolidBell } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { cn } from '@aiostreams/ui/core/styling';
import { FilterBar } from '@/components/filter-bar';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import { FindButton } from '@/features/live-tv/find-and-stream';
import {
  airedShare,
  caughtUp,
  endOf,
  startOf,
} from '@/features/live-tv/live-tv';
import { airTime, dayLabel, duration, episodeCode } from '@/lib/format';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import type { GuideLayout } from '@/lib/settings';
import { Preview, timeRange } from './channel-details';

const LATER = 3;

const sameDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();

/** The programme the guide is on, which may air later. */
export interface GuideFocus {
  channel: BaseItemDto;
  programme: BaseItemDto | undefined;
  /** All the channel has that day. */
  programmes: BaseItemDto[] | undefined;
  now: number;
  playing: boolean;
  onWatch(): void;
  /** Plays the programme from its start, where the channel keeps it. */
  onFromStart(): void;
  reminded: boolean;
  onRemind(): void;
}

function ChannelLine({ channel }: GuideFocus) {
  return (
    <p
      data-name="channel"
      className="flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-400"
    >
      <span className="truncate">{channel.Name}</span>
      <ChannelMarks channel={channel} className="ms-0 flex-none" />
    </p>
  );
}

function Name({
  channel,
  programme,
  className,
}: GuideFocus & { className?: string }) {
  return (
    <h2
      data-name="programme"
      className={cn('min-w-0 truncate font-bold leading-tight', className)}
    >
      {programme?.Name ?? channel.Name}
    </h2>
  );
}

const onAir = ({ programme, now }: GuideFocus) =>
  !programme || (startOf(programme) <= now && now < endOf(programme));

function Times({ programme, now }: GuideFocus) {
  if (!programme) return null;
  const code = programme.IsSeries
    ? episodeCode(programme.ParentIndexNumber, programme.IndexNumber)
    : '';
  const day =
    programme.StartDate && !sameDay(startOf(programme), now)
      ? dayLabel(programme.StartDate)
      : '';
  const airing = startOf(programme) <= now && now < endOf(programme);
  const left = airing ? duration(endOf(programme) - now) : '';
  return (
    <p className="flex-none truncate text-sm text-gray-200">
      {[code, day, timeRange(programme), left && t`${left} left`]
        .filter(Boolean)
        .join(' · ')}
    </p>
  );
}

function Aired({ className, ...on }: GuideFocus & { className?: string }) {
  if (!on.programme || !onAir(on)) return null;
  return (
    <div
      className={cn(
        'h-1 flex-none overflow-hidden rounded-full bg-white/15',
        className
      )}
    >
      <div
        className="h-full bg-white"
        style={{ width: `${airedShare(on.programme, on.now) * 100}%` }}
      />
    </div>
  );
}

/** Held to its lines by height too, or where an engine doesn't clamp them it would push the buttons out. */
const LINES = {
  1: 'line-clamp-1 max-h-5',
  2: 'line-clamp-2 max-h-10',
  3: 'line-clamp-3 max-h-[3.75rem]',
  8: 'line-clamp-[8] max-h-40',
} as const;

function Overview({
  programme,
  lines,
  className,
}: GuideFocus & { lines: keyof typeof LINES; className?: string }) {
  if (!programme?.Overview) return null;
  return (
    <p
      data-name="overview"
      className={cn(
        'overflow-hidden text-sm leading-5 text-gray-300',
        LINES[lines],
        className
      )}
    >
      {programme.Overview}
    </p>
  );
}

function Buttons({ className, ...on }: GuideFocus & { className?: string }) {
  const { programme, now, playing, reminded } = on;
  const airing = onAir(on);
  return (
    <div className={cn('flex flex-none gap-2', className)}>
      {programme && startOf(programme) > now && (
        <Button
          data-ui="live-remind"
          data-active={reminded || undefined}
          intent={reminded ? 'white' : 'gray-subtle'}
          className="rounded-full"
          leftIcon={reminded ? <BiSolidBell /> : <BiBell />}
          onClick={on.onRemind}
        >
          {reminded ? <Trans>Reminder set</Trans> : <Trans>Remind me</Trans>}
        </Button>
      )}
      {airing && (
        <Button
          data-ui="live-watch"
          intent="white"
          className="rounded-full"
          leftIcon={playing ? <BiExpand /> : <BiPlay />}
          onClick={on.onWatch}
        >
          {playing ? <Trans>Full screen</Trans> : <Trans>Watch</Trans>}
        </Button>
      )}
      {caughtUp(programme) && (
        <Button
          data-ui="live-from-start"
          intent={airing ? 'gray-subtle' : 'white'}
          className="rounded-full"
          leftIcon={airing ? <BiReset /> : <BiPlay />}
          onClick={on.onFromStart}
        >
          {airing ? <Trans>From the start</Trans> : <Trans>Play</Trans>}
        </Button>
      )}
      {programme && <FindButton programme={programme} />}
    </div>
  );
}

function UpNext({
  programme,
  programmes,
  now,
  className,
}: GuideFocus & { className?: string }) {
  const after = programme ? endOf(programme) : now;
  const later = (programmes ?? [])
    .filter((p) => startOf(p) >= after)
    .slice(0, LATER);
  if (!later.length) return null;
  return (
    <div
      data-ui="channel-later"
      className={cn('min-h-0 space-y-3 overflow-hidden', className)}
    >
      <h3 className="text-base font-semibold leading-6">
        <Trans>Up next</Trans>
      </h3>
      {later.map((p) => (
        <p key={p.Id} className="flex gap-3 text-sm">
          <span className="w-12 flex-none tabular-nums text-gray-400">
            {p.StartDate && airTime(p.StartDate)}
          </span>
          <span className="min-w-0 truncate">{p.Name}</span>
        </p>
      ))}
    </div>
  );
}

function Details({
  on,
  className,
  children,
}: {
  on: GuideFocus | undefined;
  className?: string;
  children(on: GuideFocus): React.ReactNode;
}) {
  return (
    <section
      data-ui="programme-details"
      data-airing={(on && onAir(on)) || undefined}
      className={cn('flex min-w-0 flex-col overflow-hidden', className)}
    >
      {on && children(on)}
    </section>
  );
}

const BOX = 'rounded-2xl bg-gray-900';
/** By the window, so a short one keeps its room for channels. */
const ROW = 'h-[clamp(11.5rem,calc(var(--live-vh)*24),15.5rem)]';

/**
 * The guide with its header, the picture and what it is on, laid out as the
 * viewer picked. A picture has nothing painted behind it: the video lies
 * beneath the page, and shows only through the page's own background.
 */
export function GuideTop({
  layout,
  roomy,
  title,
  bar,
  on,
  docked,
  onPicture,
  children,
}: {
  layout: GuideLayout;
  /** False where there is no height for more than the title and the buttons. */
  roomy: boolean;
  title: React.ReactNode;
  bar: React.ReactNode;
  on: GuideFocus | undefined;
  docked: boolean;
  onPicture(): void;
  /** The guide. */
  children: React.ReactNode;
}) {
  const tight = roomy ? undefined : 'hidden';
  const header = (
    <div
      data-ui="page-header"
      data-nav-top
      className="relative z-[1] flex flex-none items-center gap-5"
    >
      <h1 data-ui="page-title" className="min-w-0 truncate text-3xl font-bold">
        {title}
      </h1>
      {bar && (
        <div className="flex-none">
          <FilterBar>{bar}</FilterBar>
        </div>
      )}
    </div>
  );
  const picture = (className: string, fade?: number) => (
    <Preview
      channel={on?.channel}
      programme={on?.programme}
      playing={docked}
      onPress={onPicture}
      className={cn('flex-none', className)}
      fade={fade}
    />
  );
  const times = (on: GuideFocus) => (
    <div className="flex flex-none items-center gap-4">
      <Aired {...on} className="w-52" />
      <Times {...on} />
    </div>
  );

  if (layout === 'side')
    return (
      <>
        {header}
        <div className="flex min-h-0 flex-1 gap-6">
          {children}
          <aside className="flex min-h-0 w-[min(30%,27.5rem)] flex-none flex-col gap-4 pb-4">
            {picture('w-full')}
            <Details on={on} className="min-h-0 flex-1 gap-3">
              {(on) => (
                <>
                  <ChannelLine {...on} />
                  <Name
                    {...on}
                    className="line-clamp-2 flex-none whitespace-normal text-2xl"
                  />
                  <Times {...on} />
                  <Aired {...on} />
                  <Buttons {...on} className="flex-wrap py-1" />
                  <Overview {...on} lines={8} className="flex-none" />
                  <UpNext {...on} className={tight} />
                </>
              )}
            </Details>
          </aside>
        </div>
      </>
    );

  if (layout === 'slim')
    return (
      <>
        {header}
        <div data-ui="live-top" className="flex h-[7.25rem] flex-none gap-3">
          {picture('h-full w-auto')}
          <Details
            on={on}
            className={cn(BOX, 'flex-1 flex-row items-center gap-6 px-6')}
          >
            {(on) => (
              <>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex min-w-0 items-center gap-4">
                    <Name {...on} className="text-2xl" />
                    <div className="min-w-0 max-w-[50%] flex-none">
                      <ChannelLine {...on} />
                    </div>
                  </div>
                  {times(on)}
                  <Overview {...on} lines={1} />
                </div>
                <Buttons {...on} />
              </>
            )}
          </Details>
        </div>
        {children}
      </>
    );

  if (layout === 'wide')
    return (
      <>
        {/* Its edges fade into the page, over the video too. */}
        <div className="absolute end-0 top-0 h-[clamp(17rem,calc(var(--live-vh)*37),24rem)]">
          {picture('h-full w-auto rounded-none', 0.3)}
        </div>
        <div
          data-ui="live-top"
          // Clear of the picture, which is as wide as its height makes it.
          className="relative flex h-[clamp(13.5rem,calc(var(--live-vh)*31),20rem)] w-[56%] flex-none flex-col gap-4"
        >
          {header}
          <Details on={on} className="min-h-0 flex-1 gap-2.5">
            {(on) => (
              <>
                <ChannelLine {...on} />
                <Name
                  {...on}
                  className={cn('flex-none', roomy ? 'text-4xl' : 'text-2xl')}
                />
                {times(on)}
                <Overview {...on} lines={3} className={tight} />
                <Buttons {...on} className="mt-auto" />
              </>
            )}
          </Details>
        </div>
        {children}
      </>
    );

  if (layout === 'next')
    return (
      <>
        {header}
        <div data-ui="live-top" className={cn('flex flex-none gap-3', ROW)}>
          {picture('h-full w-auto')}
          <Details on={on} className={cn(BOX, 'flex-1 gap-2.5 p-5')}>
            {(on) => (
              <>
                <div className="flex flex-none items-center justify-between gap-4">
                  <ChannelLine {...on} />
                  <Times {...on} />
                </div>
                <Name {...on} className="flex-none text-2xl" />
                <Aired {...on} />
                <Overview {...on} lines={2} className={tight} />
                <Buttons {...on} className="mt-auto" />
              </>
            )}
          </Details>
          <div className={cn(BOX, 'w-[22%] flex-none overflow-hidden p-5')}>
            {on && <UpNext {...on} />}
          </div>
        </div>
        {children}
      </>
    );

  return (
    <>
      {header}
      <div data-ui="live-top" className={cn('flex flex-none gap-8', ROW)}>
        {picture('h-full w-auto')}
        <Details on={on} className="flex-1 gap-2.5">
          {(on) => (
            <>
              <ChannelLine {...on} />
              <Name {...on} className="flex-none text-3xl" />
              {times(on)}
              <Overview {...on} lines={3} className={cn('max-w-4xl', tight)} />
              <Buttons {...on} className="mt-auto" />
            </>
          )}
        </Details>
      </div>
      {children}
    </>
  );
}
