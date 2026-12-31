import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { cn } from '@aiostreams/ui/core/styling';
import { useMediaQuery } from '@aiostreams/ui/hooks/media-query';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { LuffyError } from '@aiostreams/ui/shared/luffy-error';
import { useLiveTvView } from '@/lib/jellyfin/queries';
import {
  ALL,
  FAVOURITES,
  RECENT,
  airingAt,
  endOf,
  lastGroup,
  lastChannelId,
  lastView,
  rememberChannel,
  rememberGroup,
  rememberView,
  setLineup,
  startOf,
  caughtUp,
  useChannelByNumber,
  useChannelGroups,
  useGuideRange,
  useReminders,
  useChannelPages,
  useNow,
  type LiveView,
} from '@/features/live-tv/live-tv';
import { airTime, dayLabel } from '@/lib/format';
import { toast } from '@/lib/toast';
import { lastVersions } from '@/lib/playback/sources';
import {
  canPreview,
  expandPlayback,
  playDocked,
  titleOf,
  usePlayback,
} from '@/lib/playback/session';
import { navigate, to } from '@/lib/paths';
import { focusOn, isTextField, move, useAction } from '@/lib/input';
import { NumberEntry, useNumberEntry } from '@/features/live-tv/channel-number';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import {
  FIT_WINDOW,
  PAGE_TOP,
  PageHeader,
  PageMessage,
} from '@/components/shell/page';
import { FilterChip } from '@/components/filter-bar';
import { PillTabs } from '@/components/pill-tabs';
import type { MenuSection } from '@/components/option-menu';
import { TitlePicker } from '@/components/shell/title-picker';
import { useVersionPicker } from '@/features/versions/version-picker';
import {
  BATCH,
  ChannelList,
  useRowSchedules,
} from '@/features/live-tv/channel-list';
import { ChannelDetails, Preview } from './_components/channel-details';
import { GuideTop } from './_components/guide-top';
import { Guide, GuidePlaceholder, programmeAt } from './_components/guide';
import { GroupPanel } from '@/features/live-tv/group-panel';
import { BarButton } from '@/components/filter-bar';
import { BiSliderAlt } from 'react-icons/bi';
import { settings, useSetting, type GuideSize } from '@/lib/settings';
import { tvLayout } from '@/lib/device';
import { pageRtl } from '@/lib/direction';
import { useFeature } from '@/lib/jellyfin/server-info';
import { usePageShown } from '@/lib/page-shown';

const WIDE = '(min-width: 1024px)';
const OWN_GROUPS = new Set([FAVOURITES, RECENT, ALL]);
/** How many more pages a typed number, or a return, loads to find its channel. */
const NUMBER_PAGES = 20;
const DAY_MS = 86_400_000;
/** The days ahead the guide offers, as far as servers keep programmes. */
const GUIDE_DAYS = 7;
/** Moves closer together than this are a scroll, whose details wait for its end. */
const DETAILS_DELAY_MS = 150;

const PAGE = cn(
  'relative z-[1] flex flex-col gap-4 px-4 lg:ps-0 lg:pe-10',
  PAGE_TOP,
  FIT_WINDOW
);

/**
 * Drawn smaller than it is laid out, the page has room below it that a browser
 * bringing something into view would scroll to; clipped, there is none.
 */
const PINNED = cn(
  'overflow-hidden supports-[overflow:clip]:overflow-clip',
  FIT_WINDOW
);

/** Puts back whatever still moved the page, whose lists scroll in it. */
function usePinned(root: React.RefObject<HTMLElement | null>) {
  const shown = usePageShown();
  React.useEffect(() => {
    if (!shown) return;
    const back = (box: Element | null) => {
      if (!box || !root.current || !box.contains(root.current)) return;
      if (box.scrollTop) box.scrollTop = 0;
      if (box.scrollLeft) box.scrollLeft = 0;
    };
    const onScroll = ({ target }: Event) =>
      back(target instanceof Element ? target : document.scrollingElement);
    for (let box: Element | null = root.current; box; box = box.parentElement)
      back(box);
    // Caught on its way down, as a box's own scroll goes no further up.
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  });
}

