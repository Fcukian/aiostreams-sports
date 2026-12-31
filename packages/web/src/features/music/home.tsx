import { t } from '@lingui/core/macro';
import React from 'react';
import { BiSolidHeart } from 'react-icons/bi';
import { MediaRow } from '@/components/media/media-row';
import { FilterChipButton } from '@/features/youtube/filters';
import {
  MusicCard,
  More,
  open,
  openList,
  Rows,
  SongColumns,
  start,
} from './cards';
import { useMusicLibrary, useOwnPlaylists } from './library';
import {
  HOME,
  MIX,
  MOODS,
  RECENT,
  RECENT_ID,
  useMusicList,
  type Chart,
  type Wanted,
} from './lists';
import { Art } from './parts';
import type { MusicItem } from './parse';
import { useFromFavourites, useQuickPicks, useTaste } from './taste';

/* Music's Home, which goes by what the profile plays, and its Explore. */

export const LIKED_ID = 'VLLM';
const HOME_PLAYLISTS = 7;
const MIXES = 8;
const SHOWN = 40;

export function Tile({
  icon,
  item,
  label,
  onClick,
}: {
  icon?: React.ReactNode;
  item?: MusicItem;
  label: string;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      data-ui="music-tile"
      onClick={onClick}
      className="flex h-16 min-w-0 items-center gap-4 overflow-hidden rounded-md bg-white/[0.07] pe-4 text-start font-semibold transition-colors hover:bg-white/15 focus-visible:bg-white/20"
    >
      {item ? (
        <Art item={item} className="h-full flex-none rounded-none" />
      ) : (
        <span className="flex aspect-square h-full flex-none items-center justify-center bg-gradient-to-br from-indigo-500 to-pink-400 text-2xl">
          {icon}
        </span>
      )}
      <span className="line-clamp-2 min-w-0">{label}</span>
    </button>
  );
}

export const TILES =
  'grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3';

export const LikedTile = () => (
  <Tile
    icon={<BiSolidHeart />}
    label={t`Liked songs`}
    onClick={() => openList(LIKED_ID)}
  />
);

const itemsOf = (list: ReturnType<typeof useMusicList>) =>
  (list.data?.pages[0]?.rows ?? []).flatMap((row) => row.items);

function ChartRow({
  chart,
  title,
  name,
}: {
  chart: Chart;
  title: string;
  name: string;
}) {
  const { signedIn } = useMusicLibrary();
  const wanted = React.useMemo((): Wanted => ({ id: chart }), [chart]);
  const list = useMusicList(wanted, signedIn);
  const items = itemsOf(list).slice(0, SHOWN);
  const action = <More onClick={() => openList(chart)} />;
  if (!items.length && !list.isLoading) return null;
  return items[0]?.kind === 'song' ? (
    <SongColumns
      id={`${name}-${chart}`}
      title={title}
      songs={items}
      ranked={chart === 'chart:songs'}
      action={action}
      onSong={(song, among) => start(among, among.indexOf(song))}
    />
  ) : (
    <MediaRow
      id={`${name}-${chart}`}
      title={title}
      shape="square"
      loading={list.isLoading}
      action={action}
    >
      {items.map((item) => (
        <MusicCard key={item.id} item={item} />
      ))}
    </MediaRow>
  );
}

export const chartTitles = (): Record<Chart, string> => ({
  'chart:songs': t`Top songs right now`,
  'chart:albums': t`Top albums right now`,
  'new:songs': t`New songs`,
  'new:albums': t`New albums`,
});

export function mixTitle(name: string) {
  return t`${name} mix`;
}

