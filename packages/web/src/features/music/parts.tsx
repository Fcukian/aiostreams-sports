import { t } from '@lingui/core/macro';
import React from 'react';
import {
  BiDotsVerticalRounded,
  BiHeart,
  BiMusic,
  BiSolidHeart,
} from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import { useHold } from '@/hooks/use-hold';
import { useLiked, useLikedIds, useMusicLibrary } from './library';
import { openSongMenu } from './menu';
import type { MusicItem } from './parse';

export function Art({
  item,
  className,
}: {
  item: Pick<MusicItem, 'picture' | 'kind'>;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'flex aspect-square items-center justify-center overflow-hidden bg-white/5',
        item.kind === 'artist' ? 'rounded-full' : 'rounded-md',
        className
      )}
    >
      {item.picture ? (
        <img
          src={item.picture}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="size-full object-cover"
        />
      ) : (
        <BiMusic className="size-1/3 text-[--muted]" />
      )}
    </span>
  );
}

/** YouTube's covers come in the size their address asks for. */
export const largePicture = (picture: string | undefined) =>
  picture
    ?.replace(/=w\d+-h\d+/, '=w720-h720')
    // Apple's, for what a chart names.
    .replace(/\/400x400(\w*\.\w+)$/, '/800x800$1');

export function Heart({
  song,
  className,
}: {
  song: MusicItem;
  className?: string;
}) {
  const { signedIn, like } = useMusicLibrary();
  const on = useLiked()(song);
  const likedIds = useLikedIds();
  if (!signedIn) return null;
  return (
    <button
      type="button"
      data-ui="music-heart"
      aria-pressed={on}
      aria-label={on ? t`Remove from liked songs` : t`Like`}
      onClick={() => void like(song, !on, likedIds)}
      className={cn(
        'flex size-10 flex-none items-center justify-center rounded-full text-xl transition-colors hover:bg-white/10 focus-visible:bg-white/20',
        on ? 'text-brand-300' : 'text-[--muted]',
        className
      )}
    >
      {on ? <BiSolidHeart /> : <BiHeart />}
    </button>
  );
}

/** One of a list of songs; held, right-clicked or by its dots, it opens its menu. */
export function SongRow({
  song,
  number,
  rank,
  playing,
  start,
  playlist,
  among,
  queued,
  onPlay,
}: {
  song: MusicItem;
  /** Its place on an album, in place of the cover all of them share. */
  number?: number;
  /** Its place in a chart, beside its cover. */
  rank?: number;
  playing: boolean;
  start?: boolean;
  /** The playlist it is listed in, which it can be taken off. */
  playlist?: string;
  /** All of that playlist, in order. */
  among?: MusicItem[];
  queued?: boolean;
  onPlay(): void;
}) {
  const menu = () => openSongMenu({ song, playlist, among, queued });
  const hold = useHold(menu);
  return (
    <div
      className={cn(
        'group flex items-center gap-1 rounded-lg pe-1 transition-colors hover:bg-white/5',
        playing && 'bg-white/10'
      )}
      onContextMenu={(e) => {
        e.preventDefault();
        menu();
      }}
    >
      <button
        type="button"
        data-ui="song"
        data-name={song.id}
        data-nav-start={start || undefined}
        aria-current={playing || undefined}
        onClick={onPlay}
        {...hold}
        className="flex min-w-0 flex-1 items-center gap-4 rounded-lg p-2 text-start focus-visible:bg-white/10"
      >
        {(number ?? rank) && (
          <span
            className={cn(
              'flex-none text-center tabular-nums',
              rank ? 'w-7 text-lg font-bold' : 'w-8',
              playing ? 'text-brand-300' : !rank && 'text-[--muted]'
            )}
          >
            {number ?? rank}
          </span>
        )}
        {!number && <Art item={song} className="w-12 flex-none" />}
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block truncate font-medium',
              playing && 'text-brand-300'
            )}
          >
            {song.title}
          </span>
          <span className="block truncate text-sm text-[--muted]">
            {song.lines.join(' · ')}
          </span>
        </span>
        {song.length && !song.video && (
          <span className="flex-none text-sm tabular-nums text-[--muted]">
            {song.length}
          </span>
        )}
      </button>
      {/* A remote holds OK for the menu, which has these. */}
      <Heart song={song} className="[[data-tv]_&]:hidden" />
      <button
        type="button"
        data-ui="song-menu"
        aria-label={t`More`}
        onClick={menu}
        className="flex size-10 flex-none items-center justify-center rounded-full text-xl text-[--muted] transition-colors hover:bg-white/10 focus-visible:bg-white/20 [[data-tv]_&]:hidden"
      >
        <BiDotsVerticalRounded />
      </button>
    </div>
  );
}

/** A bar to press, drag or step along, such as a song's time. */
export function Slider({
  value,
  max,
  step,
  label,
  text,
  onChange,
  className,
  skip,
}: {
  value: number;
  max: number;
  step: number;
  label: string;
  text?: string;
  onChange(value: number): void;
  className?: string;
  /** Passed over by a remote, which has other buttons for it. */
  skip?: boolean;
}) {
  const bar = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<number | null>(null);
  const at = (x: number) => {
    const box = bar.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left) / box.width)) * max;
  };
  const shown = max ? (Math.min(drag ?? value, max) / max) * 100 : 0;
  return (
    <div
      ref={bar}
      role="slider"
      data-ui="music-slider"
      data-nav={skip ? 'skip' : undefined}
      dir="ltr"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      aria-valuetext={text}
      className={cn(
        'group flex h-6 cursor-pointer touch-none items-center rounded-full',
        className
      )}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(Math.min(max, Math.max(0, value + by * step)));
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(at(e.clientX));
      }}
      onPointerMove={(e) => drag !== null && setDrag(at(e.clientX))}
      onPointerUp={(e) => {
        if (drag === null) return;
        setDrag(null);
        onChange(at(e.clientX));
      }}
      onPointerCancel={() => setDrag(null)}
    >
      <div className="relative h-1 w-full rounded-full bg-white/20">
        <div
          className="h-full rounded-full bg-white"
          style={{ width: `${shown}%` }}
        />
        <div
          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          style={{ left: `${shown}%` }}
        />
      </div>
    </div>
  );
}
