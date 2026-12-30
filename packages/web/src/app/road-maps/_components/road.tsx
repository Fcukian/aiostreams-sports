import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiCheck, BiPlay } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { cn } from '@aiostreams/ui/core/styling';
import { LuffyError } from '@aiostreams/ui/shared/luffy-error';
import { BackButton } from '@/components/back-button';
import { CachedImage } from '@/components/cached-image';
import { ItemMenu } from '@/components/media/item-menu';
import { FIT_WINDOW, PageMessage } from '@/components/shell/page';
import {
  chapterAt,
  chaptersOf,
  pathThrough,
  reachedOf,
  shade,
  type Chapter,
  type Road,
  type Stop,
} from '@/features/road-maps/road';
import {
  stopName,
  stopState,
  usePlayStop,
  useRoad,
  useStopItems,
} from '@/features/road-maps/use-roads';
import { backdropUrl, posterUrl } from '@/lib/artwork/urls';
import { tvLayout } from '@/lib/device';
import { duration, ticksToMs } from '@/lib/format';
import { glideTo } from '@/lib/input/glide';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { useAction } from '@/lib/input/dispatch';
import { goBackInApp, itemPath, navigate, to } from '@/lib/paths';
import { OrderPills } from './order-pills';

/* How the road is laid out, in pixels. */
const STEP = 200;
const POSTER = { width: 132, height: 198 };
/** How much bigger the one picked is. */
const BIGGER = 1.24;
const ROAD = 34;
const HEIGHT = 380;
/** How far each poster sits off the middle, and leans, in turn. */
const OFF = [-34, 40, -62, 0, 54, -48];
const LEAN = [-2, 1.5, -1, 1, -1.5, 2];
/** Drawn either side of what is on screen. */
const SPARE = 5;

const turn = <T,>(list: T[], i: number) => list[i % list.length];
const middleOf = (i: number): [number, number] => [
  STEP * (i + 1),
  HEIGHT / 2 + turn(OFF, i),
];

function NoRoad() {
  return (
    <PageMessage>
      <LuffyError title={t`This road map couldn't be read`} className="mt-0">
        <Button
          intent="white"
          className="mt-4 rounded-full"
          onClick={() => navigate(to.roadMaps(), { replace: true })}
        >
          <Trans>All franchises</Trans>
        </Button>
      </LuffyError>
    </PageMessage>
  );
}

const chapterName = (chapter: Chapter) => {
  const first = chapter.from + 1;
  const last = chapter.to;
  if (chapter.name) return chapter.name;
  return first === last ? t`Title ${first}` : t`Titles ${first} to ${last}`;
};

export function RoadPage({ id }: { id: string }) {
  // Rather than onto the navigation first, as on the pages it leads to.
  useAction('back', () => goBackInApp(to.roadMaps()));
  const road = useRoad(id);
  if (road.data) return <RoadAcross key={road.data.Order} road={road.data} />;
  return road.isError ? <NoRoad /> : null;
}

