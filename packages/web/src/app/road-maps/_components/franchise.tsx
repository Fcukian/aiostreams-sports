import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { BiCheck, BiPlay } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { cn } from '@aiostreams/ui/core/styling';
import { LuffyError } from '@aiostreams/ui/shared/luffy-error';
import { BackButton } from '@/components/back-button';
import { CachedImage } from '@/components/cached-image';
import { PageBody, PageMessage } from '@/components/shell/page';
import { Emblem } from '@/features/road-maps/emblem';
import {
  chapterAt,
  chaptersOf,
  shade,
  type Chapter,
  type Road,
} from '@/features/road-maps/road';
import {
  partOf,
  stopState,
  usePlayStop,
  useRoad,
  useRoadPrefs,
  useStopItems,
} from '@/features/road-maps/use-roads';
import { backdropUrl, posterUrl } from '@/lib/artwork/urls';
import { tvLayout } from '@/lib/device';
import { useSession } from '@/lib/jellyfin/session';
import { itemPath, navigate, to } from '@/lib/paths';
import { OrderPills } from './order-pills';

export function NoRoad() {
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

export const chapterName = (chapter: Chapter) => {
  const first = chapter.from + 1;
  const last = chapter.to;
  if (chapter.name) return chapter.name;
  return first === last ? t`Title ${first}` : t`Titles ${first} to ${last}`;
};

/** A franchise: what to watch next, and how far along the user is. */
export function FranchisePage({ id }: { id: string }) {
  const road = useRoad(id);
  if (road.data) return <Franchise road={road.data} />;
  return road.isError ? <NoRoad /> : null;
}

function Franchise({ road }: { road: Road }) {
  const { client } = useSession();
  const { prefs, setOnHome } = useRoadPrefs();
  const play = usePlayStop();
  const { Accent: accent, Seen: seen, Of: of } = road;
  const at = road.Next < 0 ? Math.max(0, road.Stops.length - 1) : road.Next;
  const stop = road.Stops[at];
  const items = useStopItems(road.Id, road.Stops, at, at + 1);
  const item = items.get(stop.Key);
  const done = road.State === 'done';
  const soon = stop.State === 'soon';
  const chapters = chaptersOf(road.Stops);
  const current = chapterAt(chapters, at);
  const onHome = prefs.home?.[road.Id] !== false;
  const backdrop =
    item && backdropUrl(client, item, { maxWidth: tvLayout() ? 1280 : 1920 });
  const poster = item && posterUrl(client, item, { maxWidth: 420 });
  const heading = done && !soon ? t`All watched` : stop.Title;
  const line = [
    !(done && !soon) && partOf(stop),
    stop.Year,
    done && !soon ? undefined : stopState(stop),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{ backgroundColor: shade(accent, 0.05) }}
      >
        {backdrop && (
          <CachedImage
            src={backdrop}
            alt=""
            className="absolute end-0 top-0 h-[75%] w-3/4 object-cover opacity-40"
          />
        )}
        <div
          className="absolute inset-0 rtl:-scale-x-100"
          style={{
            background: `linear-gradient(to top, ${shade(accent, 0.05)} 26%, transparent 80%), linear-gradient(to right, ${shade(accent, 0.05)} 26%, transparent 75%)`,
          }}
        />
      </div>
      <PageBody>
        <div className="flex items-start justify-between gap-8">
          <div className="min-w-0 flex-1 space-y-6">
            <div className="flex items-center gap-3">
              {!tvLayout() && <BackButton fallback={to.roadMaps()} />}
              <Emblem
                name={road.Emblem}
                accent={accent}
                className="size-8 flex-none"
              />
              <span className="truncate text-lg font-medium text-gray-200">
                {road.Name}
              </span>
            </div>
            <div>
              <h1 className="line-clamp-2 pb-2 text-4xl font-bold leading-tight tracking-tight lg:text-6xl lg:leading-[1.05]">
                {heading}
              </h1>
              <p className="mt-3 text-lg text-gray-200">{line}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              {!done && !soon && (
                <Button
                  size="lg"
                  intent="white"
                  className="rounded-full"
                  data-nav-start
                  aria-disabled={!item}
                  leftIcon={<BiPlay className="text-2xl" />}
                  onClick={() => item && void play(stop, item)}
                >
                  {stop.State === 'part' ? t`Continue` : t`Play`}
                </Button>
              )}
              <Button
                size="lg"
                intent={done || soon ? 'white' : 'gray-subtle'}
                className="rounded-full"
                data-nav-start={done || soon || undefined}
                onClick={() => navigate(to.roadMaps(road.Id, { road: true }))}
              >
                <Trans>See the road</Trans>
              </Button>
              {item && !done && (
                <Button
                  size="lg"
                  intent="gray-subtle"
                  className="rounded-full"
                  onClick={() => navigate(itemPath(item))}
                >
                  <Trans>Details</Trans>
                </Button>
              )}
              <Button
                size="lg"
                intent="gray-subtle"
                className="rounded-full"
                aria-pressed={onHome}
                leftIcon={onHome ? <BiCheck className="text-xl" /> : undefined}
                onClick={() => setOnHome([road.Id], !onHome)}
              >
                {onHome ? t`On Home` : t`Show on Home`}
              </Button>
            </div>
          </div>
          {poster && (
            <CachedImage
              src={poster}
              alt=""
              className="hidden aspect-[2/3] w-48 flex-none rotate-2 rounded-xl object-cover shadow-2xl md:block"
              // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS
              style={{ boxShadow: `0 0 0 3px ${accent}` }}
            />
          )}
        </div>
        <OrderPills road={road} />
        <div className="space-y-3">
          <p className="text-lg font-semibold">{t`${seen} of ${of} watched`}</p>
          <div className="flex gap-[3px]" aria-hidden>
            {road.Stops.map((each, i) => (
              <span
                key={each.Key}
                className="h-2.5 min-w-0 flex-1 rounded-sm"
                style={{
                  backgroundColor:
                    each.State === 'seen'
                      ? '#f2f2f4'
                      : i === road.Next && road.State !== 'start'
                        ? accent
                        : each.State === 'part'
                          ? shade(accent, 0.6)
                          : '#2a2a30',
                }}
              />
            ))}
          </div>
        </div>
        {chapters.length > 1 && (
          <div
            data-nav-group
            className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3"
          >
            {chapters.map((chapter, i) => (
              <ChapterCard
                key={chapter.from}
                chapter={chapter}
                accent={accent}
                here={i === current && !done}
                onOpen={() =>
                  navigate(
                    to.roadMaps(road.Id, {
                      road: true,
                      at: road.Stops[i === current ? at : chapter.from].Key,
                    })
                  )
                }
              />
            ))}
          </div>
        )}
      </PageBody>
    </>
  );
}

function ChapterCard({
  chapter,
  accent,
  here,
  onOpen,
}: {
  chapter: Chapter;
  accent: string;
  here: boolean;
  onOpen(): void;
}) {
  const { seen, of } = chapter;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'rounded-xl bg-gray-900/90 px-4 py-3 text-start',
        here && 'ring-2'
      )}
      style={
        here
          ? {
              backgroundColor: shade(accent, 0.16),
              boxShadow: `0 0 0 2px ${accent}`,
            }
          : undefined
      }
    >
      <span className="block truncate font-semibold">
        {chapterName(chapter)}
      </span>
      <span className="block text-sm text-[--muted]">{chapter.years}</span>
      <span className="mt-1.5 block text-sm text-gray-300">
        {of ? t`${seen} of ${of} watched` : t`Coming soon`}
      </span>
    </button>
  );
}