/** The width a TV's page is laid out at, and Live TV at each size. */
const TV_WIDTH = 1280;
const LAID_OUT: Record<GuideSize, number> = {
  large: TV_WIDTH,
  medium: 1536,
  // As much as a desktop's window shows.
  compact: 1856,
};
/** The height that has room for more than a line of what a programme is about. */
const ROOMY = 832;

const onResize = (changed: () => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

/** Live TV laid out larger than its place and drawn to fit it, for the size picked on a TV. */
function useFrame() {
  const [size] = useSetting(settings.interface.guideSize);
  const scale = tvLayout() ? TV_WIDTH / LAID_OUT[size] : 1;
  // Measured, as not every TV answers media queries on its height.
  const height = React.useSyncExternalStore(onResize, () => window.innerHeight);
  const roomy = height >= ROOMY * scale;
  /* eslint-disable lingui/no-unlocalized-strings -- CSS */
  const style = {
    '--live-vh': `${1 / scale}dvh`,
    ...(scale !== 1 && {
      width: `${100 / scale}%`,
      height: `calc((100dvh - var(--nav-bar) - var(--mini-bar, 0px) - var(--top-bar, 0px)) * ${1 / scale})`,
      transform: `scale(${scale})`,
      transformOrigin: pageRtl() ? 'top right' : 'top left',
    }),
  } as React.CSSProperties;
  /* eslint-enable lingui/no-unlocalized-strings */
  return { roomy, style };
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);

function dayName(offset: number, dayStart: number): string {
  if (offset === 0) return t`Today`;
  if (offset === 1) return t`Tomorrow`;
  if (offset === -1) return t`Yesterday`;
  return dayLabel(new Date(dayStart).toISOString());
}

/** Days from today the guide covers, by the server's range where it has one. */
function dayOffsets(
  today: number,
  range: { from: number; to: number } | undefined
): number[] {
  const count = (from: number, to: number) => Math.round((to - from) / DAY_MS);
  const back =
    range && range.from < today ? count(midnight(range.from), today) : 0;
  const ahead = range && range.to > today ? count(today, range.to) : GUIDE_DAYS;
  return Array.from({ length: back + ahead }, (_, i) => i - back);
}

export function LiveTvPage({
  group: requested,
  view: requestedView,
}: {
  group?: string;
  view?: string;
}) {
  const view = useLiveTvView();
  const { groups, isLoading: groupsLoading } = useChannelGroups();
  const wanted = requested ?? lastGroup();
  const group = groups.some((g) => g.id === wanted)
    ? wanted
    : groupsLoading
      ? wanted
      : ALL;
  const pages = useChannelPages(group, { enabled: !!view.data });
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  const channels = React.useMemo(
    () => pages.data?.pages.flatMap((p) => p.Items ?? []) ?? [],
    [pages.data]
  );
  const total = pages.data?.pages.at(-1)?.TotalRecordCount ?? channels.length;
  React.useEffect(() => setLineup(channels), [channels]);
  const now = useNow();
  const playback = titleOf(usePlayback());
  const docked = !!playback?.mini;
  const playingId = docked ? playback.itemId : undefined;
  const wide = useMediaQuery(WIDE);
  const picker = useVersionPicker();

  // The grid wants a wide screen, which a TV's layout always is.
  const shownView: LiveView =
    requestedView === 'guide' || requestedView === 'list'
      ? requestedView
      : (lastView() ?? 'guide');
  // Without a guide every row would be empty. A guide catalog marks the view, and
  // programmes from channels' own metas show on the lineup's first page.
  const lineupStart = useChannelPages(ALL, { enabled: !!view.data });
  const hasGuide =
    (view.data as { aiostreams?: { guide?: boolean } } | null | undefined)
      ?.aiostreams?.guide === true ||
    !!lineupStart.data?.pages[0]?.Items?.some((c) => c.CurrentProgram);
  const guide = wide && shownView === 'guide' && hasGuide;
  const guideRange = useGuideRange().data;
  const reminders = useReminders();
  const reminded = React.useMemo(
    () => new Set(reminders.list.map((r) => r.id)),
    [reminders.list]
  );
  const [dayOffset, setDayOffset] = React.useState(0);
  const today = midnight(now);
  const dayStart = new Date(today).setDate(
    new Date(today).getDate() + dayOffset
  );
  const [at, setAt] = React.useState(now);
  const [panel, setPanel] = React.useState(false);
  const [compact] = useSetting(settings.interface.guideCompact);
  const [layout] = useSetting(settings.interface.guideLayout);
  const frame = useFrame();
  const arranges = useFeature('liveLayout');
  /** Where the keys are, ahead of `active` and `at`, which follow once they rest. */
  const keysAt = React.useRef({ row: 0, at: now });

  const [active, setActive] = React.useState(0);
  // The guide and the list move the keys themselves, and the page follows
  // once they rest, so a press redraws only them.
  const following = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const movedAt = React.useRef(0);
  React.useEffect(() => () => clearTimeout(following.current), []);
  // The page puts the keys somewhere on opening, on a typed number and on
  // another day; a view opens where the page last followed them to.
  const [jumps, setJumps] = React.useState(0);
  const place = (row: number, time = at) => {
    clearTimeout(following.current);
    keysAt.current = { row, at: time };
    setActive(row);
    setAt(time);
    setJumps((n) => n + 1);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only a jump or another view moves the keys
  const focusFrom = React.useMemo(() => ({ row: active, at }), [jumps, guide]);
  const follow = (row: number, time = at) => {
    rememberChannel(channels[row]?.Id);
    keysAt.current = { row, at: time };
    clearTimeout(following.current);
    const show = () => {
      setActive(row);
      setAt(time);
    };
    const since = performance.now() - movedAt.current;
    movedAt.current = performance.now();
    if (since > DETAILS_DELAY_MS) show();
    else following.current = setTimeout(show, DETAILS_DELAY_MS);
  };

  /** The channel's index, loading on to it with `pages` left to read. */
  const indexOf = async (match: (c: BaseItemDto) => boolean, pages = 0) => {
    let list = channels;
    let more = hasNextPage;
    let index = list.findIndex(match);
    for (let page = 0; index < 0 && more && page < pages; page++) {
      const next = await fetchNextPage();
      list = next.data?.pages.flatMap((p) => p.Items ?? []) ?? list;
      more = next.hasNextPage;
      index = list.findIndex(match);
    }
    return index;
  };
  // A page kept for Back can be another Live TV.
  const root = React.useRef<HTMLDivElement>(null);
  usePinned(root);
  const find = (selector: string) =>
    root.current?.querySelector<HTMLElement>(selector) ?? null;
  const channelsBox = () => find('[data-ui=guide], [data-ui=channel-list]');
  const focusChannels = () => {
    const grid = channelsBox();
    if (grid) focusOn(grid);
  };
  // Back from the player, the page opens on the channel it was left on, loading
  // on to it; another group looks among what it has, unless a number sent it there.
  const placed = React.useRef<string | null>(null);
  const seeking = React.useRef(false);
  /** A group picked beside the guide, which takes the keys once it has loaded. */
  const landing = React.useRef(false);
  React.useEffect(() => {
    if (!pages.data || placed.current === group) return;
    const far = placed.current === null || seeking.current;
    const keyed = seeking.current || landing.current;
    placed.current = group;
    seeking.current = false;
    landing.current = false;
    const id = lastChannelId() ?? playingId;
    void indexOf((c) => c.Id === id, id && far ? NUMBER_PAGES : 0).then(
      (index) => {
        place(Math.max(0, index));
        if (keyed) focusChannels();
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per group
  }, [pages.data, group]);

  const { schedules, onRange, range } = useRowSchedules(channels, {
    ...(guide && { from: dayStart, to: dayStart + DAY_MS }),
    pinned: active,
  });
  React.useEffect(() => {
    if (
      hasNextPage &&
      !isFetchingNextPage &&
      Math.max(range.last, active) >= channels.length - BATCH
    )
      void fetchNextPage();
  }, [
    range.last,
    active,
    channels.length,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  ]);

  const shown = channels[active] as BaseItemDto | undefined;
  const shownProgrammes = shown ? schedules.get(shown.Id!) : undefined;

  const play = (channel: BaseItemDto) => {
    if (canPreview())
      playDocked({
        itemId: channel.Id!,
        sourceId: lastVersions.get(channel.Id!)?.id ?? '',
        startMs: 0,
      });
    else picker.play(channel);
  };
  const watch = (channel: BaseItemDto) => {
    if (docked && playingId === channel.Id) expandPlayback();
    else play(channel);
  };
  // The guide and the list keep their keys, so they hand Up on themselves.
  const leaveUp = () => {
    const target =
      find('[data-ui=filter-bar] [aria-checked=true]') ??
      find('[data-ui=filter-bar] button') ??
      find('[data-ui=title-picker]');
    if (target) focusOn(target);
    else move('up');
  };
  // A remote's digits go to the channel with that number, loading on to it.
  // Numbers run through the whole lineup, so one outside the group opens All
  // channels on it.
  const byNumber = useChannelByNumber();
  const goToNumber = async (number: string) => {
    const index = await indexOf(
      (c) => c.ChannelNumber === number,
      NUMBER_PAGES
    );
    if (index >= 0) {
      rememberChannel(channels[index]?.Id);
      place(index);
      focusChannels();
      return true;
    }
    if (group === ALL) return false;
    const channel = await byNumber(number);
    if (!channel) return false;
    rememberChannel(channel.Id);
    seeking.current = true;
    chooseGroup(ALL);
    return true;
  };
  const numbers = useNumberEntry(goToNumber, (text) => toast(text));
  useAction('player.jump', (digit) => {
    if (isTextField(document.activeElement)) return false;
    numbers.type(digit);
  });
  // The guide and the list keep their keys from the actions, digits with them.
  const onDigit = (e: React.KeyboardEvent) => {
    const keyed = (e.target as Element).closest('[role=grid], [role=listbox]');
    if (!keyed || !/^[0-9]$/.test(e.key)) return;
    e.preventDefault();
    numbers.type(e.key);
  };
  const fromStart = (programme: BaseItemDto) => {
    if (canPreview())
      playDocked({ itemId: programme.Id!, sourceId: '', startMs: 0 });
    else picker.play(programme);
  };
  const remind = (programme: BaseItemDto) => {
    const time = (programme.StartDate && airTime(programme.StartDate)) ?? '';
    if (reminders.toggle(programme))
      toast.success(t`You'll be reminded at ${time}`);
    else toast(t`Reminder removed`);
  };
  // One on now plays its channel, an earlier one from its start where the
  // channel keeps it, and a later one sets a reminder.
  const playFromGuide = (channel: BaseItemDto, programme?: BaseItemDto) => {
    if (!programme || (startOf(programme) <= now && now < endOf(programme)))
      watch(channel);
    else if (startOf(programme) > now) remind(programme);
    else if (caughtUp(programme)) fromStart(programme);
  };

  const offsets = dayOffsets(today, guideRange);
  /** Past midnight, the next day's guide takes the keys on. */
  const stepDay = (sign: number) => {
    const next = dayOffset + sign;
    if (!offsets.includes(next)) return;
    const start = new Date(today).setDate(new Date(today).getDate() + next);
    setDayOffset(next);
    place(keysAt.current.row, sign > 0 ? start : start + DAY_MS - 1);
  };
  const closePanel = () => {
    setPanel(false);
    requestAnimationFrame(focusChannels);
  };
  // Wherever the guide is by then, what plays over it is one hold away.
  useAction('live.fullScreen', () => expandPlayback(), docked);
  // Back closes the groups, then returns to now, and only then leaves.
  useAction(
    'back',
    () => {
      if (panel) return closePanel();
      const { row, at: time } = keysAt.current;
      const list = schedules.get(channels[row]?.Id ?? '');
      const away =
        dayOffset !== 0 || programmeAt(list, time) !== programmeAt(list, now);
      if (!away || !channelsBox()?.contains(document.activeElement))
        return false;
      setDayOffset(0);
      place(row, now);
    },
    guide
  );

  if (view.isError)
    return (
      <PageMessage>
        <LuffyError title={t`Could not load Live TV`} />
      </PageMessage>
    );
  if (!view.isLoading && !view.data)
    return (
      <PageMessage>
        <LuffyError title={t`No live TV here`} className="mt-0">
          <p className="text-sm text-[--muted]">
            <Trans>
              Channels show here once your setup has an addon with live TV.
            </Trans>
          </p>
        </LuffyError>
      </PageMessage>
    );

  const loading = pages.isLoading || view.isLoading;
  const days = offsets.map((offset) => ({
    value: offset,
    label: dayName(
      offset,
      new Date(today).setDate(new Date(today).getDate() + offset)
    ),
  }));
  const option = (g: { id: string; name: string }) => ({
    value: g.id,
    label: g.name,
  });
  const addonGroups = groups.filter((g) => !OWN_GROUPS.has(g.id));
  const groupSections: MenuSection<string>[] = [
    { options: groups.filter((g) => OWN_GROUPS.has(g.id)).map(option) },
    ...(addonGroups.length
      ? [{ title: t`Groups`, options: addonGroups.map(option) }]
      : []),
  ];
  const groupName = groups.find((g) => g.id === group)?.name;
  const arrangedGroup = OWN_GROUPS.has(group) ? undefined : group;
  const chooseGroup = (next: string) => {
    rememberGroup(next);
    navigate(to.live({ group: next, view: requestedView }), {
      replace: true,
    });
  };
  const empty = !loading && !channels.length && (
    <p className="p-4 text-[--muted]">
      <Trans>No channels in this group.</Trans>
    </p>
  );
  const numberShown = numbers.typed && (
    <NumberEntry typed={numbers.typed} className="fixed z-50" />
  );
  // Another day opens at the same time of day.
  const nowOn = (offset: number) =>
    new Date(now).setDate(new Date(now).getDate() + offset);
  const viewSwitch = wide && hasGuide && (
    <PillTabs
      pick="press"
      name="live-view"
      options={[
        { value: 'guide' as const, label: t`Guide` },
        { value: 'list' as const, label: t`Channels` },
      ]}
      value={shownView}
      onChange={(next) => {
        const playingRow = channels.findIndex((c) => c.Id === playingId);
        if (playingRow >= 0) place(playingRow, nowOn(dayOffset));
        rememberView(next);
        navigate(to.live({ group: requested, view: next }), {
          replace: true,
        });
      }}
    />
  );
  const title =
    groups.length > 1 ? (
      <TitlePicker
        title={groupName ?? t`Live TV`}
        label={t`Group`}
        sections={groupSections}
        value={group}
        onChange={chooseGroup}
      />
    ) : (
      t`Live TV`
    );
  const bar = (viewSwitch || guide || arranges) && (
    <>
      {viewSwitch}
      {guide && (
        <FilterChip
          name="day"
          label={t`Day`}
          bare
          sections={[{ options: days }]}
          value={dayOffset}
          onChange={(offset) => {
            setDayOffset(offset);
            place(active, nowOn(offset));
          }}
        />
      )}
      {arranges && (
        <BarButton
          icon={<BiSliderAlt />}
          onClick={() => navigate(to.arrangeChannels(arrangedGroup))}
        >
          <Trans>Arrange</Trans>
        </BarButton>
      )}
    </>
  );
  const header = (
    <PageHeader
      title={title}
      beside={
        groupName && (
          <span className="text-[--muted]">
            <Trans>Live TV</Trans>
          </span>
        )
      }
      bar={bar}
    />
  );

  if (guide) {
    const programme = programmeAt(shownProgrammes, at);
    return (
      <div className={PINNED}>
        <div
          ref={root}
          data-ui="live-tv"
          data-view="guide"
          className={PAGE}
          style={frame.style}
          onKeyDown={onDigit}
        >
          {numberShown}
          <GuideTop
            layout={layout}
            roomy={frame.roomy}
            title={title}
            bar={bar}
            on={
              shown && {
                channel: shown,
                programme,
                programmes: shownProgrammes,
                now,
              }
            }
            docked={docked}
            onPicture={() =>
              docked ? expandPlayback() : shown && watch(shown)
            }
          >
            {loading ? (
              <GuidePlaceholder
                compact={compact}
                className="min-h-0 min-w-0 flex-1"
              />
            ) : (
              empty || (
                <div
                  data-nav-start
                  className="flex min-h-0 min-w-0 flex-1 gap-3 pb-4"
                >
                  {panel && (
                    <GroupPanel
                      className="w-60 flex-none"
                      groups={groups}
                      value={group}
                      onPick={(id) => {
                        if (id !== group) {
                          landing.current = true;
                          chooseGroup(id);
                        }
                        closePanel();
                      }}
                      onClose={closePanel}
                      onArrange={
                        arranges
                          ? () => navigate(to.arrangeChannels(arrangedGroup))
                          : undefined
                      }
                    />
                  )}
                  <Guide
                    className="min-h-0 min-w-0 flex-1"
                    compact={compact}
                    onGroups={() => setPanel(true)}
                    onDay={stepDay}
                    channels={channels}
                    total={Math.max(total, channels.length)}
                    schedules={schedules}
                    dayStart={dayStart}
                    now={now}
                    placed={focusFrom}
                    playingId={playingId}
                    onFocus={(next) => follow(next.row, next.at)}
                    onPlay={playFromGuide}
                    onFromStart={fromStart}
                    onRange={onRange}
                    onLeaveUp={leaveUp}
                    reminded={reminded}
                    posters={layout === 'slim'}
                  />
                </div>
              )
            )}
          </GuideTop>
        </div>
      </div>
    );
  }

  const list = loading ? (
    <div className="space-y-2 p-1">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-[68px] w-full rounded-xl" />
      ))}
    </div>
  ) : (
    empty || (
      <ChannelList
        className="min-h-0 flex-1"
        channels={channels}
        total={Math.max(total, channels.length)}
        schedules={schedules}
        now={now}
        placed={focusFrom}
        playingId={playingId}
        onActive={follow}
        onLeaveUp={leaveUp}
        onPlay={watch}
        onRange={onRange}
      />
    )
  );

  return (
    <div className={PINNED}>
      <div
        ref={root}
        data-ui="live-tv"
        data-view="list"
        className={PAGE}
        style={frame.style}
        onKeyDown={onDigit}
      >
        {numberShown}
        {header}
        {!wide && docked && (
          <Preview playing onPress={expandPlayback} className="flex-none" />
        )}
        <div className="flex min-h-0 flex-1 gap-8">
          <div
            data-nav-start
            className="flex min-h-0 min-w-0 flex-1 flex-col lg:max-w-md xl:max-w-xl"
          >
            {list}
          </div>
          {wide && (
            <aside
              data-ui="live-side"
              className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 pb-6"
            >
              <Preview
                channel={shown}
                programme={
                  shownProgrammes ? airingAt(shownProgrammes, now) : undefined
                }
                playing={docked}
                onPress={() =>
                  docked ? expandPlayback() : shown && watch(shown)
                }
                // A short window keeps room for the programme under it.
                className="w-[min(100%,calc(var(--live-vh)*64))] flex-none"
              />
              {shown && (
                <ChannelDetails
                  channel={shown}
                  programmes={shownProgrammes}
                  now={now}
                  playing={docked && playingId === shown.Id}
                  onWatch={() => watch(shown)}
                />
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
