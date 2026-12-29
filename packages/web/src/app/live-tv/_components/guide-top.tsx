import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiSolidStar } from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import { FilterBar } from '@/components/filter-bar';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import { RollingText } from '@/features/live-tv/rolling-text';
import { useTitleOf } from '@/features/live-tv/programme-title';
import { airedShare, endOf, startOf } from '@/features/live-tv/live-tv';
import { airTime, dayLabel, duration, episodeCode } from '@/lib/format';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import type { GuideLayout } from '@/lib/settings';
import { Preview, timeRange } from './channel-details';
import { GuideGames, ProgrammeArt, useFollowsSport } from './guide-extras';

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

function Times({
  programme,
  now,
  children,
}: GuideFocus & { children?: React.ReactNode }) {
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
      {children}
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

function Overview({
  programme,
  lines,
  className,
}: GuideFocus & { lines: number; className?: string }) {
  if (!programme?.Overview) return null;
  return (
    <RollingText
      key={programme.Id}
      text={programme.Overview}
      lines={lines}
      className={className}
    />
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

/** Lines of what it is about, beside a title on one line. */
const SLIM_LINES = 3;

function SlimDetails(on: GuideFocus) {
  const title = useTitleOf(on.programme);
  const heading = React.useRef<HTMLHeadingElement>(null);
  const name = on.programme?.Name ?? on.channel.Name;
  // A name too long for its line takes a second one, in smaller letters.
  const [long, setLong] = React.useState<string | null>();
  React.useLayoutEffect(() => {
    const el = heading.current;
    if (el && el.scrollWidth > el.clientWidth + 1) setLong(name);
  }, [name]);
  const wraps = long === name;
  const facts = [title?.ProductionYear, title?.Genres?.[0]].filter(Boolean);
  const rating = title?.CommunityRating;
  return (
    <>
      <ProgrammeArt
        channel={on.channel}
        programme={on.programme}
        title={title}
      />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 px-5">
        <h2
          ref={heading}
          data-name="programme"
          className={cn(
            'flex-none font-bold leading-tight',
            wraps ? 'line-clamp-2 text-xl' : 'truncate text-2xl'
          )}
        >
          {name}
        </h2>
        <Times {...on}>
          {facts.map((fact) => ` · ${fact}`)}
          {!!rating && (
            <>
              {' · '}
              <BiSolidStar
                aria-label={t`Rating`}
                className="-mt-0.5 inline text-amber-300"
              />{' '}
              {rating.toFixed(1)}
            </>
          )}
        </Times>
        <Overview {...on} lines={wraps ? SLIM_LINES - 1 : SLIM_LINES} />
      </div>
    </>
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
  /** False where there is height for one line of what it is about. */
  roomy: boolean;
  title: React.ReactNode;
  bar: React.ReactNode;
  on: GuideFocus | undefined;
  docked: boolean;
  onPicture(): void;
  /** The guide. */
  children: React.ReactNode;
}) {
  const follows = useFollowsSport();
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
                  <Overview {...on} lines={roomy ? 8 : 5} />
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
        <div data-ui="live-top" className="flex h-[9rem] flex-none gap-3">
          <Details on={on} className={cn(BOX, 'flex-1 flex-row')}>
            {(on) => <SlimDetails {...on} />}
          </Details>
          {on && follows && (
            <GuideGames
              channel={on.channel}
              programme={on.programme}
              now={on.now}
            />
          )}
          {picture('h-full w-auto')}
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
          <Details
            on={on}
            className={cn('min-h-0 flex-1', roomy ? 'gap-2.5' : 'gap-1.5')}
          >
            {(on) => (
              <>
                <ChannelLine {...on} />
                <Name
                  {...on}
                  className={cn('flex-none', roomy ? 'text-4xl' : 'text-2xl')}
                />
                {times(on)}
                <Overview {...on} lines={roomy ? 3 : 1} />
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
          <Details
            on={on}
            className={cn(
              BOX,
              roomy ? 'flex-1 gap-2.5 p-5' : 'flex-1 gap-1.5 px-5 py-4'
            )}
          >
            {(on) => (
              <>
                <div className="flex flex-none items-center justify-between gap-4">
                  <ChannelLine {...on} />
                  <Times {...on} />
                </div>
                <Name {...on} className="flex-none text-2xl" />
                <Aired {...on} />
                <Overview {...on} lines={roomy ? 2 : 1} />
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
        <Details on={on} className={cn('flex-1', roomy ? 'gap-2.5' : 'gap-2')}>
          {(on) => (
            <>
              <ChannelLine {...on} />
              <Name {...on} className="flex-none text-3xl" />
              {times(on)}
              <Overview {...on} lines={roomy ? 3 : 1} className="max-w-4xl" />
            </>
          )}
        </Details>
      </div>
      {children}
    </>
  );
}
