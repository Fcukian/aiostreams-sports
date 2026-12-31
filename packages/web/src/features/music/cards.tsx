import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiPlay } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { cn } from '@aiostreams/ui/core/styling';
import { MediaRow } from '@/components/media/media-row';
import { askMusic } from '@/features/youtube/account';
import { useHold } from '@/hooks/use-hold';
import { navigate, to } from '@/lib/paths';
import { toast } from '@/lib/toast';
import { openNowPlaying } from './bar';
import { MIX } from './lists';
import { openListMenu } from './list-menu';
import { openSongMenu } from './menu';
import { Art, SongRow } from './parts';
import { parseMusic, type MusicItem, type MusicRow } from './parse';
import { setWatching } from './player';
import { playSongs, useIsPlaying } from './queue';
import { albumOf, isToFind, radioOf } from './songs';

/* What Music's pages are made of. */

/** Plays from one of `songs` on, and shows it: the songs, or a clip that was picked as one. */
export function start(
  songs: MusicItem[],
  at: number | 'shuffle' = 0,
  watch = false
) {
  setWatching(watch);
  const id = playSongs(songs, at);
  if (id) openNowPlaying();
  return id;
}

export const openList = (id: string, params?: string, replace?: boolean) =>
  navigate(to.music(undefined, { list: id, params }), { replace });

async function openAlbum(item: MusicItem, replace?: boolean) {
  const found = await albumOf(item).catch(() => undefined);
  if (found) openList(found, undefined, replace);
  else toast.error(t`YouTube Music doesn't have that album.`);
}

export function open(item: MusicItem, replace?: boolean) {
  // On its own, with more like it to follow.
  if (item.kind === 'song') start([item], 0, item.video);
  else if (isToFind(item)) void openAlbum(item, replace);
  else openList(item.id, item.params, replace);
}

/** Plays an album or playlist without a look at it first. */
async function playAll(item: MusicItem) {
  if (item.kind === 'song') return open(item);
  try {
    const id = isToFind(item) ? await albumOf(item) : item.id;
    if (!id) return void openAlbum(item);
    const songs = id.startsWith(MIX)
      ? await radioOf({ ...item, kind: 'song', id: id.slice(MIX.length) })
      : parseMusic(await askMusic('browse', { browseId: id })).rows.flatMap(
          (row) => row.items
        );
    if (start(songs)) return;
  } catch (error) {
    console.warn('youtube music list', error);
  }
  // One of the profile's own, which only its page can read.
  open(item);
}

export function MusicCard({
  item,
  replace,
}: {
  item: MusicItem;
  /** In place of the page it is on, as from Now Playing. */
  replace?: boolean;
}) {
  const round = item.kind === 'artist';
  const song = item.kind === 'song';
  const menu = song
    ? () => openSongMenu({ song: item })
    : item.kind === 'album' || item.kind === 'playlist'
      ? () => openListMenu(item)
      : undefined;
  const hold = useHold(menu);
  return (
    <div className="group relative">
      <button
        type="button"
        data-ui="music-card"
        data-name={item.id}
        onClick={() => open(item, replace)}
        {...hold}
        onContextMenu={(e) => {
          if (!menu) return;
          e.preventDefault();
          menu();
        }}
        className={cn('block w-full', round ? 'text-center' : 'text-start')}
      >
        <span
          data-focus-frame
          className={cn('block', round ? 'rounded-full' : 'rounded-md')}
        >
          <Art
            item={item}
            className={cn(
              'transition-[filter] group-hover:brightness-75',
              item.video && 'aspect-video'
            )}
          />
        </span>
        <span className="mt-2 line-clamp-2 text-sm font-semibold">
          {item.title}
        </span>
        {item.lines[0] && (
          <span className="line-clamp-2 text-xs text-[--muted]">
            {item.lines.join(' · ')}
          </span>
        )}
      </button>
      {!round && (
        // For a mouse; a remote opens the page, which begins on its own Play.
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 flex items-end justify-end p-2 opacity-0 transition-opacity group-hover:opacity-100 [[data-tv]_&]:hidden',
            item.video ? 'aspect-video' : 'aspect-square'
          )}
        >
          <button
            type="button"
            tabIndex={-1}
            data-nav="skip"
            data-ui="music-card-play"
            aria-label={t`Play`}
            onClick={() => void playAll(item)}
            className="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-white text-2xl text-black shadow-lg transition-transform hover:scale-105"
          >
            <BiPlay />
          </button>
        </div>
      )}
    </div>
  );
}

export const GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-4 gap-y-6';

const COLUMN = 4;