export function Home() {
  const taste = useTaste();
  const { signedIn } = useMusicLibrary();
  const { playlists } = useOwnPlaylists();
  const recent = useMusicList(RECENT, signedIn);
  const picks = useQuickPicks(taste);
  const favourites = useFromFavourites(taste);
  const titles = chartTitles();
  const again = itemsOf(recent).slice(0, 24);
  const picked = picks.data ?? [];
  const known = taste.ready && !!(taste.played.length || taste.liked.length);
  const mixes = taste.favourites
    .slice(0, MIXES)
    .map(({ name, song }): MusicItem => ({
      kind: 'playlist',
      id: `${MIX}${song.id}`,
      params: name,
      title: mixTitle(name),
      lines: [t`More like ${name}`],
      picture: song.picture,
    }));
  const { albums = [], artists = [] } = favourites.data ?? {};
  return (
    <>
      {signedIn && (
        <div className={TILES}>
          <LikedTile />
          {playlists.slice(0, HOME_PLAYLISTS).map((item) => (
            <Tile
              key={item.id}
              item={item}
              label={item.title}
              onClick={() => open(item)}
            />
          ))}
        </div>
      )}
      <MoodChips />
      {picked.length > 0 && (
        <SongColumns
          id="music-picks"
          title={t`Quick picks`}
          songs={picked}
          onSong={(song, among) => start(among, among.indexOf(song))}
        />
      )}
      {again.length > 0 && (
        <MediaRow
          id="music-again"
          title={t`Listen again`}
          shape="square"
          action={<More onClick={() => openList(RECENT_ID)} />}
        >
          {again.map((song) => (
            <MusicCard key={song.id} item={song} />
          ))}
        </MediaRow>
      )}
      {mixes.length > 0 && (
        <MediaRow id="music-mixes" title={t`Mixed for you`} shape="square">
          {mixes.map((item) => (
            <MusicCard key={item.id} item={item} />
          ))}
        </MediaRow>
      )}
      {albums.length > 0 && (
        <MediaRow
          id="music-favourites"
          title={t`From artists you play`}
          shape="square"
        >
          {albums.map((item) => (
            <MusicCard key={item.id} item={item} />
          ))}
        </MediaRow>
      )}
      {artists.length > 0 && (
        <MediaRow
          id="music-artists"
          title={t`Artists you might like`}
          shape="square"
        >
          {artists.map((item) => (
            <MusicCard key={item.id} item={item} />
          ))}
        </MediaRow>
      )}
      <ChartRow chart="chart:songs" title={titles['chart:songs']} name="home" />
      <ChartRow chart="new:albums" title={titles['new:albums']} name="home" />
      {/* Everyone's page, all of it until there is something to go by. */}
      {taste.ready && <Everyones most={known ? SEASONAL : undefined} />}
    </>
  );
}

/** What YouTube Music puts first for everyone, such as what a season brings. */
const SEASONAL = 4;
const PODCASTS = /podcast/i;

/** What Home can be narrowed to, as its chips are named. */
export function useMoodChips() {
  const { signedIn } = useMusicLibrary();
  const chips = useMusicList(HOME, signedIn).data?.pages[0]?.chips ?? [];
  return chips.filter(({ title }) => !PODCASTS.test(title));
}

function MoodChips() {
  const chips = useMoodChips();
  if (!chips.length) return null;
  return (
    <div data-ui="music-moods" data-nav-group className="flex flex-wrap gap-2">
      {chips.map(({ title, params }) => (
        <FilterChipButton
          key={title}
          onClick={() => 'id' in HOME && openList(HOME.id, params)}
        >
          {title}
        </FilterChipButton>
      ))}
    </div>
  );
}

function Everyones({ most }: { most?: number }) {
  const { signedIn } = useMusicLibrary();
  const list = useMusicList(HOME, signedIn);
  const rows = (list.data?.pages ?? [])
    .flatMap((page) => page.rows)
    .filter((row) => !row.items.every((item) => item.video))
    .slice(0, most);
  return <Rows rows={rows} name="everyone" />;
}

export function Explore() {
  const { signedIn } = useMusicLibrary();
  const moods = useMusicList(MOODS, signedIn);
  const titles = chartTitles();
  return (
    <>
      {(
        ['chart:songs', 'new:songs', 'new:albums', 'chart:albums'] as const
      ).map((chart) => (
        <ChartRow
          key={chart}
          chart={chart}
          title={titles[chart]}
          name="explore"
        />
      ))}
      <Rows rows={moods.data?.pages[0]?.rows ?? []} name="moods" />
    </>
  );
}