/** The whole franchise as a road going across, coloured as far as the user has come. */
function RoadAcross({ road }: { road: Road }) {
  const { client } = useSession();
  const play = usePlayStop();
  const { Accent: accent, Stops: stops } = road;
  const [start] = React.useState(() => Math.max(0, road.Next));
  const [picked, setPicked] = React.useState(start);
  const box = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState({ first: start - 3, last: start + 4 });

  const centre = (i: number) => {
    const el = box.current;
    return el ? middleOf(i)[0] - el.clientWidth / 2 : 0;
  };
  const look = React.useCallback(() => {
    const el = box.current;
    if (!el) return;
    const left = Math.abs(el.scrollLeft);
    const first = Math.floor(left / STEP) - 1;
    const last = Math.ceil((left + el.clientWidth) / STEP);
    setView((was) =>
      was.first === first && was.last === last ? was : { first, last }
    );
  }, []);
  React.useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.scrollLeft = centre(start);
    look();
    const sized = new ResizeObserver(look);
    sized.observe(el);
    return () => sized.disconnect();
    // Where it opens; after that it goes where the user does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const from = Math.max(0, Math.min(view.first, picked) - SPARE);
  const until = Math.min(stops.length, Math.max(view.last, picked) + SPARE);
  const items = useStopItems(road.Id, stops, from, until);
  const chapters = React.useMemo(() => chaptersOf(stops), [stops]);
  const chapter = chapters[chapterAt(chapters, picked)];
  const stop = stops[Math.min(picked, stops.length - 1)];
  const item = items.get(stop.Key);
  const number = chapters.indexOf(chapter) + 1;
  const count = chapters.length;
  const name = road.Name;
  const { seen, of, years } = chapter;
  const { Seen: allSeen, Of: allOf } = road;

  return (
    <div className={cn('relative flex flex-col overflow-hidden', FIT_WINDOW)}>
      <Backdrop
        url={
          item &&
          backdropUrl(client, item, { maxWidth: tvLayout() ? 1280 : 1920 })
        }
        accent={accent}
      />
      <div className="relative z-[1] flex flex-none flex-wrap items-start justify-between gap-4 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] lg:pe-10 lg:ps-8 lg:pt-8">
        <div className="flex min-w-0 items-start gap-3">
          {!tvLayout() && (
            <BackButton fallback={to.roadMaps()} className="mt-1" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold" style={{ color: accent }}>
              {[
                count > 1 ? t`${name}, part ${number} of ${count}` : name,
                count > 1 && t`${allSeen} of ${allOf} watched`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <h1 className="truncate text-3xl font-bold">
              {count > 1 ? chapterName(chapter) : name}
            </h1>
            <p className="mt-1 text-sm text-gray-300">
              {[years, t`${seen} of ${of} watched`].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        <OrderPills road={road} />
      </div>
      <div
        ref={box}
        data-nav-self-scroll
        data-nav-group
        data-nav-row
        onScroll={look}
        className="flex min-h-0 flex-1 items-center overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
      >
        <div
          className="relative flex-none"
          style={{ width: STEP * (stops.length + 1), height: HEIGHT }}
        >
          <Line road={road} from={from} until={until} />
          {stops.slice(from, until).map((each, i) => {
            const index = from + i;
            return (
              <Poster
                key={each.Key}
                stop={each}
                index={index}
                item={items.get(each.Key)}
                accent={accent}
                next={index === road.Next && road.State !== 'start'}
                picked={index === picked}
                start={index === start}
                image={(itemOf) => posterUrl(client, itemOf, { maxWidth: 200 })}
                onFocus={() => {
                  setPicked(index);
                  if (box.current) glideTo(box.current, centre(index), 0);
                }}
              />
            );
          })}
        </div>
      </div>
      <div className="relative z-[1] flex min-h-[8.5rem] flex-none flex-wrap items-end justify-between gap-4 px-4 pb-6 lg:pe-10 lg:ps-8">
        <div className="min-w-0 max-w-2xl flex-1">
          <p className="truncate text-2xl font-bold">{stopName(stop)}</p>
          <p className="mt-1 text-sm text-gray-300">
            {[
              stop.Year,
              stop.Kind === 'film' &&
                duration(ticksToMs(item?.RunTimeTicks ?? 0)),
              stopState(stop),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-sm text-gray-300">
            {item?.Overview}
          </p>
        </div>
        <div className="flex flex-none gap-3">
          {stop.State !== 'soon' && (
            <Button
              intent="white"
              className="rounded-full"
              aria-disabled={!item}
              leftIcon={<BiPlay className="text-xl" />}
              onClick={() => item && void play(stop, item)}
            >
              {stop.State === 'part'
                ? t`Continue`
                : stop.State === 'seen'
                  ? t`Play again`
                  : t`Play`}
            </Button>
          )}
          <Button
            intent="gray-subtle"
            className="rounded-full"
            aria-disabled={!item}
            onClick={() => item && navigate(itemPath(item))}
          >
            <Trans>Details</Trans>
          </Button>
        </div>
      </div>
    </div>
  );
}

/** How long one is stayed on before its picture is asked for, so holding a key loads none. */
const REST_MS = 350;

/** The picked title's picture behind the road, the last one staying until the next can show. */
function Backdrop({
  url,
  accent,
}: {
  url: string | null | undefined;
  accent: string;
}) {
  const [layers, setLayers] = React.useState<string[]>([]);
  const [shown, setShown] = React.useState<string>();
  const top = layers.at(-1);
  React.useEffect(() => {
    if (!url || url === top) return;
    const timer = setTimeout(
      () => setLayers((was) => [...was.slice(-1), url]),
      top ? REST_MS : 0
    );
    return () => clearTimeout(timer);
  }, [url, top]);
  const dark = shade(accent, 0.05);
  return (
    <div
      aria-hidden
      data-ui="road-backdrop"
      className="pointer-events-none fixed inset-0"
      style={{ backgroundColor: dark }}
    >
      {layers.map((layer) => (
        <CachedImage
          key={layer}
          src={layer}
          alt=""
          onLoad={() => setShown(layer)}
          className={cn(
            'absolute inset-0 size-full object-cover object-top transition-opacity duration-500',
            layer === shown || (layer !== top && top !== shown)
              ? 'opacity-50'
              : 'opacity-0'
          )}
        />
      ))}
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(to top, ${dark} 12%, transparent 48%), linear-gradient(to bottom, ${dark} 4%, transparent 34%)`,
        }}
      />
      <div
        className="absolute inset-0 rtl:-scale-x-100"
        style={{
          background: `linear-gradient(to right, ${dark} 3%, transparent 22%)`,
        }}
      />
    </div>
  );
}

/** Only the stretch near the screen, as a whole road is thousands of pixels long. */
function Line({
  road,
  from,
  until,
}: {
  road: Road;
  from: number;
  until: number;
}) {
  const { Accent: accent, Stops: stops } = road;
  const left = STEP * from;
  const points = (last: number) => {
    const between: [number, number][] = [];
    for (let i = from - 1; i <= last; i++) {
      const [x, y] = middleOf(Math.max(0, i));
      between.push([i < 0 ? -40 - left : x - left, y]);
    }
    return between;
  };
  const whole = points(until - 1);
  if (until === stops.length) {
    const [x, y] = whole.at(-1)!;
    whole.push([x + STEP, y]);
  }
  const all = pathThrough(whole);
  const reached = Math.min(until - 1, reachedOf(road));
  const come = reached >= from ? pathThrough(points(reached)) : '';
  return (
    <svg
      aria-hidden
      width={STEP * (until - from + 1)}
      height={HEIGHT}
      className="absolute top-0 overflow-visible"
      style={{ left }}
      fill="none"
      strokeLinecap="round"
    >
      <path d={all} stroke="#202026" strokeWidth={ROAD} />
      <path
        d={all}
        stroke="#5b5b66"
        strokeWidth={2.5}
        strokeDasharray="14 14"
      />
      {come && (
        <>
          <path d={come} stroke={shade(accent, 0.5)} strokeWidth={ROAD} />
          <path
            d={come}
            stroke="#fff"
            strokeOpacity={0.7}
            strokeWidth={2.5}
            strokeDasharray="14 14"
          />
        </>
      )}
    </svg>
  );
}

function Poster({
  stop,
  index,
  item,
  accent,
  next,
  picked,
  start,
  image,
  onFocus,
}: {
  stop: Stop;
  index: number;
  item: BaseItemDto | undefined;
  accent: string;
  next: boolean;
  picked: boolean;
  start: boolean;
  image(item: BaseItemDto): string | null;
  onFocus(): void;
}) {
  const [x, y] = middleOf(index);
  const url = item && image(item);
  const seen = stop.State === 'seen';
  const ring = seen ? '#f2f2f4' : next || stop.State === 'part' ? accent : '';
  const card = (
    <button
      type="button"
      data-ui="road-stop"
      data-state={stop.State}
      data-focus="own"
      data-nav-start={start || undefined}
      aria-label={`${stopName(stop)}, ${stopState(stop)}`}
      onFocus={onFocus}
      onClick={(e) => {
        // The first press of a pointer picks it, as moving onto it does with keys.
        if (!picked) e.currentTarget.focus();
        else if (item) navigate(itemPath(item));
      }}
      className="block"
      style={POSTER}
    >
      <span
        data-focus-frame
        className="relative block size-full rounded-lg bg-gray-900"
        style={{ boxShadow: `0 0 0 ${ring ? 3 : 1}px ${ring || '#45454e'}` }}
      >
        <span className="absolute inset-0 flex items-end overflow-hidden rounded-lg p-2 text-start text-sm font-semibold text-gray-300">
          {!url && stop.Title}
          {url && (
            <CachedImage
              src={url}
              alt=""
              className={cn(
                'absolute inset-0 size-full object-cover',
                stop.State === 'none' && !next && !picked && 'opacity-60',
                stop.State === 'soon' && 'opacity-40'
              )}
            />
          )}
        </span>
        {stop.State === 'part' && (
          <span className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-black/60">
            <span
              className="block h-full rounded-full"
              style={{
                width: `${Math.max(4, 100 * stop.Share)}%`,
                backgroundColor: accent,
              }}
            />
          </span>
        )}
        {seen && (
          <span className="absolute -end-2.5 -top-2.5 flex size-7 items-center justify-center rounded-full bg-[#f2f2f4] text-xl text-gray-950">
            <BiCheck />
          </span>
        )}
      </span>
    </button>
  );
  return (
    <div
      className="absolute transition-transform duration-200"
      style={{
        left: x - POSTER.width / 2,
        top: y - POSTER.height / 2,
        width: POSTER.width,
        height: POSTER.height,
        zIndex: picked ? 1 : 0,
        transform: `rotate(${picked ? 0 : turn(LEAN, index)}deg) scale(${picked ? BIGGER : 1})`,
      }}
    >
      {item ? <ItemMenu item={item}>{card}</ItemMenu> : card}
    </div>
  );
}