/** Songs in columns that go off to the side, a few under each other. */
export function SongColumns({
  id,
  title,
  songs,
  ranked,
  action,
  onSong,
}: {
  id: string;
  title: string;
  songs: MusicItem[];
  ranked?: boolean;
  action?: React.ReactNode;
  onSong(song: MusicItem, among: MusicItem[]): void;
}) {
  const isPlaying = useIsPlaying();
  const columns = Array.from(
    { length: Math.ceil(songs.length / COLUMN) },
    (_, i) => songs.slice(i * COLUMN, (i + 1) * COLUMN)
  );
  return (
    <MediaRow
      id={id}
      title={title}
      shape="wide"
      itemClass="basis-[min(24rem,88vw)]"
      action={action}
    >
      {columns.map((column, c) => (
        <div key={column[0].id}>
          {column.map((song, i) => (
            <SongRow
              key={song.id}
              song={song}
              rank={ranked ? c * COLUMN + i + 1 : undefined}
              playing={isPlaying(song)}
              onPlay={() => onSong(song, songs)}
            />
          ))}
        </div>
      ))}
    </MediaRow>
  );
}

export const More = ({ onClick }: { onClick(): void }) => (
  <Button
    size="sm"
    intent="gray-subtle"
    className="rounded-full"
    onClick={onClick}
  >
    <Trans>More</Trans>
  </Button>
);

const Heading = ({ title, all }: { title: string; all?: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3">
    <h2 className="text-xl font-semibold">{title}</h2>
    {all}
  </div>
);

export function Moods({ items }: { items: MusicItem[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
      {items.map((item) => (
        <button
          key={`${item.id}${item.params}`}
          type="button"
          data-ui="music-mood"
          onClick={() => open(item)}
          style={{ borderColor: item.colour }}
          className="flex h-12 items-center truncate rounded-md border-s-[6px] border-brand-400 bg-white/[0.07] px-4 text-start text-sm font-semibold transition-colors hover:bg-white/15 focus-visible:bg-white/20"
        >
          {item.title}
        </button>
      ))}
    </div>
  );
}

const all = (row: MusicRow, kind: MusicItem['kind']) =>
  row.items.every((item) => item.kind === kind);
const from = (among: MusicItem[], song: MusicItem) =>
  start(among, among.indexOf(song));

/** Rows of cards, or songs under each other. */
export function Rows({
  rows,
  name,
  listed = false,
  count,
  playlist,
  replace,
  onSong = (song, among) => void from(among, song),
}: {
  rows: MusicRow[];
  name: string;
  /** Songs come as a list, as in an album, a playlist or a search. */
  listed?: boolean;
  /** Numbers in place of covers, as on an album, or beside them, as in a chart. */
  count?: 'tracks' | 'ranks';
  playlist?: string;
  replace?: boolean;
  onSong?(song: MusicItem, among: MusicItem[]): void;
}) {
  const isPlaying = useIsPlaying();
  return rows.map((row, i) => {
    const { all: whole } = row;
    const more = whole && (
      <More onClick={() => openList(whole.id, whole.params, replace)} />
    );
    const clips = row.items.every((item) => item.video);
    if (all(row, 'song') && listed && !(clips && row.title && !count))
      return (
        <section key={i} className="space-y-3">
          {row.title && <Heading title={row.title} all={more} />}
          <div>
            {row.items.map((song, n) => (
              <SongRow
                key={song.id}
                song={song}
                number={count === 'tracks' ? n + 1 : undefined}
                rank={count === 'ranks' ? n + 1 : undefined}
                playing={isPlaying(song)}
                playlist={playlist}
                among={playlist ? row.items : undefined}
                onPlay={() => onSong(song, row.items)}
              />
            ))}
          </div>
        </section>
      );
    if (all(row, 'song') && row.title && !clips)
      return (
        <SongColumns
          key={i}
          id={`${name}-${i}`}
          title={row.title}
          songs={row.items}
          action={more}
          onSong={onSong}
        />
      );
    if (all(row, 'mood'))
      return (
        <section key={i} className="space-y-3">
          {row.title && <Heading title={row.title} />}
          <Moods items={row.items} />
        </section>
      );
    if (row.title)
      return (
        <MediaRow
          key={i}
          id={`${name}-${i}`}
          title={row.title}
          shape={clips ? 'wide' : 'square'}
          action={more}
        >
          {row.items.map((item) => (
            <MusicCard key={item.id} item={item} replace={replace} />
          ))}
        </MediaRow>
      );
    return (
      <div key={i} className={GRID}>
        {row.items.map((item) => (
          <MusicCard key={item.id} item={item} replace={replace} />
        ))}
      </div>
    );
  });
}
